import { noiseAt } from '@gf/render'
import {
  abs,
  cameraPosition,
  cos,
  dot,
  exp,
  Fn,
  float,
  length,
  max,
  mix,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { type ShapeKind, type ShapeOptions, type Track, unpack } from '@gf/vfx'
import { even, flat, fxMaterial } from '@gf/vfx/nodes'
import * as THREE from 'three/webgpu'

export interface CurtainOptions extends ShapeOptions {
  /** Radius of a ring, or length of a straight wall that starts at the effect and runs forward. */
  size: Track
  height: Track
  /** `ring` closes around the middle. `line` runs forward. */
  form?: 'ring' | 'line'
  /** Meters the top leans outward (ring) or to the right (line). */
  lean?: Track
  /** How ragged the top is, 0..1. */
  torn?: number
  /** Meters per second the light runs upward. */
  rise?: number
  /** Meters per second it runs along. */
  drift?: number
  /** How solid it is: 0 is only streaks, 1 is a sheet. */
  body?: number
  /** Meters that stay standing all around a ring while the rest rises only next to `toward`. Without it, a ring is the same height everywhere. */
  rest?: number
  /** Direction from the middle to whoever comes close, as [x, z]. Its length says how close: 0 is far away, 1 is touching. */
  toward?: [x: number, z: number]
  /** For a ring that people stand inside of. From outside it's hard to see, so it never hides what's in it from a camera behind someone's back. */
  inside?: boolean
}

/**
 * A standing sheet of light: the wall around an arena, the front of a wave
 * that has to be jumped, a wall of shadow that sweeps the floor.
 */
export const curtain: ShapeKind<CurtainOptions> = {
  name: 'curtain',
  capacity: 48,
  extra: 2,
  order: 32,
  defaults: {
    form: 'ring',
    cover: 0.35,
    lean: 0,
    torn: 0.6,
    rise: 1.2,
    drift: 0.4,
    body: 0.35,
    alpha: [
      [0, 0],
      [0.5, 1],
      [1, 0],
    ],
    enter: 0.3,
    exit: 0.3,
  },
  build(shade, v) {
    const f = unpack(v)
    const e = v(5)
    const g = v(6)
    const [u, w] = [positionGeometry.x, positionGeometry.y]
    const [size, height] = [f.scale.x, f.scale.y]
    const [line, lean] = [e.x, e.y]
    const turn = u.mul(Math.PI * 2)
    // Curls outward toward the top, like a wave about to break.
    const over = w.mul(w).mul(lean)
    const reach = size.add(over)
    // It rises within a few meters of whoever comes close.
    const rests = f.scale.z.abs()
    const near = g.zw.length()
    const meters2 = size
      .mul(size)
      .mul(2)
      .mul(float(1).sub(dot(g.zw.div(near.max(1e-4)), vec2(sin(turn), cos(turn)))))
    const swell = mix(float(1), exp(meters2.div(-70)).mul(near), rests.greaterThan(0.001).select(float(1), float(0)))
    const stands = mix(rests, height, swell)
    const y = w.mul(stands)
    const round = vec3(sin(turn).mul(reach), y, cos(turn).mul(reach))
    const straight = vec3(over, y, u.mul(size).negate())
    const local = mix(round, straight, line)
    const position = f.turn(local).add(f.pos)
    // Packed four at a time: a shader may hand over 16 values at most, and the haze and effects take several.
    const facing = varying(vec4(f.turn(mix(vec3(sin(turn), 0, cos(turn)), vec3(1, 0, 0), line)).xz, cameraPosition.sub(position).xz))
    // Meters along and up, so its texture has the same grain at any size.
    const place = varying(vec4(mix(u.mul(size).mul(Math.PI * 2), u.mul(size), line), swell, u, w))
    const [along, lifted, ends, share] = [place.x, place.y, place.z, place.w]
    const nature = flat(vec4(e.z, e.w, g.x, g.y))
    const [torn, rise, drift, body] = [nature.x, nature.y, nature.z, nature.w]
    const build = flat(vec4(height, line, rests, f.scale.z))
    const [straightF, inside] = [build.y, build.w.lessThan(0).select(float(1), float(0))]
    const painted = Fn(() => {
      const tall = mix(build.z, build.x, lifted).toVar()
      const up = share.mul(tall).toVar()
      const t = f.age
      const x = along.add(t.mul(drift))
      const s = f.seed.mul(13)
      const broad = noiseAt(vec2(x.mul(0.05).add(s), up.mul(0.06).sub(t.mul(rise).mul(0.05))))
      const fine = noiseAt(vec2(x.mul(0.21).add(s), up.mul(0.05).sub(t.mul(rise).mul(0.09))))
      const streak = even(fine.x, 0.34, 0.72).toVar()
      const lick = even(broad.y, 0.32, 0.7)
      // The top burns away unevenly.
      const top = float(1).sub(torn.mul(lick.mul(0.55).add(streak.mul(0.45))))
      const left = smoothstep(top, top.mul(0.45), share).toVar()
      const foot = exp(up.mul(-5)).toVar()
      const lip = smoothstep(0.24, 0, abs(top.mul(0.8).sub(share)))
        .mul(streak)
        .mul(0.5)
      const heat = mix(float(0.72), float(0.24), foot.max(left.mul(streak).mul(0.6)))
      const amount = left
        .mul(body.add(streak.mul(body.oneMinus())))
        .mul(0.75)
        .add(foot.mul(0.9))
        .add(lip.mul(left))
      // Seen edge-on, a sheet this thin would pile up into a hard line.
      const side = dot(normalize(facing.xy), normalize(facing.zw)).toVar()
      const thin = smoothstep(0, 0.22, abs(side)).mul(0.75).add(0.25)
      const through = smoothstep(-0.05, 0.2, side)
        .mul(-0.85)
        .add(1)
        .mul(smoothstep(0.4, 3, length(facing.zw)))
      const caps = mix(float(1), smoothstep(0, 0.03, ends).mul(smoothstep(1, 0.985, ends)), straightF)
      // Glows where it cuts through the ground and whatever stands in it.
      const touch = shade.soft(max(tall.mul(0.12), 0.12)).oneMinus()
      const m = amount
        .mul(thin)
        .mul(caps)
        .add(touch.mul(left).mul(0.7))
        .mul(f.alpha)
        .mul(mix(float(1), through, inside))
        .toVar()
      return vec4(shade.glow(f.row, heat).mul(m).mul(f.glow), m.mul(f.cover))
    })().toVar()
    const geometry = new THREE.PlaneGeometry(1, 1, 128, 8)
    geometry.translate(0.5, 0.5, 0)
    return { geometry, material: fxMaterial(shade, { name: 'curtain', position, color: painted.rgb, alpha: painted.a }) }
  },
  write(d, i, o, k, s) {
    d[i + 8] = Math.max(1e-3, s.value(o.size, 1) * k)
    d[i + 9] = Math.max(1e-3, s.value(o.height, 1) * k)
    // Meters that stay standing, below zero for a ring that's looked at from the inside.
    d[i + 10] = o.form === 'line' ? 0 : (o.rest ?? 0) * k * (o.inside ? -1 : 1)
    d[i + 20] = o.form === 'line' ? 1 : 0
    d[i + 21] = s.value(o.lean, 0) * k
    d[i + 22] = o.torn ?? 0.6
    d[i + 23] = o.rise ?? 1.2
    d[i + 24] = o.drift ?? 0.4
    d[i + 25] = o.body ?? 0.35
    d[i + 26] = o.toward?.[0] ?? 0
    d[i + 27] = o.toward?.[1] ?? 0
  },
}
