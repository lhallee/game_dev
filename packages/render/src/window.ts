import { type NodeMaterial, Vector3 } from 'three/webgpu'
import { ditherNoise } from './scatter-place.ts'
import { bool, cameraPosition, dot, float, length, max, mix, type N, positionWorld, uniform } from './tsl.ts'

const middle: N = /* @__PURE__ */ uniform(/* @__PURE__ */ new Vector3())
const radius: N = /* @__PURE__ */ uniform(0)
const lens: N = /* @__PURE__ */ uniform(0)

/**
 * A window through things too big to walk the camera around. Whatever a
 * material that takes part draws between the camera and `at` is left out, with
 * a soft edge, and so is what comes within `near` meters of the lens.
 *
 * Set it every frame, with `at` measured from `game.origin`. There is one
 * window at a time, `size` meters from its middle to its edge.
 */
export function openWindow(at: Vector3, size: number, near = 1.3): void {
  middle.value.copy(at)
  radius.value = size
  lens.value = near
}
export function closeWindow(): void {
  radius.value = 0
  lens.value = 0
}

/** Let a material take part. Do it once, before it's first drawn. Its shadow stays whole. */
export function seeThrough(m: NodeMaterial): void {
  const p = positionWorld.sub(cameraPosition)
  const to = middle.sub(cameraPosition)
  const far = max(length(to), 0.01)
  const toward = to.div(far)
  const along = dot(p, toward)
  const off = length(p.sub(toward.mul(along)))
  const noise = ditherNoise()
  // It narrows toward the camera, so it covers the same part of the picture however far the stone is from the lens.
  const edge = radius.mul(max(along, 0)).div(far)
  const beside = off.greaterThan(edge.mul(mix(0.72, 1.12, noise)))
  const behind = along.greaterThan(far.sub(radius.mul(mix(0.25, 0.5, noise))))
  const clear = length(p).greaterThan(lens.mul(mix(0.6, 1, noise)))
  const keep = beside.or(behind).and(clear)
  const own = m.maskNode as N | null
  m.maskShadowNode ??= own ?? bool(float(1).greaterThan(0))
  m.maskNode = own ? own.and(keep) : keep
}
