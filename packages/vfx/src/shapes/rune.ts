import { noiseAt } from '@gf/render'
import {
  abs,
  atan,
  cos,
  dFdx,
  dFdy,
  dot,
  exp,
  Fn,
  float,
  floor,
  fract,
  If,
  int,
  Loop,
  length,
  log2,
  max,
  min,
  type N,
  positionGeometry,
  pow,
  sin,
  smoothstep,
  storage,
  texture,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { GLYPH_RANGE, GLYPH_SIZE, GLYPHS_PER_SET } from '../glyphs.ts'
import { flat, fxMaterial, type Shade } from '../nodes.ts'
import { MAX_RUNE_ELEMENTS, RUNE_VEC4S } from '../runes.ts'
import { type ShapeKind, type ShapeOptions, unpack } from '../shape.ts'
import type { Track } from '../track.ts'

const PI2 = Math.PI * 2

export interface RuneOptions extends ShapeOptions {
  /** Name of the design. See `runeDesigns`. */
  design?: string
  radius: Track
  /** How much has been drawn, 0..1. */
  draw?: Track
  /** Multiplies every ring's turning speed. */
  spin?: number
  /** Tinted light filling the disc, 0..1. */
  fill?: Track
  /** Lie on uneven ground, wrapping over whatever is there, instead of hanging flat. */
  ground?: boolean
}

interface Painted {
  color: N
  alpha: N
}

/**
 * Draw a rune circle from its parts, at `p` where the outer radius is 1. Each
 * part is a distance worked out on the spot, so lines stay sharp at any size.
 */
export function paintRune(
  shade: Shade,
  p: N,
  foot: { x: N; y: N; any: N },
  f: { row: N; glow: N; alpha: N; erode: N; seed: N; age: N; cover: N },
  g: { start: N; count: N; draw: N; spin: N; fill: N },
): Painted {
  const { buffer, glyphs } = shade.runes
  // Loops and branches only take effect inside an Fn.
  const out = Fn(() => {
    const r = length(p).toVar()
    const dir = p.div(max(r, 1e-4))
    // Pixel size across a ring depends on which way it's seen edge-on.
    const across = vec2(dot(foot.x, dir), dot(foot.y, dir)).length().mul(0.7).max(1e-5).toVar()
    const any = foot.any.max(1e-5).toVar()
    const best = float(0).toVar()
    const halo = float(0).toVar()
    const from = int(g.start)
    Loop({ start: from, end: from.add(int(g.count)), type: 'int', condition: '<' }, ({ i }: { i: N }) => {
      const e = (k: number): N => buffer.element(i.mul(RUNE_VEC4S).add(k))
      const a = e(0).toVar()
      const b = e(1).toVar()
      const c = e(2).toVar()
      const kind = a.x
      const R = a.y
      const size = a.z
      const width = a.w
      const n = b.x
      const turn = b.w.add(b.z.mul(g.spin).mul(f.age))
      const angle = fract(atan(p.y, p.x).sub(turn).div(PI2)).toVar()
      const cell = floor(angle.mul(n)).toVar()
      const la = fract(angle.mul(n)).sub(0.5).mul(PI2).div(n).toVar()
      // Position in one repeated wedge: x points outward, y runs along the ring.
      const q = vec2(cos(la), sin(la)).mul(r).toVar()
      const d = float(9).toVar()
      const px = any.toVar()
      const w = width.toVar()
      If(kind.lessThan(0.5), () => {
        d.assign(abs(r.sub(R)))
        px.assign(across)
      })
        .ElseIf(kind.lessThan(1.5), () => {
          d.assign(max(abs(r.sub(R)), abs(la).sub(b.y.mul(Math.PI).div(n)).mul(r)))
        })
        .ElseIf(kind.lessThan(2.5), () => {
          const half = abs(size).mul(0.5)
          const o = vec2(abs(q.x.sub(R.add(size.mul(0.5)))).sub(half), abs(q.y))
          d.assign(length(vec2(max(o.x, 0), o.y)))
        })
        .ElseIf(kind.lessThan(3.5), () => {
          // Chords of the circle. Only a few near this wedge can be the closest.
          const step = float(PI2).div(n)
          const skip = b.y.mul(Math.PI).div(n)
          const reach = R.mul(cos(skip))
          const half = R.mul(sin(skip))
          const s = abs(la)
          const chord = (j: number): N => {
            const t = s.sub(step.mul(j))
            return length(vec2(cos(t).mul(r).sub(reach), max(abs(sin(t).mul(r)).sub(half), 0)))
          }
          d.assign(min(min(chord(0), chord(1)), min(chord(-1), chord(2))))
        })
        .ElseIf(kind.lessThan(4.5), () => {
          const single = R.lessThan(0.001)
          const local = single
            .select(p, vec2(q.y.negate(), q.x.sub(R)))
            .div(size)
            .toVar()
          const inside = max(abs(local.x), abs(local.y)).lessThan(0.5)
          const h = fract(sin(cell.mul(12.9898).add(c.w.mul(78.233)).add(b.y.mul(3.7))).mul(43758.5453))
          const sign2 = single.select(c.w, floor(h.mul(GLYPHS_PER_SET))).add(b.y.mul(GLYPHS_PER_SET))
          const lod = log2(any.div(size).mul(GLYPH_SIZE)).clamp(0, 4)
          const t = texture(glyphs, local.add(0.5)).depth(int(sign2)).level(lod).x
          d.assign(inside.select(t.oneMinus().mul(GLYPH_RANGE).mul(size), 9))
          w.assign(width.mul(size).mul(0.62))
        })
        .ElseIf(kind.lessThan(5.5), () => {
          const step = float(PI2).div(n)
          const s = abs(la)
          const at = (j: number): N => {
            const t = s.sub(step.mul(j))
            return abs(length(vec2(cos(t).mul(r).sub(R), sin(t).mul(r))).sub(size))
          }
          d.assign(min(min(at(0), at(1)), min(at(2), at(-1))))
        })
        .ElseIf(kind.lessThan(6.5), () => {
          d.assign(R.lessThan(0.001).select(r, length(q.sub(vec2(R, 0)))))
          w.assign(size)
        })
        .ElseIf(kind.lessThan(7.5), () => {
          const t = angle.mul(PI2).mul(n)
          const slope = size.mul(n).mul(sin(t)).div(max(r, 0.05))
          d.assign(abs(r.sub(R).sub(cos(t).mul(size))).div(slope.mul(slope).add(1).sqrt()))
        })
        .Else(() => {
          // Straight sides that meet at a point.
          const t = q.x.sub(R).div(size)
          const base = R.mul(Math.PI).div(n).mul(b.y)
          const side = abs(q.y).sub(base.mul(t.oneMinus()))
          const lean = size.div(size.mul(size).add(base.mul(base)).sqrt()).abs()
          d.assign(max(side.mul(lean), max(t.negate(), t.sub(1)).mul(abs(size))))
          w.assign(0)
        })
      // Drawn by a pen that runs around the circle, with a bright tip.
      const part = g.draw
        .sub(c.y)
        .div(max(c.z.sub(c.y), 0.01))
        .clamp(0, 1)
        .toVar()
      const arms = kind.greaterThan(2.5).and(kind.lessThan(3.5)).select(n, 2)
      const pen = part.mul(1.04).sub(fract(angle.mul(arms)))
      const shown = smoothstep(0, 0.03, pen).toVar()
      const tip = part
        .greaterThan(0)
        .and(part.lessThan(1))
        .select(exp(pen.max(0).mul(-26)), 0)
      // Lines thinner than a pixel fade instead of breaking up.
      const wide = max(w, px.mul(0.55))
      const line = smoothstep(wide.add(px), wide.sub(px), d).mul(min(w.add(px.mul(0.4)).div(wide), 1))
      const level = c.x.mul(shown).mul(tip.mul(1.5).add(1))
      best.assign(max(best, line.mul(level)))
      halo.addAssign(
        exp(max(d.sub(w), 0).mul(-42))
          .mul(level)
          .mul(0.11),
      )
    })
    // Energy drifting around the circle keeps it alive once it's drawn.
    const drift = noiseAt(vec2(atan(p.y, p.x).div(PI2).mul(2).add(f.age.mul(0.09)), r.mul(0.9).sub(f.age.mul(0.05)).add(f.seed))).x
    const level = best.mul(drift.mul(0.75).add(0.62)).toVar()
    // Burns away along the grain of the noise when it ends.
    const grain = noiseAt(p.mul(0.55).add(f.seed.mul(3.1))).y
    const left = f.erode.mul(1.25).sub(0.12)
    const burn = smoothstep(left, left.add(0.12), grain).toVar()
    const ember = burn
      .mul(burn.oneMinus())
      .mul(4)
      .mul(smoothstep(0, 0.05, f.erode))
    const fill = g.fill
      .mul(smoothstep(1.0, 0.985, r))
      .mul(pow(r, 2).mul(0.75).add(0.12))
      .mul(drift.mul(0.8).add(0.5))
      .mul(smoothstep(0, 0.35, g.draw))
    const heat = level.mul(1.02).oneMinus().clamp(0.03, 0.8).sub(ember.mul(0.4)).clamp(0, 1)
    const ink = level.clamp(0, 1).mul(burn)
    const glowing = shade
      .glow(f.row, heat)
      .mul(ink)
      .add(shade.glow(f.row, 0.6).mul(halo.min(1.2).mul(burn)))
      .add(shade.glow(f.row, 0.66).mul(fill).mul(burn))
    return vec4(glowing.mul(f.glow).mul(f.alpha), ink.mul(0.55).add(fill.mul(0.5)).add(halo.mul(0.25)).mul(burn).mul(f.cover).mul(f.alpha))
  })().toVar()
  return { color: out.rgb, alpha: out.a }
}

/** Slot layout shared by both ways of drawing a circle. */
const slots = (v: (k: number) => N) => {
  const e = v(5)
  const h = v(6)
  return { start: flat(e.x), count: flat(e.y), draw: flat(e.z), spin: flat(e.w), fill: flat(h.x) }
}

/** A magic circle, drawn stroke by stroke from a design. */
export const rune: ShapeKind<RuneOptions> = {
  name: 'rune',
  capacity: 96,
  extra: 2,
  order: 20,
  defaults: {
    cover: 0.8,
    enter: 0.7,
    exit: 0.5,
    draw: [
      [0, 0],
      [0.5, 1, 'sineOut'],
      [1, 1],
    ],
    erode: [
      [0, 0],
      [0.5, 0],
      [1, 1],
    ],
  },
  build(shade, v) {
    const f = unpack(v)
    // A little larger than the circle, to leave room for its glow.
    const flatP = positionGeometry.xy.mul(2.16)
    const position = f.turn(vec3(flatP.x, 0, flatP.y.negate()).mul(f.scale.x)).add(f.pos)
    const p = varying(flatP)
    const [x, y] = [dFdx(p), dFdy(p)]
    const any = max(length(x), length(y)).mul(0.6)
    const { color, alpha } = paintRune(shade, p, { x, y, any }, f, slots(v))
    const m = shade.soft(0.15)
    return {
      geometry: new THREE.PlaneGeometry(1, 1, 8, 8),
      material: fxMaterial(shade, { name: 'rune', position, color: color.mul(m), alpha: alpha.mul(m) }),
    }
  },
  write(d, i, o, k, s) {
    const table = s.fx.vfx.runes.get(o.design ?? 'seal')
    d[i + 8] = s.value(o.radius, 1) * k
    d[i + 20] = table.start
    d[i + 21] = table.count
    d[i + 22] = s.value(o.draw, 1)
    d[i + 23] = o.spin ?? 1
    d[i + 24] = s.value(o.fill, 0.25)
  },
}

/** Everything rune shaders read, made once. */
export interface RuneInputs {
  buffer: N
  glyphs: THREE.Texture
  attr: THREE.StorageBufferAttribute
}
export function runeInputs(data: Float32Array, glyphs: THREE.Texture): RuneInputs {
  const attr = new THREE.StorageBufferAttribute(data, 4)
  return { attr, glyphs, buffer: storage(attr as any, 'vec4', MAX_RUNE_ELEMENTS * RUNE_VEC4S).toReadOnly() }
}
