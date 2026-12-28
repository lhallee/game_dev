import { noiseAt } from '@gf/render'
import {
  abs,
  float,
  instanceIndex,
  max,
  mix,
  type N,
  positionGeometry,
  pow,
  smoothstep,
  storage,
  varying,
  vec2,
  vec4,
} from '@gf/render/tsl'
import type { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { flat, fxMaterial, type Shade } from './nodes.ts'

const RIB_VEC4S = 3
const RIB = RIB_VEC4S * 4

/**
 * How a ribbon is painted across its width.
 *
 * `bolt`: a hard white core in a wide glow. `blade`: sharp along one edge and
 * torn into streaks toward the other. `silk`: smooth, with brighter edges.
 * `smoke`: ragged and soft. `line`: solid.
 */
export type StripStyle = 'bolt' | 'blade' | 'silk' | 'smoke' | 'line'
const STYLES: Record<StripStyle, number> = { bolt: 0, blade: 1, silk: 2, smoke: 3, line: 4 }

export interface StripLook {
  row: number
  style: StripStyle
  /** 0..1, constant along the ribbon, to vary its pattern. */
  seed: number
  /** How much it hides what's behind it. */
  cover?: number
}

/**
 * Every ribbon in the game: lightning, sword trails, silk. Each frame they are
 * written as pairs of points across the ribbon, and all drawn in one call.
 */
export class Strips {
  readonly mesh: THREE.Mesh
  readonly capacity: number
  count = 0
  private readonly data: Float32Array
  private readonly attr: THREE.StorageInstancedBufferAttribute
  private ox = 0
  private oy = 0
  private oz = 0

  constructor(shade: Shade, capacity = 6000) {
    this.capacity = capacity
    this.data = new Float32Array(capacity * RIB)
    this.attr = new THREE.StorageInstancedBufferAttribute(this.data, 4)
    this.attr.setUsage(THREE.DynamicDrawUsage)
    const buf = storage(this.attr as any, 'vec4', capacity * RIB_VEC4S).toReadOnly()
    const rib = (i: number, k: number): N => buf.element(instanceIndex.add(i).mul(RIB_VEC4S).add(k))
    const [a0, a1, a2, b0, b1, b2] = [rib(0, 0), rib(0, 1), rib(0, 2), rib(1, 0), rib(1, 1), rib(1, 2)].map((n) => n.toVar())
    const along = positionGeometry.x.add(0.5)
    const across = positionGeometry.y.add(0.5)
    const edge0 = mix(a0, b0, along)
    const edge1 = mix(a1, b1, along)
    // A negative style marks the last rib of a ribbon, so nothing joins it to the next one.
    const position = a2.w.lessThan(0).select(a0.xyz, mix(edge0.xyz, edge1.xyz, across))
    const st = varying(vec2(edge0.w, across))
    const erode = varying(edge1.w)
    const light = varying(mix(a2.yz, b2.yz, along))
    const id = flat(vec4(a2.x, a2.w.floor(), a2.w.fract(), 0))
    const style = id.y
    const seed = id.z.mul(2)
    const cover = light.y
    const v = abs(st.y.mul(2).sub(1))
    const n1 = noiseAt(vec2(st.x.mul(0.22).add(seed.mul(3.7)), st.y.mul(0.6).add(seed)))
    const n2 = noiseAt(vec2(st.x.mul(0.6).add(seed.mul(1.3)), st.y.mul(1.5)))
    const streak = n1.x.mul(0.55).add(n2.y.mul(0.45))

    const bolt = smoothstep(0.27, 0.13, v).add(pow(v.oneMinus().max(0), 2.2).mul(0.5))
    const blade = pow(st.y.max(0), 1.6)
      .mul(smoothstep(1, 0.95, st.y))
      .mul(streak.mul(1.3).add(0.32))
    const silk = smoothstep(1, 0.8, v)
      .mul(smoothstep(0.4, 0.95, v).mul(0.6).add(0.4))
      .mul(streak.mul(0.5).add(0.7))
    const smoke = smoothstep(1, 0.2, v).mul(streak.mul(1.5))
    const line = smoothstep(1, 0.7, v)
    const value = style
      .lessThan(0.5)
      .select(bolt, style.lessThan(1.5).select(blade, style.lessThan(2.5).select(silk, style.lessThan(3.5).select(smoke, line))))
      .clamp(0, 1)
      .toVar()
    const soft = style.lessThan(0.5).or(style.greaterThan(2.5)).select(0.5, 0.09)
    const cut = erode.mul(0.95).add(0.04)
    const mask = style.lessThan(0.5).select(value.mul(erode.oneMinus()), smoothstep(cut, cut.add(soft), value))
    const depth = value.sub(cut).div(max(cut.oneMinus(), 0.1)).clamp(0, 1)
    const heat = style.lessThan(0.5).select(value.oneMinus().mul(0.8), depth.mul(1.25).oneMinus().clamp(0, 1))
    const m = mask.mul(shade.soft(float(0.12)))
    const material = fxMaterial(shade, {
      name: 'strips',
      position,
      color: shade.glow(id.x, heat).mul(m).mul(light.x),
      alpha: m.mul(cover),
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    this.mesh.name = 'vfx:strips'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 42
    this.mesh.matrixAutoUpdate = false
    ;(this.mesh as any).count = 0
  }

  begin(origin: Vector3) {
    this.count = 0
    this.ox = origin.x
    this.oy = origin.y
    this.oz = origin.z
  }

  /**
   * Add the next pair of points, in absolute world coordinates. `u` is distance
   * along the ribbon in meters, `erode` eats it away from 0 to 1, and `last`
   * ends the ribbon.
   */
  rib(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    u: number,
    erode: number,
    glow: number,
    look: StripLook,
    last: boolean,
  ) {
    if (this.count >= this.capacity) {
      // Full: close off the ribbon being written so it doesn't join up with anything.
      this.data[this.count * RIB - 1] = -1
      return
    }
    const d = this.data
    const i = this.count++ * RIB
    d[i] = ax - this.ox
    d[i + 1] = ay - this.oy
    d[i + 2] = az - this.oz
    d[i + 3] = u
    d[i + 4] = bx - this.ox
    d[i + 5] = by - this.oy
    d[i + 6] = bz - this.oz
    d[i + 7] = erode
    d[i + 8] = look.row
    d[i + 9] = glow
    d[i + 10] = look.cover ?? 0.3
    d[i + 11] = last ? -1 : STYLES[look.style] + look.seed * 0.49
  }

  end(keep = false) {
    // The last rib never starts a segment.
    ;(this.mesh as any).count = Math.max(0, this.count - 1)
    this.mesh.visible = keep || this.count > 1
    if (this.count === 0) return
    this.attr.clearUpdateRanges()
    this.attr.addUpdateRange(0, this.count * RIB)
    this.attr.needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
  }
}
