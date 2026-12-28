import RAPIER from '@dimforge/rapier3d-compat'

/**
 * For every question, Rapier's JavaScript side makes a handful of small
 * objects, and calls back for each collider nearby even when nobody asked for a
 * filter. In a village full of people feeling for the ground, that was half of
 * a frame's garbage. Nothing here changes an answer.
 */

interface Raw {
  free(): void
}

let pooling = false

/** Reuse the vectors that are handed to WebAssembly. Needs to happen once, after Rapier has loaded. */
export function poolVectors() {
  if (pooling) return
  pooling = true
  const { VectorOps, RotationOps } = RAPIER
  type RawVector = ReturnType<typeof VectorOps.intoRaw>
  type RawRotation = ReturnType<typeof RotationOps.intoRaw>

  const vectors: RawVector[] = []
  const makeVector = VectorOps.intoRaw
  function keepVector(this: RawVector) {
    vectors.push(this)
  }
  VectorOps.intoRaw = (v) => {
    const old = vectors.pop()
    if (old) {
      old.x = v.x
      old.y = v.y
      old.z = v.z
      return old
    }
    const raw = makeVector(v)
    raw.free = keepVector
    return raw
  }

  // Rotations can't be changed once they're made, but nearly all of them are no rotation at all.
  const upright: RawRotation[] = []
  const makeRotation = RotationOps.intoRaw
  function keepRotation(this: RawRotation) {
    upright.push(this)
  }
  RotationOps.intoRaw = (q) => {
    if (q.x !== 0 || q.y !== 0 || q.z !== 0 || q.w !== 1) return makeRotation(q)
    const old = upright.pop()
    if (old) return old
    const raw = makeRotation(q)
    raw.free = keepRotation
    return raw
  }
}

/** Leave out what a world without soft bodies and a query without a filter don't need. */
export function trim(world: RAPIER.World) {
  const { colliders, softBodies } = world
  const wrap = colliders.castClosure.bind(colliders)
  colliders.castClosure = ((f) => (f ? wrap(f) : undefined)) as typeof colliders.castClosure
  // After every step, Rapier asks about each collider whether it was torn off a soft body.
  // In a village, that takes longer than the step.
  const lookForTears = world.mapNewSoftBodies.bind(world)
  world.mapNewSoftBodies = () => {
    if (softBodies.len() > 0) lookForTears()
  }
}

/** Make a shape for asking about again and again. It stays in WebAssembly's memory instead of being copied there each time. */
export function lasting<S extends RAPIER.Shape>(shape: S): S {
  const raw = shape.intoRaw() as ReturnType<S['intoRaw']> & Raw
  raw.free = () => {}
  shape.intoRaw = () => raw
  return shape
}
