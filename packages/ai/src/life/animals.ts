import { Vector3 } from 'three'
import type { AttackDef } from '../attacks/def.ts'
import type { Mind } from '../brain/mind.ts'
import type { Behavior, Option } from '../brain/script.ts'
import type { Style } from '../enemies/define.ts'
import type { Percept, SensesDef } from '../senses/types.ts'
import { placeNear } from './activities.ts'
import { flat } from './manners.ts'

/** A wild or tame animal that would rather be left alone. Predators are enemies with `hunts: ['wildlife']`. */
export interface AnimalDef {
  id: string
  name: string
  about?: string
  /** Creature to draw. */
  look: string
  scale?: number
  hp: number
  radius: number
  height: number
  /** Movement profile. Default 'beast'. Use 'flyer' for birds, together with `flies`. */
  moves?: string
  speed?: number
  /** Meters at which it stops and stares, and at which it runs. */
  wary: number
  flight: number
  /** Meters it runs before it calms down. */
  runs: number
  /** Meters between neighbors. 0 lives alone. */
  herd?: number
  /** Meters its grazing takes it from where it lives. Default 18. */
  roam?: number
  /** Teams it runs from. Default: everyone. An empty list makes it tame. */
  fears?: readonly string[]
  /** Takes to the air instead of running. */
  flies?: boolean
  /** Turns and fights when hurt or cornered. */
  defends?: { style: Style; attacks: readonly AttackDef[] }
  /** What it does all day. Default `['graze']`. */
  acts?: readonly string[]
  senses?: Partial<SensesDef>
  changes?: Behavior | Record<string, Partial<Option> | null>
  voice?: string
}

export const animals = new Map<string, AnimalDef>()
export function defineAnimal(def: AnimalDef): AnimalDef {
  if (def.flight > def.wary)
    throw new Error(`Animal "${def.id}" runs at ${def.flight} m, before it notices anyone at ${def.wary} m. Make \`wary\` the larger one`)
  if (def.flies && (def.moves ?? 'beast') !== 'flyer')
    throw new Error(`Animal "${def.id}" flies, so set \`moves: 'flyer'\` or another profile with flight`)
  animals.set(def.id, def)
  return def
}
export function animalById(id: string): AnimalDef {
  const d = animals.get(id)
  if (!d)
    throw new Error(
      `No animal named "${id}". Known: ${[...animals.keys()].join(', ') || "none; import '@gf/ai/life/samples' or define one"}`,
    )
  return d
}

/** The closest thing it's afraid of and knows about. */
function threatTo(me: Mind): Percept | null {
  let best: Percept | null = null
  let near = Number.POSITIVE_INFINITY
  for (const p of me.aware.others.values()) {
    if (p.suspicion < 0.6) continue
    const d = me.gap(p)
    if (d < near) {
      near = d
      best = p
    }
  }
  return best
}

/** Where the herd is grazing. It moves on every minute or so. */
function pasture(me: Mind, roam: number): Vector3 {
  const { squad } = me
  const holder = squad ?? me
  const known = holder.recall<Vector3>('pasture')
  if (known) return known
  const home = squad?.members[0]?.home ?? me.home
  const next = placeNear(me, home, roam)
  holder.note('pasture', next, me.rng.range(35, 80))
  return next
}

/** Eat, look up, wander a few steps, eat. Herds stay loosely together. */
export const graze = (def: AnimalDef): Option => ({
  id: 'graze',
  score: 3,
  loose: true,
  *run(me) {
    const acts = def.acts ?? ['graze']
    for (;;) {
      const n = me.squad?.living ?? 1
      const middle = pasture(me, def.roam ?? 18)
      const spread = def.herd ? def.herd * Math.sqrt(n) * 0.7 : 5
      me.legs.lookAt(null)
      if (def.flies) me.legs.landed = true
      if (flat(me.at, middle) > spread || me.rng.chance(0.6))
        yield* me.goTo(placeNear(me, middle, spread), {
          pace: flat(me.at, middle) > spread * 3 ? 'walk' : 'stroll',
          within: 0.5,
          seconds: 16,
        })
      for (let i = me.rng.int(1, 3); i > 0; i--) {
        const seconds = me.rng.range(3, 8)
        me.pose(me.rng.pick(acts), seconds)
        yield seconds
        if (me.rng.chance(0.4)) {
          me.pose('look-up', 1.4)
          yield me.rng.range(0.9, 1.8)
        }
      }
      me.pose(null)
    }
  },
})

/** Head up, stock still, staring at whoever it is. The moment to stop moving. */
export const heed = (def: AnimalDef): Option => ({
  id: 'heed',
  score: 30,
  when: (me) => {
    const p = threatTo(me)
    return p !== null && me.gap(p) < def.wary
  },
  *run(me) {
    const p = threatTo(me)
    if (!p) return false
    me.legs.stand()
    me.legs.lookAt(p.at)
    me.pose('alert', 1.6)
    yield me.rng.range(0.7, 1.5)
    me.legs.lookAt(null)
    return true
  },
})

/** Run, and take the whole herd along. */
export const bolt = (def: AnimalDef): Option => ({
  id: 'bolt',
  score: 85,
  urgency: 1,
  when: (me) => {
    if (me.recall('cornered') !== undefined) return false
    if (me.recall('spooked') !== undefined || me.squad?.recall('stampede') !== undefined) return true
    const p = threatTo(me)
    return p !== null && me.gap(p) < def.flight
  },
  *run(me) {
    const from = new Vector3().copy(threatTo(me)?.at ?? me.recall<Vector3>('spooked') ?? me.squad?.recall<Vector3>('stampede') ?? me.at)
    // The rest follow a beat later, one after another.
    if (me.squad && me.squad.recall('stampede') === undefined) me.squad.note('stampede', from.clone(), 1.2)
    else yield me.rng.range(0.05, 0.35)
    me.pose(null)
    me.say('bolt')
    const start = me.at.clone()
    const end = me.now + 5 + def.runs / 4
    if (def.flies) {
      me.legs.landed = false
      me.legs.altitude = me.rng.range(8, 14)
    }
    me.legs.lookAt(null)
    // Nobody can keep it up forever, and some tire sooner than others. Hunters count on that.
    const top = me.legs.speedOf('sprint')
    let breath = me.recall<number>('breath') ?? me.rng.range(2.5, 6)
    for (;;) {
      const p = threatTo(me)
      // Far enough, unless something is still right behind it.
      if ((me.now > end || flat(me.at, start) > def.runs) && (!p || me.gap(p) > def.flight)) break
      if (p && me.gap(p) < def.wary * 1.5) from.copy(p.at)
      if (me.attacks.length > 0 && me.legs.stuck > 0.9 && p && me.gap(p) < 3) {
        me.note('cornered', true, 7)
        break
      }
      breath -= 0.1
      me.legs.away(from, top * (breath > 0 ? 1 : Math.max(0.56, 1 + breath * 0.22)))
      yield 0.1
    }
    me.note('breath', Math.max(1, breath), 20)
    if (def.flies) {
      // Circle down to somewhere quiet.
      const spot = placeNear(me, me.at, 12)
      me.legs.altitude = 0.4
      yield* me.goTo(spot, { pace: 'run', within: 1.5, seconds: 12 })
      me.legs.landed = true
    }
    me.legs.stand()
    me.forget('spooked')
    // This is where it lives now.
    me.home.copy(me.at)
    ;(me.squad ?? me).note('pasture', me.at.clone(), me.rng.range(20, 50))
    return true
  },
})

export const wildLife = (def: AnimalDef): Behavior => [graze(def), heed(def), bolt(def)]
