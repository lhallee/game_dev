import type { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import * as THREE from 'three/webgpu'
import type { Environment } from '../environment.ts'
import {
  cos,
  Fn,
  float,
  If,
  interleavedGradientNoise,
  ivec2,
  max,
  min,
  type N,
  screenCoordinate,
  sin,
  texture,
  uniform,
  vec2,
  vec4,
} from '../tsl.ts'
import { cloudShadow } from './clouds.ts'

const CASCADES = 4

/**
 * Lets any shader ask whether the sun reaches a point in the air. Surfaces get
 * shadows from their lights; fog, smoke, and light shafts need to ask.
 */
export class SunShadow {
  /** Shadows exist up to this distance from the camera, in meters. */
  readonly reach = uniform(0)
  private readonly env: Environment
  private readonly maps: N[] = []
  private readonly matrices: N[] = []
  private readonly ends: N[] = []
  /** For each cascade: pixels across, meters covered by its depth, meters per pixel. */
  private readonly sizes: N[] = []
  private readonly empty = new THREE.DepthTexture(1, 1)

  constructor(env: Environment) {
    this.env = env
    this.empty.compareFunction = THREE.GreaterEqualCompare
    for (let i = 0; i < CASCADES; i++) {
      this.maps.push(texture(this.empty))
      this.matrices.push(uniform(new THREE.Matrix4()))
      this.ends.push(uniform(-1))
      this.sizes.push(uniform(new THREE.Vector3(1, 0, 1)))
    }
  }

  /** @internal Point at the current cascades. Call after they change and before each frame. */
  _update(csm: CSMShadowNode | null) {
    const c = csm as any
    this.reach.value = c ? c.maxFar : 0
    for (let i = 0; i < CASCADES; i++) {
      const shadow = c?.lights[i]?.shadow
      const map = shadow?.map?.depthTexture
      this.maps[i].value = map ?? this.empty
      this.ends[i].value = map ? c.breaks[i] * c.maxFar : -1
      if (!shadow) continue
      this.matrices[i].value = shadow.matrix
      const cam = shadow.camera
      this.sizes[i].value.set(shadow.mapSize.x, cam.far - cam.near, (cam.right - cam.left) / shadow.mapSize.x)
    }
  }

  /**
   * How many meters of solid matter sunlight crosses before it reaches `pos`,
   * averaged over a circle `spread` meters wide. This is what makes jade, wax,
   * and snow glow where they are thin. 0 means open sky. Only works near the
   * camera; farther away it returns a large number.
   */
  thickness(pos: N, depth: N, spread: N | number, taps = 8): N {
    return Fn(() => {
      const sum = float(1e3 * taps).toVar()
      const look = (i: number) => {
        const c = this.matrices[i].mul(vec4(pos, 1))
        const p = c.xyz.div(c.w)
        const at = vec2(p.x, p.y.oneMinus()).mul(this.sizes[i].x)
        const r = float(spread).div(this.sizes[i].z).max(1.5)
        const turn = interleavedGradientNoise(screenCoordinate.xy).mul(Math.PI * 2)
        sum.assign(0)
        for (let k = 0; k < taps; k++) {
          const a = turn.add(k * 2.399963)
          const o = vec2(cos(a), sin(a)).mul(r.mul(Math.sqrt((k + 0.5) / taps)))
          const q = ivec2(max(min(at.add(o), this.sizes[i].x.sub(1)), 0))
          // Depth is reversed: whatever is nearer the sun has the larger value.
          sum.addAssign(this.maps[i].load(q).sub(p.z).mul(this.sizes[i].y).max(0))
        }
      }
      If(depth.lessThan(this.ends[0]), () => look(0)).ElseIf(depth.lessThan(this.ends[1]), () => look(1))
      return sum.div(taps)
    })()
  }

  /**
   * Sunlight reaching `pos`, 0..1. `depth` is the distance from the camera
   * along its view axis. Includes clouds unless told otherwise.
   */
  at(pos: N, depth: N, clouds = true): N {
    return Fn(() => {
      const lit = float(1).toVar()
      const look = (i: number) => {
        const c = this.matrices[i].mul(vec4(pos, 1))
        const p = c.xyz.div(c.w)
        const uv = p.xy.mul(vec4(1, -1, 0, 0).xy).add(vec4(0, 1, 0, 0).xy)
        const inside = uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1))
        // Compare without derivatives, so it also works inside loops.
        lit.assign(inside.select(this.maps[i].sample(uv).compare(p.z.add(0.0006)), float(1)))
      }
      If(depth.lessThan(this.ends[0]), () => look(0))
        .ElseIf(depth.lessThan(this.ends[1]), () => look(1))
        .ElseIf(depth.lessThan(this.ends[2]), () => look(2))
        .ElseIf(depth.lessThan(this.ends[3]), () => look(3))
      return clouds ? lit.mul(cloudShadow(this.env, pos)) : lit
    })()
  }
}
