import { noiseAt, type RenderService, type StageContext } from '@gf/render'
import {
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraWorldMatrix,
  exp,
  Fn,
  float,
  If,
  length,
  max,
  type N,
  pass,
  positionGeometry,
  positionView,
  screenUV,
  sin,
  smoothstep,
  varying,
  vec2,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { Batch } from './batch.ts'
import { even, flat, type Shade } from './nodes.ts'
import { type ShapeKind, type ShapeOptions, unpack } from './shape.ts'
import type { Track } from './track.ts'

export interface DistortOptions extends ShapeOptions {
  /** `haze` shimmers like hot air, `shock` is a ring of bent light, and `lens` bulges. */
  look?: 'haze' | 'shock' | 'lens'
  /** Meters across. */
  size: Track
  /** How strongly it bends the image. 1 is plain to see. */
  power?: Track
  /** Height over width. */
  tall?: number
}

const MATERIAL = Symbol('scene depth')

/**
 * Bends the image behind hot air, shock fronts, and lenses. Offsets are drawn
 * at half resolution into their own target, then used to look up the scene.
 * Costs nothing in frames without any.
 */
export class Distortion {
  readonly scene = new THREE.Scene()
  batch: Batch | null = null
  private readonly shade: Shade
  private readonly remove: () => void
  private node: any = null
  private idle = false

  constructor(render: RenderService, shade: Shade) {
    this.shade = shade
    this.remove = render.pipeline.addStage('vfx:distortion', 20, (hdr, ctx) => this.build(hdr, ctx))
  }

  private build(hdr: N, ctx: StageContext): N {
    this.batch?.dispose()
    this.batch = new Batch({
      name: 'distort',
      capacity: 64,
      extra: distort.extra,
      order: 0,
      build: (v) => (distort as any).build(this.shade, v, { [MATERIAL]: ctx.depthTex }),
    })
    this.scene.add(this.batch.mesh)
    this.node?.dispose()
    const node = pass(this.scene, ctx.camera, {
      samples: 0,
      depthBuffer: false,
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
    } as any) as any
    node.setResolutionScale(0.5)
    this.node = node
    // Draw nothing while there's nothing to bend. One more pass after the last effect clears the target.
    const draw = node.updateBefore.bind(node)
    node.updateBefore = (frame: any) => {
      const busy = (this.batch?.count ?? 0) > 0
      if (!busy && this.idle) return
      this.idle = !busy
      draw(frame)
    }
    const bend = node.getTextureNode()
    const { colorTex } = ctx
    return Fn(() => {
      const c = vec4(hdr).toVar()
      const o = bend.sample(screenUV).xy.toVar()
      If(length(o).greaterThan(0.0004), () => {
        // Keep the lighting already added here, and slide the picture underneath it. Colors split slightly at the edges.
        const at = (k: number): N => colorTex.sample(screenUV.add(o.mul(k)).clamp(0.001, 0.999))
        const moved = vec4(at(0.97).r, at(1).g, at(1.03).b, 1)
        c.rgb.addAssign(moved.rgb.sub(colorTex.sample(screenUV).rgb))
      })
      return c
    })()
  }

  dispose() {
    this.remove()
    this.batch?.dispose()
  }
}

export const distort: ShapeKind<DistortOptions> = {
  name: 'distort',
  capacity: 64,
  extra: 1,
  order: 0,
  defaults: {
    look: 'haze',
    power: [
      [0, 0],
      [0.2, 1],
      [1, 0],
    ],
  },
  build(_shade, v, extra?: any) {
    const f = unpack(v)
    const e = v(5)
    const depthTex = extra[MATERIAL]
    const right = cameraWorldMatrix.element(0).xyz
    const up = cameraWorldMatrix.element(1).xyz
    const position = f.pos.add(right.mul(positionGeometry.x.mul(f.scale.x))).add(up.mul(positionGeometry.y.mul(f.scale.y)))
    const p = varying(positionGeometry.xy.mul(2))
    const look = flat(e.x)
    const power = flat(e.y)
    const r = length(p)
    const away = p.div(max(r, 0.001))
    // Bends less on screen the farther away it is.
    const view = flat(f.scale.x.div(length(cameraPosition.sub(f.pos)).max(0.5))).min(0.6)
    const q = vec2(p.x.mul(0.35).add(f.seed), p.y.mul(0.35).sub(f.age.mul(0.42)))
    const n = noiseAt(q.mul(flat(f.scale.x).clamp(0.6, 3)))
    const wobble = vec2(even(n.x), even(n.y))
      .sub(0.5)
      .mul(smoothstep(1, 0.35, r))
      .mul(0.022)
    const front = exp(r.sub(0.82).mul(r.sub(0.82)).mul(-150)).mul(sin(r.sub(0.82).mul(18)).mul(0.5).add(1))
    const shock = away.mul(front).mul(-0.045)
    const bulge = p.mul(smoothstep(1, 0, r)).mul(-0.13)
    const offset = look.lessThan(0.5).select(wobble, look.lessThan(1.5).select(shock, bulge)).mul(power).mul(view.mul(1.6).add(0.25))
    const d = depthTex.sample(screenUV).x
    const behind = cameraNear.mul(cameraFar).div(d.mul(cameraFar.sub(cameraNear)).add(cameraNear))
    const seen = behind.add(positionView.z).div(0.4).clamp(0, 1)
    const m = new THREE.NodeMaterial()
    m.name = 'vfx:distort'
    m.transparent = true
    m.depthTest = m.depthWrite = false
    m.lights = m.fog = false
    m.blending = THREE.CustomBlending
    m.blendSrc = m.blendDst = THREE.OneFactor
    m.positionNode = position
    // Screen y runs down.
    m.outputNode = vec4(offset.x.mul(seen), offset.y.mul(seen).negate(), float(0), 1)
    return { geometry: new THREE.PlaneGeometry(1, 1), material: m }
  },
  write(d, i, o, k, s) {
    const size = s.value(o.size, 2) * k
    d[i + 8] = size
    d[i + 9] = size * (o.tall ?? 1)
    d[i + 20] = { haze: 0, shock: 1, lens: 2 }[o.look ?? 'haze']
    d[i + 21] = s.value(o.power, 1)
  },
}
