import { hypot } from '@gf/core'
import { Layer, lasting, type PhysicsService, queryGroups, RAPIER, Solid } from '@gf/physics'
import { Vector3 } from 'three'

/**
 * Gap kept between a character and everything else, in meters. A shape cast
 * that starts in contact reports the contact instead of what lies ahead, so
 * the body must always stay slightly clear of every surface.
 */
export const SKIN = 0.015

/** The upright capsule that stands in for a character. */
export interface Hull {
  radius: number
  height: number
  /** Raises the bottom off the feet. On the ground, the legs are not solid; steps and rubble pass under. */
  lift: number
}

export class Touch {
  /** How far the body can move before touching, with the gap already taken off. */
  distance = 0
  /** Points away from the surface. */
  readonly normal = new Vector3()
  readonly point = new Vector3()
  collider: RAPIER.Collider | null = null
  /** The body was in contact before it moved. */
  already = false
}

export class Ground {
  found = false
  /** Height of the ground under the feet. */
  y = 0
  readonly normal = new Vector3(0, 1, 0)
  collider: RAPIER.Collider | null = null
  /** Leaning on a face too steep to stand on. Points away from it, level. */
  readonly steep = new Vector3()
  leaning = false
}

/** What a move ran into. */
export class MoveReport {
  wall = false
  readonly wallNormal = new Vector3()
  readonly wallPoint = new Vector3()
  wallCollider: RAPIER.Collider | null = null
  /** The wall is only a little taller than a step. */
  edge = false
  floor = false
  ceiling = false
}

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 }
const DOWN = { x: 0, y: -1, z: 0 }
const UP = new Vector3(0, 1, 0)

const at = new Vector3()
const dir = new Vector3()
const from = new Vector3()
const middle = new Vector3()
const size = new Vector3()
const trial = new Vector3()
const crease = new Vector3()
const start = new Vector3()
const begin = new Vector3()
const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 })
const sweepHit = new Touch()
const planes = Array.from({ length: 6 }, () => new Vector3())

// Answers from Rapier, used again for the next question.
const zero = () => new RAPIER.Vector3(0, 0, 0)
const landing = new RAPIER.ColliderShapeCastHit(null as never, 0, zero(), zero(), zero(), zero())
const under = new RAPIER.RayColliderIntersection(null as never, 0, zero())
const beside = new RAPIER.RayColliderIntersection(null as never, 0, zero())

/** Collision for characters: the few queries that every move is built from. */
export class Collide {
  readonly physics: PhysicsService
  /** What characters bump into. */
  mask = Solid
  /** Called when a character runs into a loose object. Returns how fast the object now moves away, in m/s. */
  onPush: ((collider: RAPIER.Collider, touch: Touch, velocity: Vector3) => number) | null = null
  /**
   * Height of land that isn't solid, or null where physics knows all there is
   * to know. Land is solid only near players, and people live everywhere.
   */
  landAt: ((feet: Vector3, normal: Vector3) => number | null) | null = null

  private readonly capsules = new Map<number, RAPIER.Capsule>()
  private readonly balls = new Map<number, RAPIER.Ball>()

  constructor(physics: PhysicsService) {
    this.physics = physics
  }

  /** How far can the body move this way? Returns true if something is in the way, with the details in `out`. */
  sweep(feet: Vector3, hull: Hull, direction: Vector3, distance: number, out: Touch, except?: RAPIER.Collider): boolean {
    this.center(feet, hull)
    const h = this.cast(at, direction, this.capsule(hull), distance + SKIN, except)
    if (!h) return false
    out.normal.copy(h.normal1 as Vector3)
    const into = -out.normal.dot(direction)
    // Stop short by more when grazing, so the gap across the surface stays the same.
    const free = h.time_of_impact - SKIN / Math.max(into, 0.2)
    if (free >= distance) return false
    out.distance = Math.max(0, free)
    out.already = h.time_of_impact <= 1e-6
    out.collider = h.collider
    this.physics.absolute(h.witness1, out.point)
    return true
  }

  /** Is there room for the body here? */
  fits(feet: Vector3, hull: Hull): boolean {
    let ok = true
    this.contacts(feet, hull, 0, (distance) => {
      if (distance < -0.012) ok = false
      return ok
    })
    return ok
  }

  /**
   * Push the body out of anything it overlaps: a door that closed on it, a
   * crate that fell, terrain that streamed in. Returns how much overlap is left.
   */
  resolve(feet: Vector3, hull: Hull, velocity?: Vector3): number {
    let worst = 0
    for (let i = 0; i < 6; i++) {
      worst = 0
      let terrain = false
      this.contacts(feet, hull, 0, (distance, normal, collider) => {
        if (distance < worst) {
          worst = distance
          dir.copy(normal)
          terrain = this.physics.tagOf(collider)?.layer === Layer.terrain
        }
        return true
      })
      if (worst > -0.002) return 0
      // Deep inside terrain, the nearest way out may be sideways through the ground. The right way is always up.
      if (terrain && worst < -0.12) {
        const y = this.surfaceBelow(feet.x, feet.y + 4, feet.z, 4 + hull.height)
        if (y !== null && y > feet.y) {
          feet.y = y + SKIN - hull.lift
          continue
        }
      }
      feet.addScaledVector(dir, SKIN - worst)
      const into = velocity ? velocity.dot(dir) : 0
      if (velocity && into < 0) velocity.addScaledVector(dir, -into)
    }
    return -worst
  }

  /**
   * Move by `velocity * dt`, sliding along whatever is in the way. Changes
   * `feet` and `velocity`. With `walking`, walls only push sideways, so running
   * into a slanted one doesn't lift or dig.
   */
  move(feet: Vector3, velocity: Vector3, dt: number, hull: Hull, walking: boolean, walkable: number, out: MoveReport): MoveReport {
    out.wall = out.floor = out.ceiling = out.edge = false
    out.wallCollider = null
    start.copy(velocity)
    begin.copy(feet)
    let left = dt
    let touched = 0
    for (let i = 0; i < 6 && left > 1e-6; i++) {
      const speed = velocity.length()
      if (speed < 1e-4) break
      dir.copy(velocity).divideScalar(speed)
      const want = speed * left
      if (!this.sweep(feet, hull, dir, want, sweepHit)) {
        feet.addScaledVector(dir, want)
        break
      }
      const n = sweepHit.normal
      // The round bottom of the body would ride up over the edge of a wall just taller than a step, and trip on it.
      if (walking && n.y > 0.05 && n.y < 0.999 && this.squareUp(sweepHit, walkable)) out.edge = true
      const into = -n.dot(dir)
      if (sweepHit.already && into < 0.01) {
        // Touching something it isn't moving into. Step away from it and try again.
        feet.addScaledVector(n, SKIN)
        continue
      }
      feet.addScaledVector(dir, sweepHit.distance)
      left *= 1 - sweepHit.distance / want

      const body = sweepHit.collider?.parent()
      const gives = body?.isDynamic() && this.onPush ? this.onPush(sweepHit.collider as RAPIER.Collider, sweepHit, velocity) : 0

      if (n.y >= walkable) out.floor = true
      else if (n.y < -0.6) out.ceiling = true
      else {
        out.wall = true
        out.wallNormal.copy(n)
        out.wallPoint.copy(sweepHit.point)
        out.wallCollider = sweepHit.collider
      }
      if (walking && n.y < walkable && n.x * n.x + n.z * n.z > 0.01) {
        n.y = 0
        n.normalize()
      }
      // Neighboring triangles of one wall count as one plane, or they'd wedge the body between themselves.
      let slot = touched
      for (let j = 0; j < touched; j++) if (planes[j].dot(n) > 0.985) slot = j
      if (slot === touched && touched < planes.length - 1) touched++
      planes[slot].copy(n)
      clip(velocity, touched)
      if (gives > 0.05) {
        // It moves out of the way next step, so keep pace with it.
        velocity.addScaledVector(n, -gives)
        break
      }
      // Never bounce back the way it came.
      if (velocity.dot(start) <= 0) {
        velocity.set(0, 0, 0)
        break
      }
    }
    this.guard(begin, feet, velocity, hull, walkable, out)
    return out
  }

  /** When the body met the top edge of a wall, use the direction the wall faces. */
  private squareUp(hit: Touch, walkable: number): boolean {
    const n = hit.normal
    const level = hypot(n.x, n.z)
    from.copy(hit.point)
    from.y -= 0.03
    from.x += (n.x / level) * 0.1
    from.z += (n.z / level) * 0.1
    ray.origin = this.physics.local(from, at)
    ray.dir = { x: -n.x / level, y: 0, z: -n.z / level }
    const face = this.look(ray, 0.16, false, beside)
    if (!face || Math.abs(face.normal.y) >= walkable) return false
    n.set(face.normal.x, 0, face.normal.z).normalize()
    return true
  }

  /**
   * The middle of the body can never pass through a surface, whatever the sweep
   * said. Shape casts lose precision against faces hundreds of meters long and
   * can miss them. Rays don't.
   */
  private guard(old: Vector3, feet: Vector3, velocity: Vector3, hull: Hull, walkable: number, out: MoveReport) {
    trial.subVectors(feet, old)
    const length = trial.length()
    if (length < 1e-5) return
    trial.divideScalar(length)
    from.copy(old)
    from.y += (hull.lift + hull.height) / 2
    this.physics.local(from, at)
    ray.origin = at
    ray.dir = trial
    const h = this.look(ray, length + hull.radius * 0.5, false, beside)
    if (!h) return
    const n = dir.copy(h.normal as Vector3)
    const into = -n.dot(trial)
    if (into <= 0.01) return
    feet.copy(old).addScaledVector(trial, Math.max(0, h.timeOfImpact - (hull.radius + SKIN) / into))
    const v = velocity.dot(n)
    if (v < 0) velocity.addScaledVector(n, -v)
    if (n.y >= walkable) out.floor = true
    else if (n.y > -0.6) {
      out.wall = true
      out.wallNormal.copy(n)
      out.wallCollider = h.collider
    } else out.ceiling = true
  }

  /** Is this point under the surface of a heightfield? Everything down there looks like open space. */
  buried(x: number, y: number, z: number): number | null {
    from.set(x, y, z)
    this.physics.local(from, at)
    ray.origin = at
    ray.dir = UP
    const h = this.physics.world.castRay(ray, 400, false, undefined, queryGroups(Layer.terrain))
    return h && h.collider.shape.type === RAPIER.ShapeType.HeightField ? y + h.timeOfImpact : null
  }

  /**
   * Find the ground under the feet. A ball the width of the body is lowered from
   * knee height, so stairs feel like ramps and small gaps don't exist, and a
   * ray under the center gives the true slope.
   */
  ground(feet: Vector3, radius: number, lift: number, snap: number, walkable: number, out: Ground): boolean {
    if (this.feel(feet, radius, lift, snap, walkable, out)) return true
    const y = this.landAt?.(feet, out.normal) ?? null
    if (y === null || feet.y - y > snap) return false
    out.found = true
    out.leaning = false
    out.y = y
    out.collider = null
    // Nobody slides about out there.
    if (out.normal.y < walkable) out.normal.set(0, 1, 0)
    return true
  }

  private feel(feet: Vector3, radius: number, lift: number, snap: number, walkable: number, out: Ground): boolean {
    out.found = out.leaning = false
    out.collider = null
    const r = radius * 0.86
    const y0 = feet.y + lift + radius
    const reach = lift + radius - r + snap
    from.set(feet.x, y0, feet.z)
    this.physics.local(from, at)
    const ball = this.cast(at, DOWN, this.ball(r), reach)
    ray.origin = at
    ray.dir = DOWN
    const center = this.look(ray, reach + r, true, under)
    const centerY = center ? y0 - center.timeOfImpact : 0
    const flat = center !== null && center.normal.y >= walkable
    if (!ball) {
      if (!flat) return false
      out.found = true
      out.y = centerY
      out.normal.copy(center.normal as Vector3)
      out.collider = center.collider
      return true
    }
    const bottom = y0 - ball.time_of_impact - r
    // On a plain slope, the ball rests this far above the surface at its center.
    const allowance = flat ? r * (1 / center.normal.y - 1) : 0
    // Edges higher than a step aren't ground. They're walls, and the body above the knees will meet them.
    const tall = this.physics.absolute(ball.witness1, trial).y > feet.y + lift + 0.02
    if (flat && (tall || bottom <= centerY + allowance + 0.012)) {
      out.found = true
      out.y = centerY
      out.normal.copy(center.normal as Vector3)
      out.collider = center.collider
      return true
    }

    // The ball rests on something beside the center: a step, an edge, or a steep face. Look at that spot.
    const wx = ball.witness1.x - at.x
    const wz = ball.witness1.z - at.z
    const d = hypot(wx, wz)
    let nx = ball.normal1.x
    let ny = ball.normal1.y
    let nz = ball.normal1.z
    let level = false
    if (d > 1e-3) {
      ray.origin = { x: ball.witness1.x + (wx / d) * 0.03, y: ball.witness1.y + 0.1, z: ball.witness1.z + (wz / d) * 0.03 }
      const face = this.look(ray, 0.22, false, beside)
      if (face) {
        nx = face.normal.x
        ny = face.normal.y
        nz = face.normal.z
        // The same surface as under the center, so there's no step here after all.
        const rise = this.physics.absolute(ray.origin, trial).y - face.timeOfImpact - centerY
        level =
          flat &&
          Math.abs(rise + (center.normal.x * (ray.origin.x - at.x) + center.normal.z * (ray.origin.z - at.z)) / center.normal.y) < 0.02
      }
    }
    if (ny >= walkable) {
      out.found = true
      out.y = level ? centerY : flat ? Math.max(centerY, bottom - allowance) : bottom
      if (flat) out.normal.copy(center.normal as Vector3)
      else out.normal.set(nx, ny, nz)
      out.collider = flat ? center.collider : ball.collider
      return true
    }
    out.leaning = true
    out.steep.set(nx, 0, nz)
    if (out.steep.lengthSq() < 1e-6) out.steep.set(-wx, 0, -wz)
    out.steep.normalize()
    out.collider = ball.collider
    if (!flat) return false
    out.found = true
    out.y = centerY
    out.normal.copy(center.normal as Vector3)
    out.collider = center.collider
    return true
  }

  /** Height of the first surface below a point, or null. */
  surfaceBelow(x: number, y: number, z: number, reach: number): number | null {
    from.set(x, y, z)
    this.physics.local(from, at)
    ray.origin = at
    ray.dir = DOWN
    const h = this.physics.world.castRay(ray, reach, true, undefined, queryGroups(this.mask))
    return h ? y - h.timeOfImpact : null
  }

  /** Lower a small ball onto whatever is below. For finding ledge tops and landing spots. */
  dropBall(center: Vector3, radius: number, reach: number, out: Touch): boolean {
    this.physics.local(center, at)
    const h = this.cast(at, DOWN, this.ball(radius), reach)
    if (!h) return false
    out.distance = h.time_of_impact
    out.already = h.time_of_impact <= 1e-6
    out.normal.copy(h.normal1 as Vector3)
    out.collider = h.collider
    this.physics.absolute(h.witness1, out.point)
    return true
  }

  /** What a surface is made of, for footsteps and dust. */
  surfaceOf(c: RAPIER.Collider | null) {
    return (c && this.physics.tagOf(c)?.surface) || 'stone'
  }
  entityOf(c: RAPIER.Collider | null) {
    return (c && this.physics.tagOf(c)?.entity) ?? null
  }

  /** Visit every solid within `margin` of the body. Overlap queries skip heightfields, so test each neighbor. */
  private contacts(
    feet: Vector3,
    hull: Hull,
    margin: number,
    visit: (distance: number, normal: Vector3, collider: RAPIER.Collider) => boolean,
  ) {
    this.center(feet, hull)
    const shape = this.capsule(hull)
    const r = hull.radius + margin
    const { near } = this
    middle.copy(at)
    size.set(r, (hull.height - hull.lift) / 2 + margin, r)
    near.length = 0
    this.physics.world.collidersWithAabbIntersectingAabb(middle, size, this.collect)
    for (const c of near) {
      const k = c.contactShape(shape, middle, IDENTITY, margin)
      if (k && !visit(k.distance, trial.copy(k.normal1 as Vector3), c)) return
    }
  }
  private readonly near: RAPIER.Collider[] = []
  private readonly collect = (c: RAPIER.Collider) => {
    const tag = this.physics.tagOf(c)
    if (tag && (tag.layer & this.mask) !== 0) this.near.push(c)
    return true
  }

  // Characters ask these thousands of times a second. The answer is only good until the next question.

  /** Push a shape along until it touches something solid. */
  private cast(from: Vector3, direction: RAPIER.Vector, shape: RAPIER.Shape, reach: number, except?: RAPIER.Collider) {
    const { world } = this.physics
    return world.broadPhase.castShape(
      world.narrowPhase,
      world.bodies,
      world.colliders,
      from,
      IDENTITY,
      direction,
      shape,
      0,
      reach,
      true,
      undefined,
      queryGroups(this.mask),
      except?.handle,
      undefined,
      undefined,
      landing,
    )
  }
  /** Look along a ray for something solid. `inside` counts being in it already. */
  private look(along: RAPIER.Ray, reach: number, inside: boolean, answer: RAPIER.RayColliderIntersection) {
    const { world } = this.physics
    return world.broadPhase.castRayAndGetNormal(
      world.narrowPhase,
      world.bodies,
      world.colliders,
      along,
      reach,
      inside,
      undefined,
      queryGroups(this.mask),
      undefined,
      undefined,
      undefined,
      answer,
    )
  }

  private center(feet: Vector3, hull: Hull) {
    this.physics.local(feet, at)
    at.y += (hull.lift + hull.height) / 2
  }

  private capsule(h: Hull): RAPIER.Capsule {
    // Heights change smoothly while crouching. Rounding them keeps this cache small.
    const half = Math.max(1, Math.round(((h.height - h.lift) / 2 - h.radius) * 100))
    const key = half * 10_000 + Math.round(h.radius * 1000)
    let c = this.capsules.get(key)
    if (!c) this.capsules.set(key, (c = lasting(new RAPIER.Capsule(half / 100, h.radius))))
    return c
  }
  private ball(r: number): RAPIER.Ball {
    const key = Math.round(r * 1000)
    let b = this.balls.get(key)
    if (!b) this.balls.set(key, (b = lasting(new RAPIER.Ball(r))))
    return b
  }
}

/** Remove from `v` whatever would push into the first `count` planes. */
function clip(v: Vector3, count: number) {
  for (let i = 0; i < count; i++) {
    const n = planes[i]
    const into = v.dot(n)
    if (into >= 0 && count > 1 && i < count - 1) continue
    trial.copy(v)
    if (into < 0) trial.addScaledVector(n, -into)
    let clear = true
    for (let j = 0; j < count && clear; j++) if (j !== i && trial.dot(planes[j]) < -1e-5) clear = false
    if (clear) {
      v.copy(trial)
      return
    }
  }
  if (count === 2) {
    // Wedged between two surfaces: the only way out is along the corner.
    crease.crossVectors(planes[0], planes[1])
    if (crease.lengthSq() > 1e-6) {
      crease.normalize()
      v.copy(crease.multiplyScalar(crease.dot(v)))
      return
    }
  }
  v.set(0, 0, 0)
}

/** The direction of travel along a surface for a level heading. Keeps the heading exactly and bends only up or down. */
export function along(heading: Vector3, normal: Vector3, out: Vector3): Vector3 {
  out.set(heading.x, -(normal.x * heading.x + normal.z * heading.z) / Math.max(0.05, normal.y), heading.z)
  return out.lengthSq() > 1e-12 ? out.normalize() : out
}

/** Turn a velocity to follow a surface without losing any speed. */
export function follow(v: Vector3, normal: Vector3): Vector3 {
  const speed = v.length()
  const level = hypot(v.x, v.z)
  if (speed < 1e-5 || level < 1e-5) return v.addScaledVector(normal, -v.dot(normal))
  crease.set(v.x / level, 0, v.z / level)
  return along(crease, normal, v).multiplyScalar(speed)
}

export { UP }
