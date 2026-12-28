import type { Entity } from '@gf/core'
import { hypot } from '@gf/core'
import { Vector3 } from 'three'
import { Beam, type BeamOptions } from './beam.ts'
import { type Bolt, type BoltOptions, throwBolts } from './bolt.ts'
import type { Cast } from './cast.ts'
import type { Construct } from './construct.ts'
import { Field, type FieldOptions, Wave, type WaveOptions } from './field.ts'
import type { Payload } from './payload.ts'
import { Ward, type WardOptions } from './ward.ts'

export interface BurstOptions {
  payload: Payload
  /** Seconds to wait. */
  delay?: number
  at?: (cast: Cast) => Vector3
}

export interface ChainOptions {
  /** How many bodies it can reach. */
  jumps: number
  /** Longest gap between them, in meters. */
  reach: number
  /** Seconds between jumps. */
  delay?: number
  /** Strength kept at each jump. */
  keep?: number
  payload: Payload
  /** Runs for each link, for drawing it. */
  look?: (cast: Cast, from: Vector3, to: Vector3, jump: number) => void
}

export interface RainOptions {
  count: number
  /** Spread over this many seconds. */
  seconds: number
  /** Meters around the aimed point. */
  radius: number
  /** Height they start from. */
  height?: number
  /** How far they lean from straight down, in degrees. */
  slant?: number
  bolt: Omit<BoltOptions, 'from' | 'toward' | 'count'>
  /** Share of them that seek out enemies in the area instead of falling at random. */
  seek?: number
  /** Where number `i` falls, relative to the aimed point. Overrides the random scatter. */
  pattern?: (i: number, cast: Cast) => { x: number; z: number }
}

export interface BlinkOptions {
  /** Meters. */
  distance: number
  /** Applied where the caster was, and where they appear. */
  leave?: Payload
  arrive?: Payload
  /** Seconds that nothing can hit them. */
  safe?: number
  look?: (cast: Cast, from: Vector3, to: Vector3) => void
}

export interface ImbueOptions {
  /** Weapon hits it lasts for. */
  hits: number
  seconds: number
  /** Added to every hit. */
  payload: Payload
}

export interface MendOptions {
  radius: number
  /** Seconds over which stones fly back. */
  seconds: number
  heal?: number
}

export interface BindOptions {
  seconds: number
  /** Meters around the target that are caught too. */
  radius?: number
  payload?: Payload
  look?: (cast: Cast, e: Entity) => void
}

/** Everything a release can send out, by kind. */
export type Delivery =
  | ({ kind: 'bolt' } & BoltOptions)
  | ({ kind: 'beam' } & BeamOptions)
  | ({ kind: 'burst' } & BurstOptions)
  | ({ kind: 'chain' } & ChainOptions)
  | ({ kind: 'field' } & FieldOptions)
  | ({ kind: 'wave' } & WaveOptions)
  | ({ kind: 'rain' } & RainOptions)
  | ({ kind: 'ward' } & WardOptions)
  | ({ kind: 'blink' } & BlinkOptions)
  | ({ kind: 'imbue' } & ImbueOptions)
  | ({ kind: 'mend' } & MendOptions)
  | ({ kind: 'bind' } & BindOptions)
  | { kind: `custom:${string}`; [option: string]: unknown }

type Runner = (cast: Cast, d: any) => Construct[]
const runners = new Map<string, Runner>()

/** Add a kind of delivery. Ids start with `custom:` so typos in the built-in ones are caught. */
export function defineDelivery(kind: `custom:${string}`, run: Runner) {
  runners.set(kind, run)
}

/** @internal Used through `cast.deliver`. */
export function deliver(cast: Cast, d: Delivery): Construct[] {
  const run = runners.get(d.kind)
  if (!run)
    throw new Error(`Spell "${cast.spell.id}" uses delivery "${d.kind}", which isn't defined. Known: ${[...runners.keys()].join(', ')}`)
  return run(cast, d)
}

const set = <K extends Delivery['kind']>(kind: K, run: (cast: Cast, d: Extract<Delivery, { kind: K }>) => Construct[]) =>
  void runners.set(kind, run)

set('bolt', (cast, d) => throwBolts(cast, d))
set('beam', (cast, d) => {
  const b = cast.magic.place(new Beam(cast, d))
  d.look?.(b)
  return [b]
})
set('burst', (cast, d) => {
  const at = d.at ? d.at(cast) : cast.spell.aim.at === 'self' ? cast.feet() : cast.point.clone()
  cast.after(d.delay ?? 0, () => void cast.land(d.payload, at, { direction: cast.direction }))
  return []
})
set('field', (cast, d) => {
  const f = cast.magic.place(new Field(cast, d))
  d.look?.(f)
  return [f]
})
set('wave', (cast, d) => {
  const w = cast.magic.place(new Wave(cast, d))
  d.look?.(w)
  return [w]
})
set('ward', (cast, d) => {
  const w = cast.magic.place(new Ward(cast, d))
  d.look?.(w)
  return [w]
})

set('chain', (cast, d) => {
  const { magic } = cast
  const seen = new Set<Entity>([cast.caster])
  const jump = (from: Vector3, e: Entity | null, n: number, strength: number) => {
    if (e === null || n >= d.jumps) return
    const b = magic.bodyOf(e)
    if (!b) return
    seen.add(e)
    const to = new Vector3(b.x, b.y + b.height * 0.55, b.z)
    d.look?.(cast, from, to, n)
    const ward = magic.wardAcross(from, to, cast.caster)
    if (ward) {
      // Lightning can't be thrown back like a bolt, but a perfect ward earths it into the one who sent it.
      if (
        ward.ward.takeBlow((d.payload.hit?.damage ?? 0) * cast.power * strength, ward.at) === 0 &&
        ward.ward.perfect &&
        magic.alive(cast.caster)
      ) {
        const back = cast.chest()
        d.look?.(cast, ward.at, back, n)
        cast.land(d.payload, back, { target: cast.caster, owner: ward.ward.owner, strength })
      }
      return
    }
    cast.land(d.payload, to, { target: e, direction: to.clone().sub(from).normalize(), strength })
    const next = magic.nearest(to, d.reach * Math.sqrt(cast.scale), (o) => !seen.has(o) && magic.hostile(cast.caster, o))
    if (next !== null) cast.after(d.delay ?? 0.06, () => jump(to, next, n + 1, strength * (d.keep ?? 0.85)))
  }
  const first = cast.target ?? magic.nearest(cast.point, d.reach, (o) => magic.hostile(cast.caster, o))
  if (first !== null) jump(cast.hand(), first, 0, 1)
  else {
    const hand = cast.hand()
    d.look?.(cast, hand, cast.point, 0)
    cast.land(d.payload, cast.point)
  }
  return []
})

set('rain', (cast, d) => {
  const { magic } = cast
  const height = d.height ?? 26
  const slant = Math.tan(((d.slant ?? 8) * Math.PI) / 180) * height
  const lean = cast.rng.float() * Math.PI * 2
  const center = cast.point.clone()
  for (let i = 0; i < d.count; i++) {
    cast.after((d.seconds * i) / Math.max(1, d.count), () => {
      // A steered rain follows the aim while it falls.
      if (cast.spell.aim.steer) center.copy(magic.aimOf(cast))
      const spot = new Vector3()
      const p = d.pattern?.(i, cast)
      if (p) spot.set(center.x + p.x * cast.scale, center.y, center.z + p.z * cast.scale)
      else {
        // Even over the whole disc, not bunched in the middle.
        const r = Math.sqrt(cast.rng.float()) * d.radius * cast.scale
        const a = cast.rng.float() * Math.PI * 2
        spot.set(center.x + Math.cos(a) * r, center.y, center.z + Math.sin(a) * r)
        if (d.seek && cast.rng.float() < d.seek) {
          const near = magic.bodies.filter(
            (b) => magic.hostile(cast.caster, b.entity) && hypot(b.x - center.x, b.z - center.z) < d.radius * cast.scale,
          )
          if (near.length > 0) {
            const b = cast.rng.pick(near)
            spot.set(b.x, b.y, b.z)
          }
        }
      }
      spot.y = magic.surfaceAt(spot.x, spot.z, center.y + 2)
      const from = new Vector3(spot.x + Math.cos(lean) * slant, spot.y + height, spot.z + Math.sin(lean) * slant)
      throwBolts(cast, { life: 6, ...d.bolt, from: () => from, toward: () => spot })
    })
  }
  return []
})

set('blink', (cast, d) => {
  const from = cast.feet()
  const to = cast.magic.blink(cast.caster, cast.direction, d.distance * cast.scale, d.safe ?? 0.25)
  if (d.leave) cast.land(d.leave, from)
  d.look?.(cast, from, to)
  if (d.arrive) cast.land(d.arrive, to)
  return []
})
set('imbue', (cast, d) => {
  cast.magic.imbue(cast, d)
  return []
})
set('mend', (cast, d) => {
  const at = cast.spell.aim.at === 'self' ? cast.feet() : cast.point.clone()
  cast.magic.mend(cast, at, d)
  return []
})
set('bind', (cast, d) => {
  const { magic } = cast
  const at = cast.mark()
  const caught = d.radius
    ? magic.bodies
        .filter((b) => magic.hostile(cast.caster, b.entity) && hypot(b.x - at.x, b.z - at.z) < (d.radius as number) * cast.scale)
        .map((b) => b.entity)
    : cast.target !== null
      ? [cast.target]
      : []
  for (const e of caught) {
    magic.bind(e, d.seconds * cast.mods.seconds, cast.caster)
    d.look?.(cast, e)
    const b = magic.bodyOf(e)
    if (d.payload && b) cast.land(d.payload, new Vector3(b.x, b.y, b.z), { target: e, direction: new Vector3(0, 1, 0) })
  }
  return []
})

export type { Bolt }
