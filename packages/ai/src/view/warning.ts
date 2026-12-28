import { DEG } from '@gf/core'
import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  exp,
  Fn,
  float,
  fract,
  If,
  length,
  max,
  min,
  type N,
  normalize,
  positionGeometry,
  round,
  sign,
  sin,
  smoothstep,
  vec2,
  vec4,
} from '@gf/render/tsl'
import { type ShapeKind, type ShapeOptions, unpack } from '@gf/vfx'
import { flat, fxMaterial } from '@gf/vfx/nodes'
import { projected } from '@gf/vfx/shapes/decal'
import * as THREE from 'three/webgpu'
import { reachOf } from '../attacks/area.ts'
import type { Answer, Area } from '../types.ts'

/** Something that keeps part of an area safe: a gap in it, or a pillar that casts a shadow away from its middle. */
export interface Shelter {
  /** World position. */
  x: number
  z: number
  radius: number
  /** Safe all the way behind it, instead of only inside its circle. */
  shade: boolean
}

export interface WarningOptions extends ShapeOptions {
  area: Area
  answer: Answer
  /** How much of the time has passed, 0..1. Light fills the shape and reaches its edge exactly when it lands. */
  fill: number
  /** Extra brightness and heat, for the last moment and the landing. */
  hot?: number
  /** Meters to add to the area's size, for smooth growth between steps. */
  grow?: number
  /** How far the ground rises or falls inside the area, in meters. The mark covers that much and no more, so it stays off people. */
  relief?: number
  shelters?: readonly Shelter[]
}

const KINDS = { circle: 0, ring: 1, cone: 2, line: 3, star: 4, except: 5 } as const
const ANSWERS: Record<Answer, number> = { move: 0, dodge: 1, parry: 2, jump: 3, interrupt: 4, cover: 5 }
const SHELTERS = 6
/** Half the height of a mark on level ground, in meters. Low steps are covered, and legs are not. */
const LOW = 0.45
const PI2 = Math.PI * 2

const box = (x: N, y: N, hx: N, hy: N): N => {
  const d = vec2(abs(x).sub(hx), abs(y).sub(hy))
  return length(max(d, 0)).add(min(max(d.x, d.y), 0))
}

/**
 * A marked area, laid over whatever ground is there. It uses the same distance
 * formulas as `areaDistance`, so the edge on screen is the edge that hurts.
 *
 * The color says what to do, and so does the pattern, for anyone who can't
 * tell the colors apart: lines run outward when you should leave, inward when
 * you should go in and stop it, and around in rays when you should take cover.
 */
export const warning: ShapeKind<WarningOptions> = {
  name: 'warning',
  capacity: 64,
  extra: 2 + SHELTERS,
  order: 5,
  defaults: {
    alpha: [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
    enter: 0.14,
    exit: 0.22,
  },
  build(shade, v) {
    const f = unpack(v)
    const a = flat(v(5))
    const b = flat(v(6))
    const position = f.place(positionGeometry)
    const { local, pixel } = projected(shade, f, position)
    const size = flat(f.scale)
    const shelters = Array.from({ length: SHELTERS }, (_, i) => flat(v(7 + i)))
    const painted = Fn(() => {
      const [kind, p1, p2, p3] = [a.x, a.y, a.z, a.w]
      const [fill, hot, answer, extent] = [b.x, b.y, b.z, b.w]
      // Meters: `ahead` of the middle and to its `left`.
      const ahead = local.z.mul(size.z).negate().toVar()
      const left = local.x.mul(size.x).negate().toVar()
      const px = pixel.mul(size.x).max(1e-4).toVar()
      const r = length(vec2(ahead, left)).toVar()
      const turn = atan(left, ahead).toVar()
      // Distance to the edge, and how early the light gets here, 0..1.
      const d = r.sub(p1).toVar()
      const q = r.div(extent).toVar()
      If(kind.greaterThan(0.5), () => {
        If(kind.lessThan(1.5), () => {
          d.assign(max(r.sub(p2), p1.sub(r)))
          q.assign(abs(r.sub(p1.add(p2).mul(0.5))).div(extent))
        })
          .ElseIf(kind.lessThan(2.5), () => {
            const past = abs(turn).sub(p2)
            const side = abs(past)
              .greaterThan(Math.PI / 2)
              .select(sign(past).mul(r), sin(past).mul(r))
            d.assign(max(max(r.sub(p1), side), p3.sub(r)))
          })
          .ElseIf(kind.lessThan(3.5), () => {
            d.assign(box(ahead, left, p1.mul(0.5), p2))
            q.assign(ahead.div(p1).add(0.5))
          })
          .ElseIf(kind.lessThan(4.5), () => {
            const step = float(PI2).div(p3)
            const folded = turn.sub(round(turn.div(step)).mul(step))
            d.assign(box(cos(folded).mul(r).sub(p1.mul(0.5)), sin(folded).mul(r), p1.mul(0.5), p2))
          })
      })
      // Gaps, and shadows behind pillars. The drawing agrees with who gets hurt.
      for (const s of shelters)
        If(s.w.greaterThan(0.5), () => {
          const at = vec2(ahead.sub(s.x), left.sub(s.y))
          const hole = length(at).sub(s.z).toVar()
          If(s.w.greaterThan(1.5), () => {
            const far = length(s.xy).max(1e-3)
            const dir = s.xy.div(far)
            const along = dot(vec2(ahead, left), dir)
            const across = abs(ahead.mul(dir.y).sub(left.mul(dir.x)))
            // The shadow widens with distance, like any shadow of a lamp.
            const wedge = across.sub(s.z.mul(along).div(far))
            hole.assign(min(hole, max(wedge, far.sub(along))))
          })
          d.assign(max(d, hole.negate()))
        })

      const inside = d.negate().toVar()
      const within = smoothstep(0, px, inside).toVar()
      const deep = max(inside, 0).toVar()
      const wide = px.mul(0.9).max(0.045)
      const line = smoothstep(wide.add(px), wide, abs(inside.sub(wide))).toVar()
      // Two edges for an attack to dodge through.
      const second = smoothstep(wide.add(px), wide, abs(inside.sub(wide.mul(2).add(0.2))))
      line.assign(line.max(second.mul(answer.greaterThan(0.5).and(answer.lessThan(1.5)).select(0.8, 0))))

      const rim = exp(deep.mul(-2.1)).mul(within)
      const spill = exp(max(d, 0).mul(-6)).mul(within.oneMinus()).mul(0.4)
      const soft = px.div(extent).max(0.004)
      const swept = smoothstep(soft, soft.negate(), q.sub(fill)).mul(within)
      const front = exp(abs(q.sub(fill)).mul(extent).mul(-7))
        .mul(within)
        .mul(fill.lessThan(0.999).select(1, 0))

      const now = shade.time
      // Lines that run toward the edge, or away from it.
      const drift = answer.greaterThan(3.5).select(-1, 1)
      const contour = fract(deep.mul(0.75).add(now.mul(drift).mul(0.8)))
      const lines = smoothstep(0.7, 0.98, contour).mul(smoothstep(1, 0.985, contour))
      const hatch = smoothstep(0.55, 0.85, abs(fract(ahead.add(left).mul(0.8)).sub(0.5)).mul(2))
      const rays = smoothstep(0.62, 0.95, abs(fract(turn.div(PI2).mul(28).add(now.mul(0.05))).sub(0.5)).mul(2))
      const pattern = answer
        .greaterThan(4.5)
        .select(rays, answer.greaterThan(1.5).and(answer.lessThan(2.5)).select(hatch, lines))
        .mul(exp(deep.mul(-0.22)))

      // Uneven light, so it looks like something burning rather than something printed.
      const grain = noiseAt(vec2(ahead, left).mul(0.16).add(f.seed.mul(7)).add(now.mul(0.03)))
      const alive = grain.x.mul(0.9).add(0.55)
      // Bright enough to catch the eye, and no brighter: its bloom would fog the pose that everyone has to read right then.
      const heat = clamp(float(0.36).sub(hot.mul(0.17)), 0.02, 1)
      const glow = shade
        .glow(f.row, heat)
        .mul(line.mul(alive.mul(0.5).add(0.5)).mul(hot.mul(0.25).add(1)))
        .add(shade.glow(f.row, 0.42).mul(rim.mul(alive).mul(0.34).add(spill).add(front.mul(0.75))))
        .add(shade.glow(f.row, 0.6).mul(swept.mul(alive).mul(0.3).add(within.mul(0.07)).add(pattern.mul(within).mul(0.3))))
        .add(shade.glow(f.row, 0.2).mul(within.mul(hot).mul(0.08)))
      // Paint only what is about as level as the ground is here. Someone leaning into a run is no steeper than a hillside.
      const spot = local.mul(size)
      const face = normalize(cross(dFdx(spot), dFdy(spot)))
      const slope = size.y.sub(LOW).div(max(size.x, size.z).min(8)).mul(2).add(0.45)
      const enough = float(1).div(slope.mul(slope).add(1).sqrt())
      const ground = smoothstep(enough.sub(0.15), enough, abs(face.y))
      // Covers some of what it lies on, so the color holds up on snow at noon.
      const hide = line.mul(0.8).add(within.mul(0.16)).add(swept.mul(0.2)).add(rim.mul(0.25))
      return vec4(glow, hide)
        .mul(smoothstep(1, 0.7, abs(local.y)))
        .mul(ground)
        .mul(f.alpha)
    })().toVar()
    const material = fxMaterial(shade, {
      name: 'warning',
      position,
      color: painted.rgb.mul(f.glow),
      alpha: painted.a,
      air: false,
      depthTest: false,
    })
    // Drawn from the far side of its box, so it still shows with the camera inside.
    material.side = THREE.BackSide
    return { geometry: new THREE.BoxGeometry(2, 2, 2), material }
  },
  write(d, i, o, _k, s) {
    const { area, grow = 0 } = o
    const reach = reachOf(area) + grow
    const { relief = reach * 0.1 } = o
    const yaw = facing(d, i)
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
    // Room around the edge for its glow.
    let [hx, hz] = [reach + 0.8, reach + 0.8]
    let [p1, p2, p3] = [0, 0, 0]
    let extent = reach
    let shift = 0
    switch (area.kind) {
      case 'circle':
      case 'except':
        p1 = area.radius + grow
        break
      case 'ring':
        p1 = area.inner + grow
        p2 = area.outer + grow
        extent = (p2 - p1) / 2
        break
      case 'cone':
        p1 = area.radius + grow
        p2 = area.angle >= 359 ? 10 : (area.angle / 2) * DEG
        p3 = area.inner > 0 ? area.inner + grow : 0
        break
      case 'line':
        p1 = area.length + grow
        p2 = area.width / 2
        // The box hugs the line instead of the circle it could turn in.
        shift = p1 / 2
        hx = p2 + 0.8
        hz = p1 / 2 + 0.8
        extent = p1
        break
      case 'star':
        p1 = area.length + grow
        p2 = area.width / 2
        p3 = area.arms
        extent = p1
    }
    const x = d[i] + s.fx.vfx.game.origin.x
    const z = d[i + 2] + s.fx.vfx.game.origin.z
    d[i] -= sin * shift
    d[i + 2] -= cos * shift
    d[i + 8] = hx
    // Its edges fade over the last third, so leave room for that.
    d[i + 9] = LOW + Math.min(4, relief) * 1.35
    d[i + 10] = hz
    d[i + 20] = KINDS[area.kind]
    d[i + 21] = p1
    d[i + 22] = p2
    d[i + 23] = p3
    d[i + 24] = o.fill
    d[i + 25] = o.hot ?? 0
    d[i + 26] = ANSWERS[o.answer]
    d[i + 27] = Math.max(0.1, extent)
    let n = 0
    const put = (ahead: number, left: number, radius: number, mode: number) => {
      if (n >= SHELTERS) return
      const k = i + 28 + n++ * 4
      d[k] = ahead
      d[k + 1] = left
      d[k + 2] = radius
      d[k + 3] = mode
    }
    if (area.kind === 'except') for (const c of area.safe) put(-c.z, -c.x, c.radius, 1)
    for (const c of o.shelters ?? []) {
      const dx = c.x - x
      const dz = c.z - z
      put(-dx * sin - dz * cos, -dx * cos + dz * sin, c.radius, c.shade ? 2 : 1)
    }
    while (n < SHELTERS) put(0, 0, 0, 0)
  },
}

/** Yaw of a shape from its quaternion, which has already been written. */
const facing = (d: Float32Array, i: number) => 2 * Math.atan2(d[i + 5], d[i + 7])
