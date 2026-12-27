import { Combatant, Fighter } from '@gf/combat'
import { at, type Entity, type Game, Name, Player, Transform } from '@gf/core'
import { Caster, SpellHand } from '@gf/magic'
import { defineMovement, Motor, type MovementProfile, movementProfile } from '@gf/movement'
import type { Bodies } from './bodies.ts'
import { groundAt } from './who.ts'

/** Who the player is and what they can do from the start. */
export interface HeroDef {
  /** Character to draw: one of the ready-made cast in @gf/anim, or one made with `defineCharacter`. */
  look?: string
  /** Movement profile. 'hero' has every move: slides, wall runs, air dashes, and the rest. */
  moves?: string
  /** Moves they can't do until something in the story unlocks them, with `{ unlock: 'move', id: 'glide' }`. */
  locked?: readonly Move[]
  /** Movesets carried, first one in hand. With items in the story, what the player wears decides instead. */
  weapons?: string[]
  /** Spells known from the start, in the order of their buttons. */
  spells?: string[]
  /** The spell on its own button. */
  ultimate?: string
  /**
   * Things the player always has at least this many of after a rest or a
   * defeat, by item id: `{ tonic: 3 }`. A hard fight can then be tried again
   * without shopping first.
   */
  refill?: Readonly<Record<string, number>>
  hp?: number
  mana?: number
  height?: number
  radius?: number
  team?: string
}

/** What a skill, item, or quest can unlock. */
export type Move = keyof typeof moves
const moves = {
  'air-jump': (p: MovementProfile, on: boolean, full: MovementProfile) => {
    p.jump.airJumps = on ? Math.max(1, full.jump.airJumps) : 0
  },
  'wall-jump': flip('bounce'),
  'wall-run': flip('wallrun'),
  climb: flip('climb'),
  mantle: flip('mantle'),
  slide: flip('slide'),
  dash: flip('dash'),
  glide: flip('glide'),
  grapple: flip('grapple'),
  swim: flip('swim'),
  fly: flip('fly'),
}
function flip(part: 'bounce' | 'wallrun' | 'climb' | 'mantle' | 'slide' | 'dash' | 'glide' | 'grapple' | 'swim' | 'fly') {
  return (p: MovementProfile, on: boolean) => {
    p[part].on = on
  }
}
/** A hero with moves to learn has a profile of their own, so nobody else forgets how to jump. */
const profileOf = (hero: HeroDef) => (hero.locked?.length ? 'player' : (hero.moves ?? 'hero'))

/** Create the player, or move the one there is. */
export function placeHero(game: Game, hero: HeroDef, x: number, z: number, yaw = 0): Entity {
  const { world } = game
  const y = groundAt(game, x, z) + 0.05
  let e = world.first(Player, Transform)
  if (e !== undefined) {
    game.service('movement').place(e, x, y, z, yaw)
    return e
  }
  const height = hero.height ?? 1.75
  const radius = hero.radius ?? 0.35
  e = world.spawn(
    at(x, y, z, yaw),
    Player(),
    Name({ name: game.maybe('story')?.playerName ?? '' }),
    Motor({ profile: profileOf(hero), height, radius, yaw }),
    Combatant({ team: hero.team ?? 'heroes', hp: hero.hp ?? 100, maxHp: hero.hp ?? 100, height, radius }),
    Fighter({ weapons: [...(hero.weapons ?? ['longsword'])] }),
  )
  if (game.maybe('magic')) {
    const spells = [...(hero.spells ?? [])]
    if (hero.ultimate && !spells.includes(hero.ultimate)) spells.push(hero.ultimate)
    world.add(e, Caster({ spells, mana: hero.mana ?? 100, maxMana: hero.mana ?? 100 }))
    world.add(e, SpellHand({ slots: (hero.spells ?? []).slice(0, 8), ultimate: hero.ultimate ?? '' }))
  }
  game.events.emit('player:spawn', { entity: e })
  return e
}

/**
 * Keeps the player's hands in step with what they wear and what they've
 * learned, and puts the player's own state into saved games.
 */
export function bindHero(game: Game, hero: HeroDef, bodies: Bodies): void {
  const { world, events } = game
  const rpg = game.maybe('rpg')
  const story = game.maybe('story')
  const me = () => world.first(Player, Transform)

  // --- weapons ---

  const rearm = () => {
    const e = me()
    if (e === undefined || !rpg || !story) return
    const f = world.get(e, Fighter)
    if (!f) return
    const worn = (['main', 'off'] as const).map((slot) => rpg.hero.equipment.get(slot)).filter((s) => s !== null && s !== undefined)
    const armed = worn.map((s) => story.content.get('item', s.item)).filter((d) => d.moveset)
    const sets = armed.length ? armed.map((d) => d.moveset as string) : (hero.weapons ?? ['unarmed'])
    if (armed[0]?.model) bodies.designs.set(e, armed[0].model)
    else bodies.designs.delete(e)
    if (sets.join() !== f.weapons.join()) {
      f.weapons = sets
      f.weapon = Math.min(f.weapon, sets.length - 1)
    }
    bodies.arm(e)
  }
  if (rpg) {
    events.on('rpg:equip', rearm)
    events.on('player:spawn', rearm)
    events.on('game:load', rearm)
  }

  // --- supplies ---

  if (rpg && hero.refill) {
    const refill = () => {
      for (const [id, n] of Object.entries(hero.refill ?? {})) {
        const missing = n - rpg.hero.inventory.count(id)
        if (missing > 0) rpg.hero.inventory.add(id, missing)
      }
    }
    events.on('story:rest', refill)
    events.on('story:respawn', refill)
  }

  // --- spells ---

  if (rpg && game.maybe('magic')) {
    const learn = () => {
      const e = me()
      const c = e === undefined ? undefined : world.get(e, Caster)
      const hand = e === undefined ? undefined : world.get(e, SpellHand)
      if (!c || !hand) return
      const known = new Set([...(hero.spells ?? []), ...(hero.ultimate ? [hero.ultimate] : []), ...rpg.hero.unlocked('spell')])
      for (const id of known) {
        if (!game.service('magic').book.has(id))
          throw new Error(
            `Something teaches the spell "${id}", which isn't in the spellbook. Check its id, or add it with magic: { spells }.`,
          )
        if (c.spells.includes(id)) continue
        c.spells.push(id)
        // New spells go straight into a free place, so they can be tried at once.
        if (id === hero.ultimate) continue
        const free = Array.from({ length: 8 }, (_, i) => i).find((i) => !hand.slots[i])
        if (free !== undefined && !hand.slots.includes(id)) hand.slots[free] = id
      }
      c.spells = c.spells.filter((s) => known.has(s))
      c.upgrades = rpg.hero.upgrades('spell')
    }
    events.on('rpg:unlock', learn)
    events.on('player:spawn', learn)
    events.on('game:load', learn)
  }

  // --- moves ---

  if (hero.locked?.length) {
    const full = movementProfile(hero.moves ?? 'hero')
    const mine = defineMovement({ name: 'player', extends: full.name })
    const unlock = () => {
      const known = new Set(rpg?.hero.unlocked('move'))
      for (const id of hero.locked ?? []) moves[id](mine, known.has(id), full)
    }
    unlock()
    events.on('rpg:unlock', unlock)
    events.on('player:spawn', unlock)
    events.on('game:load', unlock)
  }

  // --- saved games ---

  game.saves.register({
    key: 'hero',
    version: 1,
    save() {
      const e = me()
      if (e === undefined) return null
      const { position: p } = world.need(e, Transform)
      return {
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: world.get(e, Motor)?.yaw ?? 0,
        weapon: world.get(e, Fighter)?.weapon ?? 0,
        mana: world.get(e, Caster)?.mana ?? 0,
        slots: world.get(e, SpellHand)?.slots ?? [],
        ultimate: world.get(e, SpellHand)?.ultimate ?? '',
      }
    },
    load(d) {
      if (!d) return
      const e = me() ?? placeHero(game, hero, d.x, d.z, d.yaw)
      game.maybe('movement')?.place(e, d.x, d.y + 0.05, d.z, d.yaw)
      const f = world.get(e, Fighter)
      if (f) f.weapon = Math.min(d.weapon, f.weapons.length - 1)
      const c = world.get(e, Caster)
      if (c) c.mana = d.mana
      const hand = world.get(e, SpellHand)
      if (hand) Object.assign(hand, { slots: [...d.slots], ultimate: d.ultimate })
    },
    reset() {
      // A new game starts with a new body, so nothing from the last one lingers.
      const e = me()
      if (e !== undefined) world.destroy(e)
      world.flush()
    },
  })
}
