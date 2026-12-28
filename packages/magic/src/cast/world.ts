import { Combatant } from '@gf/combat'
import { type Entity, type Game, hypot, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { ElementGrid } from '../elements/grid.ts'

/** A body spells can touch, as a cylinder standing on its feet. */
export interface BodyShape {
  entity: Entity
  x: number
  y: number
  z: number
  radius: number
  height: number
}

interface Counted extends BodyShape {
  /** The last time everyone was counted that they were there. */
  count: number
}

const WALLS = Layer.terrain | Layer.static | Layer.dynamic
const FIRM = Layer.terrain | Layer.static
const DOWN = new Vector3(0, -1, 0)
const v = new Vector3()

/**
 * The questions spells ask about the world: what's in the way, who stands
 * where, how high the ground is. Works with whatever is installed: real
 * terrain, physics, both, or a flat plane at zero.
 */
export abstract class Surroundings {
  /** What the ground is made of, and what is burning, freezing, or growing on it. */
  abstract readonly elements: ElementGrid
  /** Everyone who can be hit, refreshed twice per step. */
  readonly bodies: BodyShape[] = []
  readonly game: Game
  private readonly index = new Map<Entity, Counted>()
  private count = 0

  constructor(game: Game) {
    this.game = game
  }

  /** @internal */
  _census() {
    const count = ++this.count
    this.bodies.length = 0
    this.game.world.each([Combatant, Transform], (e, c, t) => {
      if (c.dead || c.protected) return
      let b = this.index.get(e)
      if (!b) this.index.set(e, (b = { entity: e, x: 0, y: 0, z: 0, radius: 0, height: 0, count }))
      b.count = count
      b.x = t.position.x
      b.y = t.position.y
      b.z = t.position.z
      b.radius = c.radius
      b.height = this.game.world.get(e, Motor)?.bodyHeight ?? c.height
      this.bodies.push(b)
    })
    if (this.index.size > this.bodies.length) for (const [e, b] of this.index) if (b.count !== count) this.index.delete(e)
  }

  alive(e: Entity): boolean {
    if (!this.game.world.exists(e)) return false
    return !this.game.world.get(e, Combatant)?.dead
  }

  /** Where someone is, or null if they're gone. Falls back to their Transform if they can't be hit. */
  bodyOf(e: Entity): BodyShape | null {
    const b = this.index.get(e)
    if (b) return b
    const t = this.game.world.exists(e) ? this.game.world.get(e, Transform) : undefined
    if (!t) return null
    const c = this.game.world.get(e, Combatant)
    return { entity: e, x: t.position.x, y: t.position.y, z: t.position.z, radius: c?.radius ?? 0.45, height: c?.height ?? 1.75 }
  }

  hostile(a: Entity, b: Entity): boolean {
    if (a === b) return false
    const combat = this.game.maybe('combat')
    if (combat) return combat.hostile(a, b)
    const x = this.game.world.get(a, Combatant)
    const y = this.game.world.get(b, Combatant)
    return !!x && !!y && x.team !== y.team
  }

  /** First body a moving ball touches between two points. `t` is how far along, 0..1. */
  bodyAcross(
    a: Vector3,
    b: Vector3,
    radius: number,
    owner: Entity,
    everyone: boolean,
    skip?: Set<Entity>,
  ): { entity: Entity; t: number; at: Vector3 } | null {
    let best: BodyShape | null = null
    let first = 2
    for (const o of this.bodies) {
      if (o.entity === owner || skip?.has(o.entity)) continue
      const t = enter(a, b, o, radius)
      if (t === null || t >= first) continue
      if (!everyone && !this.hostile(owner, o.entity)) continue
      first = t
      best = o
    }
    return best ? { entity: best.entity, t: first, at: new Vector3().lerpVectors(a, b, first) } : null
  }

  /** Every body within `radius` of a line. */
  bodiesAlong(a: Vector3, b: Vector3, radius: number, owner: Entity, everyone: boolean): { entity: Entity; at: Vector3 }[] {
    const out: { entity: Entity; at: Vector3 }[] = []
    for (const o of this.bodies) {
      if (o.entity === owner) continue
      const t = enter(a, b, o, radius)
      if (t === null || (!everyone && !this.hostile(owner, o.entity))) continue
      out.push({
        entity: o.entity,
        at: new Vector3().lerpVectors(a, b, t).setY(Math.min(o.y + o.height, Math.max(o.y, a.y + (b.y - a.y) * t))),
      })
    }
    return out
  }

  /** First solid surface or water along a path. */
  wallAcross(
    from: Vector3,
    dir: Vector3,
    length: number,
    radius: number,
  ): { t: number; at: Vector3; normal: Vector3; surface: string } | null {
    if (length < 1e-6) return null
    const physics = this.game.maybe('physics')
    let best: { t: number; at: Vector3; normal: Vector3; surface: string } | null = null
    if (physics) {
      const h =
        radius > 0.3
          ? physics.sphereCast(from, radius * 0.6, dir, length, { layers: WALLS })
          : physics.raycast(from, dir, length + radius, { layers: WALLS })
      if (h) best = { t: Math.min(1, h.distance / length), at: h.point.clone(), normal: h.normal.clone(), surface: h.surface }
    }
    const land = this.game.maybe('land')
    v.copy(from).addScaledVector(dir, length)
    const floor = physics ? null : land ? land.heightAt(v.x, v.z) : this.elements.probe(v.x, v.z).height
    const water = this.waterAt(v.x, v.z)
    for (const level of [floor, water]) {
      if (level === null || from.y <= level || v.y > level) continue
      const t = (from.y - level) / (from.y - v.y)
      if (best && best.t <= t) continue
      best = {
        t,
        at: new Vector3().copy(from).addScaledVector(dir, length * t),
        normal: new Vector3(0, 1, 0),
        surface: level === water ? 'water' : 'dirt',
      }
    }
    return best
  }

  /** Height of the open water at a place, or null. Games without the land service say so in `magicModule({ ground })`. */
  waterAt(x: number, z: number): number | null {
    const land = this.game.maybe('land')
    if (land) return land.waterAt(x, z)
    const g = this.elements.probe(x, z)
    return g.water ? (g.waterLevel ?? g.height) : null
  }

  /** The top of whatever is at a place: a floor, a roof below `near`, the ground, or water. */
  surfaceAt(x: number, z: number, near: number): number {
    const land = this.game.maybe('land')
    const physics = this.game.maybe('physics')
    const ground = land ? land.heightAt(x, z) : physics ? Number.NEGATIVE_INFINITY : this.elements.probe(x, z).height
    let y = Math.max(ground, this.waterAt(x, z) ?? Number.NEGATIVE_INFINITY)
    if (physics) {
      const top = Math.max(near, y) + 1.2
      const h = physics.raycast(v.set(x, top, z), DOWN, 120, { layers: FIRM })
      if (h && h.point.y > y) y = h.point.y
    }
    return Number.isFinite(y) ? y : 0
  }

  /** Where a line of sight ends: a wall, the ground, or water. Null if it runs off into the sky. */
  sight(from: Vector3, dir: Vector3, far: number, _ignore: Entity): Vector3 | null {
    const h = this.wallAcross(from, dir, far, 0)
    if (h) return h.at
    if (dir.y > -0.02) return null
    const land = this.game.maybe('land')
    if (land && !this.game.maybe('physics')) {
      for (let d = 1; d < far; d += 1) {
        const y = from.y + dir.y * d
        const x = from.x + dir.x * d
        const z = from.z + dir.z * d
        if (y <= land.heightAt(x, z)) return new Vector3(x, land.heightAt(x, z), z)
      }
    }
    return null
  }

  /** Closest body that passes a test. */
  nearest(at: Vector3, radius: number, accept: (e: Entity) => boolean): Entity | null {
    let best: Entity | null = null
    let near = radius
    for (const b of this.bodies) {
      const d = hypot(b.x - at.x, b.y + b.height * 0.5 - at.y, b.z - at.z) - b.radius
      if (d < near && accept(b.entity)) {
        near = d
        best = b.entity
      }
    }
    return best
  }

  /** The enemy someone most likely means: near the center of view first, then close by. */
  pick(e: Entity, from: Vector3, look: Vector3, reach: number, cone = 40): Entity | null {
    let best: Entity | null = null
    let score = Number.POSITIVE_INFINITY
    const cos = Math.cos((cone * Math.PI) / 180)
    for (const b of this.bodies) {
      if (b.entity === e || !this.hostile(e, b.entity)) continue
      v.set(b.x - from.x, b.y + b.height * 0.55 - from.y, b.z - from.z)
      const d = v.length()
      if (d > reach || d < 1e-3) continue
      const c = v.dot(look) / d
      if (c < cos) continue
      const s = (1 - c) * 60 + d * 0.35
      if (s < score) {
        score = s
        best = b.entity
      }
    }
    return best
  }
}

/** Where a segment enters an upright cylinder grown by `r`, 0..1, or null if it misses. */
function enter(a: Vector3, b: Vector3, o: BodyShape, r: number): number | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dz = b.z - a.z
  let lo = 0
  let hi = 1
  // Between the feet and the top of the head.
  const y0 = o.y - r - a.y
  const y1 = o.y + o.height + r - a.y
  if (Math.abs(dy) < 1e-9) {
    if (y0 > 0 || y1 < 0) return null
  } else {
    const p = y0 / dy
    const q = y1 / dy
    lo = Math.max(lo, Math.min(p, q))
    hi = Math.min(hi, Math.max(p, q))
    if (lo > hi) return null
  }
  // Within the round.
  const x = a.x - o.x
  const z = a.z - o.z
  const R = o.radius + r
  const A = dx * dx + dz * dz
  const C = x * x + z * z - R * R
  if (A < 1e-12) return C <= 0 ? lo : null
  const B = x * dx + z * dz
  const D = B * B - A * C
  if (D < 0) return null
  const s = Math.sqrt(D)
  lo = Math.max(lo, (-B - s) / A)
  hi = Math.min(hi, (-B + s) / A)
  return lo <= hi ? lo : null
}
