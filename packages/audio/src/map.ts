import { clamp, type Entity, type Game, Player, Rng } from '@gf/core'
import { Vector3 } from 'three'
import type { AudioEngine, SoundHandle } from './engine/service.ts'
import { findSound } from './sounds/index.ts'
import { cryOf, findVoice, hasVoice, Voice, type VoiceDef } from './voice/voices.ts'

/**
 * Which sounds go with which events. It is a list of small rules, so a game
 * can read it, change one, or add its own:
 *
 *   defineRule({ id: 'lantern', on: 'story:signal', when: { name: 'lantern' }, sound: 'fire/ignite' })
 *   dropRule('footsteps')
 *
 * Packages that already ask for sounds themselves (magic, effects, AI
 * warnings, menus) have no rules here. If two ask for the same sound in the
 * same moment, it plays once.
 */
export interface SoundRule<E = any> {
  /** A rule with the same id replaces the earlier one. */
  id: string
  /** Name of the event. */
  on: string
  /** Fields that must match. A list means any of them. A function decides for itself. */
  when?: Readonly<Record<string, unknown>> | ((e: E, c: MapContext) => boolean)
  /**
   * Name of the sound. Words in braces come from the event: `hit/{surface}`.
   * With a list, the first name that exists plays.
   */
  sound: string | readonly string[] | ((e: E, c: MapContext) => string | readonly string[] | null)
  volume?: number | ((e: E, c: MapContext) => number)
  pitch?: number | ((e: E, c: MapContext) => number)
  /** Which field of the event holds its place: a position or an entity. Defaults to `at`, then `entity`. */
  from?: string
  delay?: number
  /** For loops: keep playing while this is true. Volume and pitch are then read every frame. */
  while?: (e: E, c: MapContext) => boolean
}

/** What rules can ask about the world. */
export interface MapContext {
  game: Game
  audio: AudioEngine
  rng: Rng
  isPlayer(e: Entity | null | undefined): boolean
  /** What a blow to this body sounds like: 'flesh', 'metal', 'bone'... */
  body(e: Entity): string
  voice(e: Entity): VoiceDef | null
  /** Data of a component by its name, without depending on the package it comes from. */
  part<T>(e: Entity, component: string): T | undefined
  /** A service from another package, if it's installed. */
  service<T>(name: string): T | undefined
}

const rules = new Map<string, SoundRule>()
/** Counts changes to the rules, so listeners know to look again. */
let edition = 0
/** Add rules, or replace ones with the same id. */
export function defineRule(...list: SoundRule[]) {
  for (const r of list) rules.set(r.id, r)
  edition++
}
export function dropRule(id: string) {
  rules.delete(id)
  edition++
}
/** Every rule, by id. */
export const soundMap: ReadonlyMap<string, SoundRule> = rules

// Shapes of the events, as far as the rules read them.
interface Moved {
  entity: Entity
  kind: string
  speed: number
  surface: string
  at: Vector3
}
interface Struck {
  target: Entity
  attacker: Entity | null
  result: string
  damage: number
  critical: boolean
  at: Vector3
  spec: { element: string; poise: number; tags: readonly string[] }
}
interface Shot {
  entity: Entity
  projectile: string
  result: string
  surface: string
  at: Vector3
}
interface Blast {
  at: Vector3
  radius: number
  power: number
  element: string
  direction?: Vector3
}
interface Broke {
  at: Vector3
  count: number
  mass: number
  material: string
}
interface Knock {
  at: Vector3
  speed: number
  mass: number
  material: string
}
interface MotorPart {
  mode: string
  velocity: Vector3
}

const moved = (kind: string | string[], r: Omit<SoundRule<Moved>, 'on' | 'when'>): SoundRule<Moved> => ({
  ...r,
  on: 'move',
  when: { kind },
})
const gait = (speed: number) => (speed < 2 ? 'sneak' : speed < 4.8 ? 'walk' : 'run')
const ground = (group: string, surface: string, detail: string) => [
  `${group}/${surface}-${detail}`,
  `${group}/dirt-${detail}`,
  `${group}/dirt`,
]
/** Your own footsteps shouldn't tire you out. */
const own = (e: { entity: Entity }, c: MapContext) => (c.isPlayer(e.entity) ? 0.75 : 1)
const mode = (e: { entity: Entity }, c: MapContext) => c.part<MotorPart>(e.entity, 'Motor')?.mode
const pace = (e: { entity: Entity }, c: MapContext) => c.part<MotorPart>(e.entity, 'Motor')?.velocity.length() ?? 8

// --- moving ---
defineRule(
  moved('step', { id: 'footsteps', sound: (e) => ground('step', e.surface, gait(e.speed)), volume: own }),
  moved('jump', { id: 'jump', sound: 'move/jump', volume: own }),
  moved('jump', { id: 'jump-off', sound: (e) => ground('step', e.surface, 'run'), volume: 0.8 }),
  moved('airjump', { id: 'airjump', sound: 'move/airjump' }),
  moved('walljump', { id: 'walljump', sound: 'move/walljump' }),
  moved('land', {
    id: 'landing',
    sound: (e) => ground('land', e.surface, e.speed > 9 ? 'heavy' : 'light'),
    volume: (e) => clamp(0.35 + e.speed / 14, 0.4, 1.25),
  }),
  moved('dash', { id: 'dash', sound: 'move/dash' }),
  moved('dodge', { id: 'dodge', sound: ['move/roll', 'move/dodge'] }),
  moved('climb', { id: 'climb', sound: 'move/climb' }),
  moved('mantle', { id: 'mantle', sound: 'move/mantle' }),
  moved('splash', {
    id: 'splash',
    sound: (e) => (e.speed > 6 ? 'move/splash-big' : 'move/splash'),
    volume: (e) => clamp(e.speed / 7, 0.4, 1.2),
  }),
  moved('release', { id: 'grapple-release', sound: 'move/speed', volume: 0.7 }),
  moved('grapple', { id: 'grapple-throw', sound: 'move/grapple-throw' }),
  moved('grapple', { id: 'grapple-hit', sound: 'move/grapple-hit', delay: 0.09 }),
  moved('grapple', {
    id: 'grapple-reel',
    sound: 'move/grapple-reel',
    while: (e, c) => mode(e, c) === 'grapple',
    pitch: (e, c) => 0.8 + pace(e, c) / 45,
  }),
  moved('glide', { id: 'glide-open', sound: 'move/glide-open' }),
  moved('glide', {
    id: 'glide',
    sound: 'move/glide',
    while: (e, c) => mode(e, c) === 'glide',
    volume: (e, c) => clamp(pace(e, c) / 16, 0.3, 1.2),
    pitch: (e, c) => 0.8 + pace(e, c) / 50,
  }),
  moved('wallrun', { id: 'wallrun', sound: 'move/wallrun', while: (e, c) => mode(e, c) === 'wallrun', volume: 0.8 }),
  moved('slide', {
    id: 'slide',
    sound: (e) => [`slide/${e.surface}`, 'slide/dirt'],
    while: (e, c) => mode(e, c) === 'slide',
    volume: (e, c) => clamp(pace(e, c) / 11, 0.2, 1.1) * own(e, c),
    pitch: (e, c) => 0.86 + pace(e, c) / 70,
  }),
)

// --- fighting ---

/** Hits that something else already gives a sound: spells have their own, and burning isn't a blow. */
const silentTags = new Set(['spell', 'ground', 'linger', 'cost', 'status'])
const isBlow = (e: Struck) => !e.spec.tags.some((t) => silentTags.has(t))
const landed = (e: Struck) => e.result === 'hit' || e.result === 'killed'
const heavy = (e: Struck) => e.spec.poise >= 25 || e.critical || e.result === 'killed'
const speaks =
  (word: string, chance: (e: any, c: MapContext) => number, who = 'entity') =>
  (e: any, c: MapContext) => {
    const v = e[who] !== null && e[who] !== undefined && c.rng.chance(chance(e, c)) ? c.voice(e[who]) : null
    return v ? (cryOf(v, word)?.sound ?? null) : null
  }
const voicePitch =
  (word: string, who = 'entity') =>
  (e: any, c: MapContext) => {
    const v = c.voice(e[who])
    return (v && cryOf(v, word)?.pitch) ?? 1
  }
const cry = (
  id: string,
  on: string,
  word: string,
  chance: (e: any, c: MapContext) => number,
  o: Partial<SoundRule> & { who?: string } = {},
): SoundRule => {
  const { who = 'entity', ...rest } = o
  return { id, on, sound: speaks(word, chance, who), pitch: voicePitch(word, who), from: who, ...rest }
}

defineRule(
  {
    id: 'swing',
    on: 'combat:phase',
    when: { phase: 'active' },
    sound: (e: { entity: Entity; move: string }, c) =>
      c.service<{ movesOf(e: Entity): { moves: Record<string, { sound?: string }> } }>('combat')?.movesOf(e.entity)?.moves?.[e.move]
        ?.sound ?? null,
  },
  cry('effort', 'combat:phase', 'attack', (e, c) => (e.phase === 'active' ? (c.isPlayer(e.entity) ? 0.3 : 0.4) : 0), { volume: 0.8 }),
  {
    id: 'hit',
    on: 'combat:hit',
    when: (e: Struck) => landed(e) && isBlow(e),
    sound: (e: Struck, c) => [`hit/${c.body(e.target)}${heavy(e) ? '-heavy' : ''}`, 'hit/flesh'],
    volume: (e: Struck) => clamp(0.65 + e.spec.poise / 60, 0.7, 1.2),
  },
  {
    id: 'hit-element',
    on: 'combat:hit',
    when: (e: Struck) => landed(e) && isBlow(e) && e.spec.element !== 'physical',
    sound: '{spec.element}/impact',
    volume: 0.6,
  },
  { id: 'critical', on: 'combat:hit', when: (e: Struck) => landed(e) && e.critical, sound: 'combat/critical' },
  { id: 'finisher', on: 'combat:hit', when: (e: Struck) => landed(e) && e.spec.tags.includes('finisher'), sound: 'combat/finisher' },
  {
    id: 'block',
    on: 'combat:hit',
    when: { result: 'blocked' },
    sound: 'block/metal',
    volume: (e: Struck) => clamp(0.6 + e.spec.poise / 50, 0.7, 1.2),
  },
  { id: 'parry', on: 'combat:hit', when: { result: 'parried' }, sound: 'parry/ring' },
  { id: 'immune', on: 'combat:hit', when: { result: 'immune' }, sound: 'parry/deflect' },
  cry('hurt', 'combat:hit', 'hurt', (e) => (e.result === 'hit' ? clamp(0.25 + e.damage / 40, 0.3, 1) : 0), { who: 'target' }),
  cry('death', 'combat:death', 'death', () => 1),
  { id: 'fall', on: 'combat:death', sound: 'land/dirt-heavy', delay: 0.55, volume: 0.7 },
  { id: 'stagger', on: 'combat:stagger', sound: 'combat/stagger' },
  { id: 'guard', on: 'combat:guard', when: { up: true }, sound: 'guard/raise', volume: 0.7 },
  { id: 'guard-break', on: 'combat:reaction', when: { kind: 'guardbreak' }, sound: 'guard/break' },
  { id: 'slam', on: 'combat:reaction', when: { kind: 'wallsplat' }, sound: 'hit/stone-heavy' },
  { id: 'clang', on: 'combat:clang', sound: ['hit/{surface}', 'hit/stone'], volume: 0.8 },
  {
    id: 'charge',
    on: 'combat:charge',
    when: (e: { level: number; holding: boolean }) => e.holding && e.level >= 0,
    sound: 'magic/charged',
    volume: 0.5,
    pitch: (e: { level: number }) => 2 ** (e.level * (4 / 12)),
  },
  { id: 'heal', on: 'combat:heal', sound: (e: { amount: number }) => (e.amount >= 30 ? 'heal/big' : 'heal/small') },
  {
    id: 'status',
    on: 'combat:status',
    when: { active: true },
    sound: (e: { status: string }) => (findSound(`status/${e.status}`) ? `status/${e.status}` : null),
  },
  { id: 'status-end', on: 'combat:status', when: { active: false }, sound: 'status/end', volume: 0.6 },
  { id: 'perfect-dodge', on: 'combat:perfectDodge', sound: 'magic/slow', volume: 0.7 },
  {
    id: 'lock-on',
    on: 'combat:lockOn',
    when: (e: { entity: Entity; target: Entity | null }, c) => c.isPlayer(e.entity),
    sound: (e: { target: Entity | null }) => (e.target === null ? 'combat/lock-off' : 'combat/lock-on'),
  },
  { id: 'shot', on: 'combat:shot', when: (e: Shot) => /arrow|bolt|dart|spear|knife/.test(e.projectile), sound: 'arrow/fly' },
  {
    id: 'shot-lands',
    on: 'combat:shotEnd',
    when: (e: Shot) => e.result === 'world' && /arrow|bolt|dart|spear|knife/.test(e.projectile),
    sound: 'arrow/hit',
  },
  { id: 'shot-turned', on: 'combat:shotEnd', when: { result: ['reflected', 'blocked'] }, sound: 'arrow/ricochet' },
  // What enemies and guards shout, and what beasts growl.
  {
    id: 'bark',
    on: 'ai:bark',
    sound: (e: { entity: Entity; line: string }, c) => cryOf(c.voice(e.entity) ?? findVoice('hero'), e.line)?.sound ?? null,
    pitch: (e: { entity: Entity; line: string }, c) => cryOf(c.voice(e.entity) ?? findVoice('hero'), e.line)?.pitch ?? 1,
  },
)

// --- the world ---

const energy = (e: Blast) => e.power * Math.sqrt(Math.max(0.5, e.radius))
defineRule(
  // Spells that hit bring their own sound. This covers barrels, cannons, and whatever else goes off.
  {
    id: 'blast',
    on: 'world:impact',
    when: (e: Blast) => e.element === 'physical' && !e.direction && energy(e) > 9,
    sound: (e: Blast) =>
      energy(e) > 90 ? 'explosion/huge' : energy(e) > 45 ? 'explosion/large' : energy(e) > 20 ? 'explosion/medium' : 'explosion/small',
  },
  {
    id: 'impact',
    on: 'world:impact',
    when: (e: Blast) => e.element !== 'physical',
    sound: (e: Blast) => [`${e.element}/impact${energy(e) > 45 ? '-big' : ''}`, 'arcane/impact'],
    volume: (e: Blast) => clamp(0.4 + energy(e) / 40, 0.5, 1.1),
  },
  {
    id: 'break',
    on: 'structure:break',
    sound: (e: Broke) => [`break/${e.material}${e.mass > 350 || e.count > 5 ? '-big' : ''}`, 'break/wood'],
    volume: (e: Broke) => clamp(0.5 + Math.log10(Math.max(1, e.mass)) / 5, 0.5, 1.25),
  },
  {
    id: 'collapse',
    on: 'structure:break',
    when: (e: Broke) => e.mass > 5000 || e.count > 30,
    sound: 'collapse/rumble',
    delay: 0.12,
    volume: (e: Broke) => clamp(Math.log10(e.mass) / 4.5, 0.6, 1.3),
  },
  { id: 'dust', on: 'structure:break', when: (e: Broke) => e.mass > 5000 || e.count > 30, sound: 'collapse/dust', delay: 1.3, volume: 0.9 },
  { id: 'ruined', on: 'structure:ruined', sound: 'collapse/rumble', from: 'entity' },
  { id: 'strain', on: 'structure:strain', sound: 'collapse/creak' },
  { id: 'mend', on: 'structure:mend', sound: 'hit/{material}', volume: 0.4, pitch: 1.25 },
  {
    id: 'debris',
    on: 'debris:hit',
    when: (e: Knock) => e.speed > 1.2,
    sound: (e: Knock) => [`hit/${e.material}${e.mass > 60 ? '-heavy' : ''}`, 'hit/stone'],
    volume: (e: Knock) => clamp((e.speed / 9) * (e.mass / 30) ** 0.3, 0.08, 1.1),
    pitch: (e: Knock) => clamp((30 / Math.max(1, e.mass)) ** 0.09, 0.75, 1.5),
  },
  { id: 'reflect', on: 'magic:reflect', sound: 'parry/deflect' },
  { id: 'imbue', on: 'magic:imbue', when: (e: { seconds: number }) => e.seconds > 0, sound: '{element}/cast', volume: 0.7 },
  { id: 'magic-mend', on: 'magic:mend', sound: 'magic/bless' },
  { id: 'catch-fire', on: 'magic:fire', sound: 'fire/ignite' },
)

// --- gains and losses. Menus make their own sounds. ---
defineRule(
  { id: 'level', on: 'rpg:level', sound: 'ui/level-up' },
  { id: 'learn', on: 'rpg:unlock', when: { on: true }, sound: 'ui/unlock' },
  {
    id: 'money',
    on: 'rpg:money',
    when: (e: { by: number }) => e.by > 0,
    sound: (e: { by: number }) => (e.by > 20 ? 'pickup/coins' : 'pickup/coin'),
  },
  { id: 'loot', on: 'rpg:loot', when: { taken: true }, sound: 'pickup/item' },
  { id: 'gather', on: 'rpg:gather', sound: 'pickup/herb' },
  { id: 'boon', on: 'rpg:boon', when: (e: { stacks: number }) => e.stacks > 0, sound: 'magic/bless' },
  { id: 'reaction', on: 'rpg:reaction', sound: ['{element}/impact-big', '{element}/impact'], volume: 0.8 },
  { id: 'save', on: 'story:checkpoint', sound: 'ui/save', volume: 0.6 },
)

export interface MapOptions {
  /** What an entity's body is made of, for hits. Defaults to its `Voice` component, then flesh. */
  bodyOf?: (e: Entity) => string | null | undefined
  /** The name of an entity's voice. Defaults to its `Voice` component, then what kind of enemy it is. */
  voiceOf?: (e: Entity) => string | null | undefined
}

/** Listens to every event and plays what the rules say. */
export class SoundMap {
  readonly context: MapContext
  /** Turn all rules off, for a cutscene with its own soundtrack. */
  enabled = true
  private readonly byEvent = new Map<string, SoundRule[]>()
  private edition = -1
  private readonly loops: { rule: SoundRule; e: Record<string, unknown>; handle: SoundHandle }[] = []
  private readonly off: () => void
  private readonly broken = new Set<string>()

  constructor(game: Game, audio: AudioEngine, o: MapOptions = {}) {
    const service = <T>(name: string) => (game as unknown as { maybe(n: string): unknown }).maybe(name) as T | undefined
    const part = <T>(e: Entity, component: string) =>
      game.world.exists(e) ? (game.world.inspect(e)[component] as T | undefined) : undefined
    this.context = {
      game,
      audio,
      rng: new Rng(11),
      service,
      part,
      isPlayer: (e) => e !== null && e !== undefined && game.world.exists(e) && game.world.has(e, Player),
      body: (e) => o.bodyOf?.(e) || (game.world.exists(e) && game.world.get(e, Voice)?.body) || 'flesh',
      voice: (e) => {
        const named = o.voiceOf?.(e) || (game.world.exists(e) && game.world.get(e, Voice)?.name)
        if (named) return findVoice(named)
        if (this.context.isPlayer(e)) return findVoice('hero')
        const kind = service<{ mind(e: Entity): { kind: string } | undefined }>('ai')?.mind?.(e)?.kind
        if (kind && !hasVoice(kind) && part(e, 'Animal')) return findVoice('wildlife')
        // Each one of a kind sounds a little different, unless the kind has a voice of its own.
        if (kind) return findVoice(hasVoice(kind) ? kind : `${kind}:${e}`)
        return part<{ team?: string }>(e, 'Motor') ? findVoice(`someone:${e}`) : null
      },
    }
    this.off = game.events.tap((name, payload) => this.hear(name, payload as Record<string, unknown> | undefined))
  }

  /** Follow loops: end them when their reason is gone. */
  update() {
    for (let i = this.loops.length - 1; i >= 0; i--) {
      const { rule, e, handle } = this.loops[i]
      const entity = e.entity as Entity | undefined
      if (!handle.playing || (entity !== undefined && !this.context.game.world.exists(entity)) || !rule.while?.(e, this.context)) {
        handle.stop(0.18)
        this.loops.splice(i, 1)
        continue
      }
      if (typeof rule.volume === 'function') handle.setVolume(rule.volume(e, this.context))
      if (typeof rule.pitch === 'function') handle.setPitch(rule.pitch(e, this.context))
    }
  }

  dispose() {
    this.off()
    for (const l of this.loops) l.handle.stop(0.05)
  }

  private hear(name: string, e: Record<string, unknown> = {}) {
    if (!this.enabled) return
    if (this.edition !== edition) this.index()
    for (const rule of this.byEvent.get(name) ?? []) {
      try {
        if (matches(rule, e, this.context)) this.play(rule, e)
      } catch (err) {
        // One bad rule shouldn't stop a fight.
        if (!this.broken.has(rule.id)) console.error(`Audio: the sound rule "${rule.id}" failed.`, err)
        this.broken.add(rule.id)
      }
    }
  }

  private play(rule: SoundRule, e: Record<string, unknown>) {
    const c = this.context
    const sound = pickName(rule, e, c)
    if (!sound) return
    if (rule.while && this.loops.some((l) => l.rule === rule && l.e.entity === e.entity)) return
    const place = e[rule.from ?? ('at' in e ? 'at' : 'entity')]
    const volume = typeof rule.volume === 'function' ? rule.volume(e, c) : (rule.volume ?? 1)
    const pitch = typeof rule.pitch === 'function' ? rule.pitch(e, c) : (rule.pitch ?? 1)
    const follow = rule.while && typeof e.entity === 'number' ? e.entity : typeof place === 'number' ? place : null
    const handle = c.audio.play(sound, {
      at: follow === null && place instanceof Vector3 ? place : null,
      follow,
      volume,
      pitch,
      delay: rule.delay,
      fadeIn: rule.while ? 0.06 : undefined,
    })
    if (rule.while) this.loops.push({ rule, e, handle })
  }

  private index() {
    this.byEvent.clear()
    for (const r of rules.values()) this.byEvent.set(r.on, [...(this.byEvent.get(r.on) ?? []), r])
    this.edition = edition
  }
}

function matches(rule: SoundRule, e: Record<string, unknown>, c: MapContext): boolean {
  if (typeof rule.when === 'function') return rule.when(e, c)
  return Object.entries(rule.when ?? {}).every(([k, want]) => (Array.isArray(want) ? want.includes(e[k]) : e[k] === want))
}

/** Fill in the braces and choose the first sound that exists. The last one is returned regardless, so a typo gets reported. */
function pickName(rule: SoundRule, e: Record<string, unknown>, c: MapContext): string | null {
  const s = typeof rule.sound === 'function' ? rule.sound(e, c) : rule.sound
  if (!s) return null
  const names = (typeof s === 'string' ? [s] : s).map((n) =>
    n.replace(/\{([^}]+)\}/g, (_, path: string) => String(path.split('.').reduce<any>((o, k) => o?.[k], e))),
  )
  return names.find((n) => c.audio.bank.find(n)) ?? names[names.length - 1] ?? null
}

/** What a rule would play for an event, without playing it. For tests and tools. */
export function soundFor(id: string, e: Record<string, unknown>, c: MapContext): string | null {
  const rule = rules.get(id)
  if (!rule) throw new Error(`There is no sound rule "${id}". Rules: ${[...rules.keys()].join(', ')}.`)
  return matches(rule, e, c) ? pickName(rule, e, c) : null
}
