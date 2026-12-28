import { type NodeMaterial, Vector3 } from 'three/webgpu'
import { ditherNoise } from './scatter-place.ts'
import { bool, cameraPosition, dot, float, length, max, mix, type N, positionWorld, uniform } from './tsl.ts'

/** Where the view must stay clear. The camera sets it every frame, as `render.window`. */
export interface ViewWindow {
  /** The middle of who should be seen, in absolute world coordinates. */
  readonly at: Vector3
  /** Meters from there to the edge. 0 closes it. */
  size: number
  /** Nothing below this height opens up, so grass keeps growing around someone's feet. */
  floor: number
  /** What comes this close to the lens is left out too, in meters. */
  near: number
}

const middle: N = /* @__PURE__ */ uniform(/* @__PURE__ */ new Vector3())
const size: N = /* @__PURE__ */ uniform(0)
const floor: N = /* @__PURE__ */ uniform(0)
const near: N = /* @__PURE__ */ uniform(0)

/** @internal */
export function placeWindow(w: ViewWindow, origin: Vector3): void {
  middle.value.copy(w.at).sub(origin)
  size.value = w.size
  floor.value = w.floor
  near.value = w.near
}

/** False for points that stand between the camera and whoever it's watching, with a soft edge. */
export function windowMask(): N {
  const p = positionWorld.sub(cameraPosition)
  const to = middle.sub(cameraPosition)
  const far = max(length(to), 0.01)
  const toward = to.div(far)
  const along = dot(p, toward)
  const off = length(p.sub(toward.mul(along)))
  const noise = ditherNoise()
  // It narrows toward the camera, so it covers the same part of the picture however near the lens something is.
  const edge = size.mul(max(along, 0)).div(far)
  const beside = off.greaterThan(edge.mul(mix(0.72, 1.12, noise)))
  const behind = along.greaterThan(far.sub(size.mul(mix(0.25, 0.5, noise))))
  const below = positionWorld.y.lessThan(floor.add(noise.mul(0.35)))
  const clear = length(p).greaterThan(near.mul(mix(0.6, 1, noise)))
  return beside.or(behind).or(below).and(clear)
}

/**
 * Let a material open up around the player when something drawn with it gets
 * between them and the camera. For what can't be walked around and doesn't
 * stop the camera, like the legs of a giant. Do it once, before the material
 * is first drawn. Its shadow stays whole.
 */
export function seeThrough(m: NodeMaterial): void {
  const own = m.maskNode as N | null
  m.maskShadowNode ??= own ?? bool(float(1).greaterThan(0))
  m.maskNode = own ? own.and(windowMask()) : windowMask()
}
