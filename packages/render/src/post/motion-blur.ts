import * as THREE from 'three/webgpu'
import {
  abs,
  clamp,
  Fn,
  float,
  If,
  interleavedGradientNoise,
  Loop,
  length,
  max,
  min,
  type N,
  rtt,
  screenCoordinate,
  screenSize,
  screenUV,
  uniform,
  vec2,
  vec4,
} from '../tsl.ts'
import type { ViewUniforms } from './view.ts'

/** Side of a tile, as a share of screen height. Nothing blurs farther than this. */
const REACH = 1 / 18
const TAPS = 13

/**
 * Blurs what moves, and only what moves. The velocity buffer holds all motion
 * on screen, so the part caused by the camera is worked out from depth and
 * taken away. Turning the view stays sharp while a sword still leaves an arc.
 *
 * Each pixel looks along the fastest motion nearby, so blur spills past the
 * edges of a moving object the way it does on film.
 */
export class MotionBlur {
  /** Share of the frame the shutter stays open. 0.5 is film, 1 is a smear. */
  readonly shutter = uniform(0.65)
  /** How much camera motion is allowed through, 0..1. */
  readonly camera = uniform(0)
  private readonly view: ViewUniforms
  private passes: any[] = []

  constructor(view: ViewUniforms) {
    this.view = view
  }

  /** Motion of the object itself in screen heights per frame, without the camera's. Aspect-correct. */
  motion(uv: N, depthTex: N, velocityTex: N): N {
    const { view } = this
    return Fn(() => {
      const depth = depthTex.sample(uv).r
      const all = velocityTex.sample(uv).xy
      const world = vec4(view.worldAt(uv, max(depth, 1e-7)), 1)
      const now = view.clip.mul(world)
      const was = view.lastClip.mul(world)
      const still = now.xy.div(now.w).sub(was.xy.div(was.w))
      const own = all.sub(still.mul(this.camera.oneMinus()))
      // Clip space is 2 units tall with y up; uv is 1 tall with y down.
      return own.mul(vec2(screenSize.x.div(screenSize.y), -1)).mul(0.5)
    })()
  }

  build(colorTex: N, depthTex: N, velocityTex: N): N {
    this.dispose()
    const reach = float(REACH)
    // The fastest motion in each tile.
    const tileScale = 1 / 30
    const fastest = Fn(() => {
      const best = vec2(0).toVar()
      const most = float(0).toVar()
      const px = vec2(1 / tileScale).div(screenSize.mul(1 / tileScale))
      for (let y = 0; y < 5; y++)
        for (let x = 0; x < 5; x++) {
          const v = this.motion(screenUV.add(px.mul(vec2((x - 2) / 5, (y - 2) / 5))), depthTex, velocityTex).toVar()
          const l = length(v)
          If(l.greaterThan(most), () => {
            most.assign(l)
            best.assign(v)
          })
        }
      return vec4(best, most, 1)
    })()
    const tiles = rtt(fastest, null, null, { resolutionScale: tileScale, depthBuffer: false, type: THREE.HalfFloatType }) as any
    tiles.name = 'Motion tiles'
    tiles.value.minFilter = tiles.value.magFilter = THREE.NearestFilter
    this.passes = [tiles]

    return Fn(() => {
      const uv = screenUV
      const mid = colorTex.sample(uv)
      const c = vec4(mid).toVar()
      const aspect = screenSize.x.div(screenSize.y)
      // Look at neighboring tiles too, or blur would stop dead at tile edges.
      const jitter = interleavedGradientNoise(screenCoordinate.xy).toVar()
      const v = vec2(0).toVar()
      const most = float(0).toVar()
      const step = vec2(1 / tileScale).div(screenSize)
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          const t = tiles.sample(uv.add(step.mul(vec2(x, y)))).toVar()
          If(t.z.greaterThan(most), () => {
            most.assign(t.z)
            v.assign(t.xy)
          })
        }
      const speed = most.mul(this.shutter)
      If(speed.mul(screenSize.y).greaterThan(0.75), () => {
        const along = v
          .mul(this.shutter)
          .mul(min(float(1), reach.div(max(speed, 1e-5))))
          .toVar()
        const span = length(along).toVar()
        const step2 = along.div(vec2(aspect, 1)).toVar()
        const zc = this.view.linear(depthTex.sample(uv).r).toVar()
        const mine = clamp(length(this.motion(uv, depthTex, velocityTex)).mul(this.shutter), 0, reach).toVar()
        const px = float(1).div(screenSize.y)
        const total = px.div(max(mine, px)).toVar()
        const sum = mid.rgb.mul(total).toVar()
        Loop({ start: 0, end: TAPS, type: 'int', condition: '<' }, ({ i }: any) => {
          const k = float(i).add(jitter).div(TAPS).sub(0.5).toVar()
          const at = uv.add(step2.mul(k)).toVar()
          const far = abs(k).mul(span)
          const zs = this.view.linear(depthTex.sample(at).r).toVar()
          const theirs = clamp(length(this.motion(at, depthTex, velocityTex)).mul(this.shutter), 0, reach).toVar()
          // Soft test for which of the two is in front.
          const gap = zc.sub(zs).div(min(zc, zs).mul(0.04).add(0.02))
          const front = clamp(gap.add(1), 0, 1)
          const behind = clamp(gap.negate().add(1), 0, 1)
          // How much of a smear `r` long covers a point `far` from its middle: fading, and even.
          const cone = (r: N) => clamp(float(1).sub(far.div(max(r, 1e-5))), 0, 1)
          const disc = (r: N) =>
            clamp(
              float(1.05)
                .sub(far.div(max(r.mul(0.5), 1e-5)))
                .mul(10),
              0,
              1,
            )
          // A moving thing in front covers this pixel; a moving pixel shows what's behind it; two moving things mix.
          const w = front
            .mul(cone(theirs))
            .add(behind.mul(cone(mine)))
            .add(disc(theirs).mul(disc(mine)).mul(2))
          sum.addAssign(colorTex.sample(at).rgb.mul(w))
          total.addAssign(w)
        })
        c.rgb.assign(sum.div(total))
      })
      return c
    })()
  }

  dispose() {
    for (const p of this.passes) p.dispose()
    this.passes = []
  }
}
