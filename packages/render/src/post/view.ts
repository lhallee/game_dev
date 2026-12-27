import * as THREE from 'three/webgpu'
import { abs, dot, getViewPosition, max, type N, normalize, uniform, vec2, vec3, vec4 } from '../tsl.ts'

/** Pack a unit vector into two numbers, -1..1. Spreads precision evenly, unlike dropping one axis. */
export const packNormal = (n: N): N => {
  const p = n.xy.div(max(abs(n.x).add(abs(n.y)).add(abs(n.z)), 1e-6))
  const wrap = p.yx
    .abs()
    .oneMinus()
    .mul(p.greaterThanEqual(0).select(vec2(1), vec2(-1)))
  return n.z.greaterThanEqual(0).select(p, wrap)
}

export const unpackNormal = (e: N): N => {
  const z = abs(e.x).add(abs(e.y)).oneMinus()
  const t = max(z.negate(), 0)
  return normalize(vec3(e.sub(e.greaterThanEqual(0).select(vec2(t), vec2(t.negate()))), z))
}

/**
 * The scene camera for fullscreen passes, which otherwise see their own flat
 * camera. Matrices are live references, so temporal jitter is included.
 */
export class ViewUniforms {
  readonly near = uniform(0.1)
  readonly far = uniform(1000)
  readonly projection: N
  readonly inverseProjection: N
  /** Camera to world and back, relative to the render origin. */
  readonly world: N
  readonly inverseWorld: N
  readonly position = uniform(new THREE.Vector3())
  /** World to clip space for this frame and the last, without jitter. */
  readonly clip = uniform(new THREE.Matrix4())
  readonly lastClip = uniform(new THREE.Matrix4())
  private readonly camera: THREE.PerspectiveCamera
  private started = false

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera
    this.projection = uniform(camera.projectionMatrix)
    this.inverseProjection = uniform(camera.projectionMatrixInverse)
    this.world = uniform(camera.matrixWorld)
    this.inverseWorld = uniform(camera.matrixWorldInverse)
  }

  /** Call before drawing. `shift` is how far the render origin moved since the last frame. */
  begin(shift?: THREE.Vector3) {
    const c = this.camera
    this.near.value = c.near
    this.far.value = c.far
    this.position.value.setFromMatrixPosition(c.matrixWorld)
    const now = this.clip.value as THREE.Matrix4
    const last = this.lastClip.value as THREE.Matrix4
    last.copy(now)
    if (shift && shift.lengthSq() > 0) last.multiply(m.makeTranslation(shift.x, shift.y, shift.z))
    now.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
    if (!this.started) last.copy(now)
    this.started = true
  }

  /** Direction from the camera through a point on the screen, in world space. */
  ray(uv: N): N {
    return normalize(this.world.mul(vec4(this.viewRay(uv), 0)).xyz)
  }
  viewRay(uv: N): N {
    const p = this.inverseProjection.mul(vec4(uv.x.mul(2).sub(1), uv.y.mul(-2).add(1), 0.5, 1))
    return normalize(p.xyz.div(p.w))
  }
  /** Position in front of the camera. Don't call it for background pixels, which are infinitely far. */
  viewAt(uv: N, depth: N): N {
    return getViewPosition(uv, depth, this.inverseProjection)
  }
  worldAt(uv: N, depth: N): N {
    return this.world.mul(vec4(this.viewAt(uv, depth), 1)).xyz
  }
  /** Distance along the view axis in meters, from a reversed depth value. Finite everywhere. */
  linear(depth: N): N {
    // d = near (far - z) / (z (far - near)), solved for z.
    return this.near.mul(this.far).div(depth.mul(this.far.sub(this.near)).add(this.near))
  }
  /** Distance along the ray in meters. */
  distance(uv: N, depth: N): N {
    return this.linear(depth).div(max(this.viewRay(uv).z.negate(), 1e-3))
  }
}

const m = new THREE.Matrix4()

/** Weight for blending samples taken at different distances: 1 when they belong to the same surface. */
export const sameDepth = (a: N, b: N, tolerance = 0.06): N =>
  max(abs(a.sub(b)).div(max(a, b).mul(tolerance).add(0.02)).oneMinus(), 0).add(1e-4)

export const lum = (c: N): N => dot(c, vec3(0.2126, 0.7152, 0.0722))
