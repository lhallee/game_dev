import { Bot as Fencer, skills } from '@gf/ai/lab/bot'
import { Combatant } from '@gf/combat'
import {
  angleDelta,
  type Entity,
  type Game,
  hashString,
  hypot,
  Name,
  Order,
  Player,
  Rng,
  Transform,
  type TransformData,
  yawOf,
} from '@gf/core'
import { Caster } from '@gf/magic'
import { Motor, PlayerControl } from '@gf/movement'
import { Body } from '@gf/physics'
import { Vector3 } from 'three'
import { followStory } from './story-bot.ts'

/** How well the bot fights. See `skills` in @gf/ai/lab/bot. */
export type Skill = keyof typeof skills

/** Something a playtest found. */
export interface Finding {
  severity: 'blocker' | 'problem' | 'note'
  what: string
  /** Game seconds when it was first seen, and where the player was. */
  time: number
  at: [number, number, number] | null
  /** How many times it happened. */
  count: number
}

export interface PlaytestReport {
  scenario: string
  passed: boolean
  /** Game seconds played. */
  seconds: number
  findings: Finding[]
  /** What happened, in order: notes, screenshots, and important events. */
  log: { time: number; text: string }[]
  stats: Record<string, number>
}

export interface Scenario {
  name: string
  about: string
  /** Start from the title screen instead of dropping straight into the game. */
  fromTitle?: boolean
  run(bot: Bot): Promise<void>
}

/** A playtest written as a script. Put them in `games/<slug>/playtests/`. */
export const defineScenario = (s: Scenario) => s

/**
 * Plays the game through the same input the player uses, so whatever works for
 * the bot works for a person. Time passes only while the bot waits, as fast as
 * the machine can simulate it.
 */
export class Bot {
  readonly game: Game
  readonly rng: Rng
  readonly report: PlaytestReport
  /** Set by the tool that drives the page. Takes a real picture of the current moment. */
  onShot: ((name: string) => Promise<void>) | null = null
  private readonly watch: Watchdog
  private sinceBreath = 0
  /** Pictures to take soon, by name, and the names already taken. */
  private readonly due = new Map<string, number>()
  private readonly taken = new Set<string>()

  constructor(game: Game, scenario: string, seed = 1) {
    this.game = game
    this.rng = new Rng(hashString(`${scenario}:${seed}`))
    this.report = { scenario, passed: false, seconds: 0, findings: [], log: [], stats: {} }
    this.watch = new Watchdog(this)
  }

  // --- the world as the bot sees it ---

  get player(): Entity | undefined {
    return this.game.world.first(Player, Transform)
  }
  get position(): Vector3 {
    const e = this.player
    return e === undefined ? new Vector3() : this.game.world.need(e, Transform).position
  }
  /** Find an entity by its display name or a component test. */
  find(name: string): Entity | undefined {
    let hit: Entity | undefined
    this.game.world.each([Name], (e, n) => {
      if (hit === undefined && n.name.toLowerCase() === name.toLowerCase()) hit = e
    })
    return hit
  }
  /** Living enemies near the player, nearest first. */
  enemies(radius = 40): Entity[] {
    const me = this.player
    const combat = this.game.maybe('combat')
    if (me === undefined || !combat) return []
    return combat.near(this.position, radius, (e) => e !== me && combat.hostile(me, e) && !this.game.world.need(e, Combatant).dead)
  }

  // --- passing time ---

  /** Let the game run. */
  async wait(seconds: number) {
    const frames = Math.max(1, Math.round(seconds * 60))
    for (let i = 0; i < frames; i++) {
      this.game.tick(1 / 60, { draw: false })
      this.report.seconds += 1 / 60
      this.watch.step()
      for (const [name, at] of this.due)
        if (this.report.seconds >= at) {
          this.due.delete(name)
          await this.shot(name)
        }
      // Let loading, workers, and the browser have a turn now and then.
      if (++this.sinceBreath >= 30) {
        this.sinceBreath = 0
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  }
  /** Wait until something is true. Returns false if it never happened. */
  async until(test: () => boolean, timeout = 20): Promise<boolean> {
    for (let t = 0; t < timeout; t += 0.1) {
      if (test()) return true
      await this.wait(0.1)
    }
    return test()
  }

  // --- acting ---

  /** Tap an action, or hold it for `seconds`. */
  async press(action: string, seconds = 0.05) {
    this.game.input.press(action)
    await this.wait(seconds)
    this.game.input.release(action)
    await this.wait(1 / 60)
  }
  hold(action: string) {
    this.game.input.press(action)
  }
  release(action: string) {
    this.game.input.release(action)
  }
  /** Turn the camera toward a point, at a human speed. */
  aim(at: Vector3, strength = 0.2) {
    const cam = this.game.maybe('render')?.view
    const from = cam?.position ?? this.position
    const facing = cam ? new Vector3(0, 0, -1).applyQuaternion(cam.quaternion) : new Vector3(0, 0, -1)
    const want = at.clone().sub(from)
    const dyaw = angleDelta(yawOf(facing.x, facing.z), yawOf(want.x, want.z))
    const pitch = Math.atan2(want.y, hypot(want.x, want.z)) - Math.asin(Math.max(-1, Math.min(1, facing.y)))
    const cap = (v: number) => Math.max(-0.12, Math.min(0.12, v * strength))
    this.game.input.addLook(-cap(dyaw), cap(pitch))
  }
  /** Push the stick toward a point, whatever way the camera faces. */
  steer(to: Vector3, speed = 1) {
    const cam = this.game.maybe('render')?.view
    const facing = cam ? new Vector3(0, 0, -1).applyQuaternion(cam.quaternion) : new Vector3(0, 0, -1)
    const p = this.position
    const turn = angleDelta(yawOf(facing.x, facing.z), yawOf(to.x - p.x, to.z - p.z))
    this.game.input.setMove(-Math.sin(turn) * speed, Math.cos(turn) * speed)
  }
  stop() {
    this.game.input.setMove(null)
  }

  /** Walk or run to a place, jumping and dodging around when stuck. Returns whether it got there. */
  async goTo(
    to: { x: number; z: number; y?: number },
    o: { within?: number; timeout?: number; sprint?: boolean /** Don't report it if the bot doesn't get there. */; quiet?: boolean } = {},
  ): Promise<boolean> {
    const { within = 2, timeout = 90, sprint = true, quiet = false } = o
    const goal = new Vector3(to.x, to.y ?? 0, to.z)
    const flat = () => hypot(goal.x - this.position.x, goal.z - this.position.z)
    if (sprint) this.hold('sprint')
    let best = flat()
    let stuck = 0
    let detour = 0
    let side = this.rng.sign()
    let t = 0
    for (; t < timeout && flat() > within; t += 0.1) {
      goal.y = this.position.y + 1
      if (detour > 0) {
        const p = this.position
        const away = Math.atan2(goal.z - p.z, goal.x - p.x) + side * 1.2
        this.steer(new Vector3(p.x + Math.cos(away) * 8, p.y, p.z + Math.sin(away) * 8))
        detour -= 0.1
      } else this.steer(goal)
      this.aim(goal, 0.08)
      await this.wait(0.1)
      if (flat() < best - 0.4) {
        best = flat()
        stuck = 0
      } else stuck += 0.1
      if (stuck > 1.2 && detour <= 0) {
        await this.press('jump', 0.15)
        detour = 0.8
        side = -side
      }
      if (stuck > 12) break
    }
    this.stop()
    this.release('sprint')
    const ok = flat() <= within
    if (!ok && !quiet)
      this.problem(`Couldn't reach (${to.x.toFixed(0)}, ${to.z.toFixed(0)}); stopped ${flat().toFixed(1)} m short after ${t.toFixed(0)} s`)
    return ok
  }

  /**
   * Fight whatever is near until it's over, as well as a person of this skill
   * would: 'reckless' never defends, 'average' is on their first tries, and
   * 'expert' has done it a hundred times. When there's room it casts what the
   * player knows, unless `spells` is false, and when hurt it eats and drinks
   * what heals from the bag. Returns true if the bot won.
   */
  async fight(o: { seconds?: number; skill?: Skill; radius?: number; spells?: boolean } = {}): Promise<boolean> {
    const { seconds = 120, skill = 'average', radius = 40, spells = true } = o
    const { world } = this.game
    const me = this.player
    const control = me === undefined ? undefined : world.get(me, PlayerControl)
    if (me === undefined || !control) return false
    this.stop()
    this.release('sprint')
    const fencer = this.fencerFor(me, skill)
    // The fencer moves the body itself, so the buttons have to let go of it.
    control.enabled = false
    this.fighting = fencer
    let won = false
    try {
      for (let t = 0; t < seconds; t += 0.1) {
        const body = world.get(me, Combatant)
        if (!body || body.dead || !control || this.game.time.paused) break
        const foes = this.enemies(radius)
        if (!foes.length) {
          // A boss between two phases can't be touched, but the fight isn't over.
          won = !this.game.maybe('ai')?.fights.some((f) => f.state === 'intro' || f.state === 'fighting' || f.state === 'ending')
          if (won) break
          await this.wait(0.1)
          continue
        }
        if (body.hp < body.maxHp * 0.45) this.heal()
        if (spells && this.rng.chance(0.06)) this.conjure(me, foes[0])
        await this.wait(0.1)
      }
    } finally {
      this.fighting = null
      control.enabled = true
    }
    return won
  }
  private fighting: Fencer | null = null
  private readonly fencers = new Map<string, Fencer>()
  private fencerFor(me: Entity, skill: Skill) {
    const key = `${me}:${skill}`
    let f = this.fencers.get(key)
    if (!f) {
      if (!this.fencers.size) this.game.system('fixed', Order.fixed.intent + 20, 'playtest:fight', (dt) => this.fighting?.step(dt))
      f = new Fencer(this.game, me, skills[skill], { seed: hashString(`${this.report.scenario}:${key}`) })
      this.fencers.set(key, f)
    }
    return f
  }
  /** Cast a spell that suits the distance, and let go of it after as long as it wants to be held. */
  private conjure(me: Entity, foe: Entity) {
    const { game } = this
    const magic = game.maybe('magic')
    if (!magic) return
    const far = game.world.need(me, Transform).position.distanceTo(game.world.need(foe, Transform).position)
    const fits = (game.world.get(me, Caster)?.spells ?? []).filter((id) => {
      const { hints } = magic.spell(id)
      if (!hints || !['attack', 'area', 'control'].includes(hints.use)) return false
      return far >= hints.range[0] && far <= hints.range[1] && magic.canCast(me, id)
    })
    if (!fits.length) return
    const id = this.rng.pick(fits)
    if (magic.cast(me, id, { target: foe })) game.timeline.after(magic.spell(id).hints?.hold ?? 0.4, () => magic.release(me))
  }
  /** Use the first thing in the bag that heals. */
  private heal() {
    const hero = this.game.maybe('rpg')?.hero
    for (const s of hero?.inventory.ofKind('consumable') ?? []) if (hero?.use(s.uid)) return
  }

  /** Play the story by following its markers, until it ends or time runs out. Returns whether it ended. */
  story(o: Parameters<typeof followStory>[1] = {}): Promise<boolean> {
    return followStory(this, o)
  }

  /** Mash everything at random. Good at finding states nobody thought of. */
  async mash(seconds: number) {
    const actions = [
      'jump',
      'slide',
      'dodge',
      'attack',
      'heavy',
      'guard',
      'cast',
      'interact',
      'glide',
      'spell1',
      'spell2',
      'spell3',
      'lockOn',
    ]
    const down = new Set<string>()
    for (let t = 0; t < seconds; t += 0.1) {
      const a = this.rng.pick(actions)
      if (down.has(a)) {
        down.delete(a)
        this.release(a)
      } else if (this.rng.chance(0.5)) {
        down.add(a)
        this.hold(a)
      }
      if (this.rng.chance(0.15)) this.game.input.setMove(this.rng.range(-1, 1), this.rng.range(-0.4, 1))
      this.game.input.addLook(this.rng.gauss() * 0.05, this.rng.gauss() * 0.02)
      await this.wait(0.1)
    }
    for (const a of down) this.release(a)
    this.stop()
  }

  // --- reporting ---

  /** Write down something worth knowing. */
  note(text: string) {
    this.report.log.push({ time: this.report.seconds, text })
  }
  /** Take a picture of this moment. */
  async shot(name: string) {
    if (!this.onShot) return
    this.note(`[picture: ${name}]`)
    await this.onShot(name)
    this.watch.rested()
  }
  /** Take a picture a little later, whatever the bot is doing by then. Each name once. A fight says more after three seconds than on its first frame. */
  shotIn(seconds: number, name: string) {
    if (!this.onShot || this.taken.has(name)) return
    this.taken.add(name)
    this.due.set(name, this.report.seconds + seconds)
  }
  /** Fail the scenario unless this is true, and keep playing. */
  expect(ok: unknown, what: string) {
    if (!ok) this.add('problem', what)
    return !!ok
  }
  problem(what: string) {
    this.add('problem', what)
  }
  blocker(what: string) {
    this.add('blocker', what)
  }

  /** @internal */
  add(severity: Finding['severity'], what: string) {
    const same = this.report.findings.find((f) => f.what === what)
    if (same) {
      same.count++
      return
    }
    const p = this.player === undefined ? null : this.position
    this.report.findings.push({ severity, what, time: this.report.seconds, at: p && [p.x, p.y, p.z], count: 1 })
  }
}

/** Checks that must hold in any game, every moment. */
class Watchdog {
  private readonly bot: Bot
  private ticks = 0
  private fellFor = 0
  /** Everyone else who is under the land, and for how many seconds. */
  private readonly sunk = new Map<Entity, number>()
  private entitiesAtStart = 0
  private slow = 0
  private worst = 0
  private last = performance.now()

  constructor(bot: Bot) {
    this.bot = bot
    this.entitiesAtStart = bot.game.world.count
    const seen = (text: string) => bot.note(text)
    const label = (e: Entity) => bot.game.world.get(e, Name)?.name || (e === bot.player ? 'player' : `entity ${e}`)
    bot.game.events.on('combat:death', (d) => {
      seen(`${label(d.entity)} died`)
      bot.report.stats.deaths = (bot.report.stats.deaths ?? 0) + (d.entity === bot.player ? 1 : 0)
      bot.report.stats.kills = (bot.report.stats.kills ?? 0) + (d.killer === bot.player ? 1 : 0)
    })
    bot.game.events.on('combat:hit', (h) => {
      const key = h.attacker === bot.player ? 'damageDealt' : h.target === bot.player ? 'damageTaken' : null
      if (key) bot.report.stats[key] = (bot.report.stats[key] ?? 0) + h.damage
    })
  }

  /** The game stood still for a while, so the time since the last step says nothing about its speed. */
  rested() {
    this.last = performance.now()
  }

  step() {
    const { bot } = this
    const { game } = bot
    const now = performance.now()
    const ms = now - this.last
    this.last = now
    // Ignore the first seconds, when code is still being compiled.
    if (bot.report.seconds > 3) {
      this.worst = Math.max(this.worst, ms)
      if (ms > 50) this.slow++
      bot.report.stats.worstStepMs = Math.round(this.worst * 10) / 10
      bot.report.stats.stepsOver50ms = this.slow
    }
    if (++this.ticks % 15) return

    game.world.each([Transform], (e, t) => {
      const p = t.position
      if (Number.isFinite(p.x + p.y + p.z) && Number.isFinite(t.quaternion.x + t.quaternion.w)) return
      bot.add('blocker', `${game.world.get(e, Name)?.name || 'An entity'} has a broken position (NaN)`)
      p.set(0, 0, 0)
      t.quaternion.identity()
    })

    const me = bot.player
    const land = game.maybe('land')
    if (land) {
      const watch = (e: Entity, t: TransformData, kind: string) => {
        if (e === me) return
        const { x, y, z } = t.position
        // Nothing is known about places that haven't loaded, and then this is false.
        const under = y < land.heightAt(x, z) - 3
        const seconds = under ? (this.sunk.get(e) ?? 0) + 0.25 : 0
        if (under) this.sunk.set(e, seconds)
        else this.sunk.delete(e)
        if (seconds === 1.5) bot.add('problem', `${game.world.get(e, Name)?.name || kind} fell through the world`)
      }
      game.world.each([Motor, Transform], (e, _m, t) => watch(e, t, 'Someone'))
      game.world.each([Body, Transform], (e, b, t) => b.type === 'dynamic' && watch(e, t, 'Something loose'))
    }

    if (me === undefined) return
    const p = bot.position
    const floor = land ? land.heightAt(p.x, p.z) : -200
    this.fellFor = p.y < floor - 3 ? this.fellFor + 0.25 : 0
    if (this.fellFor > 1.5) bot.add('blocker', 'The player fell through the world')
    const speed = game.world.get(me, Motor)?.velocity.length() ?? 0
    bot.report.stats.topSpeed = Math.max(bot.report.stats.topSpeed ?? 0, Math.round(speed * 10) / 10)
    if (speed > 120) bot.add('problem', 'The player is moving impossibly fast')

    const count = game.world.count
    bot.report.stats.entities = count
    if (count > 4000 && count > this.entitiesAtStart * 4)
      bot.add('problem', 'Entities keep piling up; something never cleans up after itself')
  }
}

/** Play a scenario to the end and return what happened. */
export async function playScenario(game: Game, s: Scenario, o: { seed?: number; onShot?: Bot['onShot'] } = {}): Promise<PlaytestReport> {
  const bot = new Bot(game, s.name, o.seed)
  bot.onShot = o.onShot ?? null
  try {
    await s.run(bot)
  } catch (err) {
    bot.blocker(`The scenario stopped: ${(err as Error).stack ?? err}`)
  }
  bot.report.passed = !bot.report.findings.some((f) => f.severity !== 'note')
  return bot.report
}

/** Checks worth running on any game, whatever it's about. */
export const standardScenarios: Scenario[] = [
  {
    name: 'story',
    about: 'Follows the story from the start, for up to half an hour of play.',
    async run(bot) {
      const story = bot.game.maybe('story')
      if (!story?.content.all('campaign').length) return bot.note('This game has no campaign to follow')
      await bot.shot('begin')
      const ended = await bot.story({ minutes: 30 })
      await bot.shot(ended ? 'ending' : 'where it stopped')
    },
  },
  {
    name: 'wander',
    about: 'Runs around, jumps, and slides for two minutes, turning often.',
    async run(bot) {
      await bot.shot('start')
      for (let i = 0; i < 12; i++) {
        const p = bot.position
        const a = bot.rng.range(0, Math.PI * 2)
        const r = bot.rng.range(15, 45)
        const goal = new Vector3(p.x + Math.cos(a) * r, p.y, p.z + Math.sin(a) * r)
        bot.hold('sprint')
        for (let t = 0; t < 8 && hypot(goal.x - bot.position.x, goal.z - bot.position.z) > 3; t += 0.1) {
          bot.steer(goal)
          bot.aim(goal, 0.06)
          if (bot.rng.chance(0.03)) await bot.press('jump', 0.12)
          if (bot.rng.chance(0.02)) await bot.press('slide', 0.5)
          await bot.wait(0.1)
        }
        bot.release('sprint')
        if (i === 6) await bot.shot('halfway')
      }
      bot.stop()
      await bot.shot('end')
    },
  },
  {
    name: 'mash',
    about: 'Presses everything at random for a minute.',
    async run(bot) {
      await bot.mash(60)
      await bot.shot('after')
    },
  },
]
