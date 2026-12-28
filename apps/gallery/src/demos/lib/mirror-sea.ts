import { clamp, DEG, Rng, TAU } from '@gf/core'
import { type Builder, makeModel, type V3 } from '@gf/procgen'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  abs,
  atan,
  cos,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  type N,
  positionLocal,
  saturate,
  sin,
  smoothstep as step,
  vec2,
  vec3,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { color, place } from './props.ts'
import { ripples } from './water.ts'

/** Radius of the round floor, in meters. */
export const FLOOR = 23.4

/** Gold lines set in black stone: the face of an instrument too big to see from where you stand. 1 on a line. */
function inlay(p: N): N {
  const r = length(p).toVar()
  const a = atan(p.y, p.x).toVar()
  const blur = fwidth(r).mul(0.7).add(0.002).toVar()
  const line = (d: N, w: number) => step(float(w).add(blur), float(w).sub(blur).max(0), abs(d)).mul(min(float(w * 1.6).div(blur), 1))
  const circle = (at: number, w: number) => line(r.sub(at), w)
  /** Marks along a circle, between two radii. */
  const ticks = (n: number, from: number, to: number, w: number) => {
    const cell = fract(a.mul(n / TAU).add(0.5))
      .sub(0.5)
      .mul(TAU / n)
      .mul(r)
    return line(cell, w)
      .mul(step(from - 0.02, from + 0.02, r))
      .mul(step(to + 0.02, to - 0.02, r))
  }
  /** Straight lines joining points on a circle, `skip` apart. */
  const star = (n: number, skip: number, at: number, w: number, turn = 0) => {
    const half = (Math.PI * skip) / n
    const cell = fract(a.sub(turn).mul(n / TAU))
      .sub(0.5)
      .mul(TAU / n)
    const m = r.mul(cos(cell)).sub(at * Math.cos(half))
    return line(m, w).mul(step(at + 0.05, at - 0.05, r))
  }
  let g: N = circle(2.2, 0.05)
  for (const [at, w] of [
    [2.5, 0.015],
    [6.6, 0.03],
    [7, 0.075],
    [7.95, 0.02],
    [13.6, 0.03],
    [14.4, 0.07],
    [15.3, 0.02],
    [20.6, 0.03],
    [21.1, 0.09],
    [22.5, 0.09],
  ] as const)
    g = max(g, circle(at, w))
  g = max(g, ticks(72, 7.2, 7.75, 0.012))
  g = max(g, ticks(12, 7, 13.6, 0.022))
  g = max(g, ticks(120, 14.55, 14.95, 0.014))
  g = max(g, ticks(24, 14.5, 15.3, 0.03))
  g = max(g, ticks(180, 21.3, 21.8, 0.018))
  g = max(g, ticks(36, 21.2, 22.4, 0.035))
  g = max(g, star(12, 5, 13.6, 0.018))
  g = max(g, star(7, 3, 6.6, 0.02, 0.3))
  g = max(g, star(24, 7, 20.6, 0.016, 0.13))
  // Round marks between the outer rings.
  const seat = fract(a.mul(12 / TAU))
    .sub(0.5)
    .mul(TAU / 12)
  const dot = length(vec2(r.mul(cos(seat)).sub(18), r.mul(sin(seat))))
  g = max(g, line(dot.sub(1.15), 0.035))
  g = max(g, line(dot.sub(0.8), 0.014))
  g = max(g, step(0.34, 0.3, dot))
  return saturate(g)
}

/** Slabs of dark stone, polished by water, with a worn gold instrument set into them. */
function floorMaterial({ render }: DemoContext) {
  const env = render.environment
  const m = new SurfaceMaterial({ traits: { rim: 0 } })
  const p = positionLocal.xz
  const r = length(p)
  const wear = noiseAt(p.div(9)).x.toVar()
  const fine = noiseAt(p.div(1.7)).y.toVar()
  // Slabs are cut to the circles, each ring with more of them.
  const band = floor(r.div(2.9)).toVar()
  const count = band.mul(6).add(6)
  const cut = fract(atan(p.y, p.x).div(TAU).mul(count).add(band.mul(0.37)))
  const seam = min(min(cut, cut.oneMinus()).mul(TAU).div(count).mul(r), min(fract(r.div(2.9)), fract(r.div(2.9)).oneMinus()).mul(2.9))
  const joint = step(0.035, 0.012, seam)
  const id = noiseAt(vec2(band.mul(0.173), floor(atan(p.y, p.x).div(TAU).mul(count).add(band.mul(0.37))).mul(0.0917)))
  const gold = inlay(p)
    .mul(step(-0.42, -0.05, wear.add(fine.mul(0.4))))
    .toVar()
  const stone = mix(color('#0d1020'), color('#232842'), saturate(id.x.mul(0.5).add(0.5).mul(0.6).add(wear.mul(0.35)).add(fine.mul(0.15))))
  m.colorNode = mix(stone.mul(joint.mul(0.7).oneMinus()), color('#f0b860'), gold)
  m.metalnessNode = gold
  // Wetter in the low places.
  const wet = step(-0.15, 0.4, wear.negate().add(fine.mul(0.25)))
  m.roughnessNode = mix(mix(float(0.24), float(0.09), wet), float(0.26), gold).add(joint.mul(0.2))
  m.emissiveNode = vec3(1, 0.62, 0.22).mul(gold).mul(0.05)
  m.normalNode = ripples(env, 1.6, 0.011)
  return m
}

/** Part of a colossal instrument: a flat hoop with marks, broken at both ends. */
const brokenRing = (r: number, wide: number, from: number, to: number, seed: number) =>
  makeModel(
    (b) => {
      const n = 56
      const path = Array.from({ length: n + 1 }, (_, i): V3 => {
        const a = from + ((to - from) * i) / n
        return [Math.cos(a) * r, Math.sin(a) * r, 0]
      })
      const box = (w: number, d: number): [number, number][] => [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ]
      b.use({ surface: 'bronze', tint: '#c9b28a', bevel: 0.08 })
      b.sweep(path, box(wide, wide * 0.34), { up: [0, 0, 1], crease: 30 })
      b.use({ surface: 'gold', bevel: 0.03 })
      for (const s of [-1, 1])
        b.sweep(
          path.map(([x, y]): V3 => [x * (1 + (s * wide * 0.42) / r), y * (1 + (s * wide * 0.42) / r), 0]),
          box(wide * 0.09, wide * 0.44),
          { up: [0, 0, 1], crease: 30 },
        )
      const marks = Math.round(((to - from) / TAU) * 96)
      for (let i = 1; i < marks; i++) {
        const a = from + ((to - from) * i) / marks
        const long = i % 4 === 0
        b.group(
          { at: [Math.cos(a) * r, Math.sin(a) * r, 0], turn: [0, 0, a] },
          () => void b.box([wide * (long ? 0.62 : 0.34), wide * 0.05, wide * 0.4], { bevel: 0.02 }),
        )
      }
    },
    { seed, lods: false, ground: false, collide: 'none' },
  )

/** A fluted column, snapped off at the top. */
const column = (tall: number, seed: number) =>
  makeModel(
    (b: Builder) => {
      b.use({ surface: 'marble', tint: '#c9c3d6', bevel: 0.04 })
      const r = 0.92
      const flutes = 16
      const drums = Math.round(tall / 1.7)
      const each = tall / drums
      b.box([2.7, 0.5, 2.7], { from: 'base', at: [0, -0.4, 0] })
      b.lathe(
        [
          [1.28, 0.1],
          [1.32, 0.24],
          [1.16, 0.4],
          [1.2, 0.5],
          [r, 0.66],
        ],
        { segments: 40 },
      )
      for (let i = 0; i < drums; i++) {
        const k = 1 - (i / drums) * 0.12
        const last = i === drums - 1
        b.lathe(
          [
            [r * k, 0],
            [r * k * 0.995, each * 0.985],
          ],
          {
            at: [b.rng.range(-0.025, 0.025), 0.62 + i * each, b.rng.range(-0.025, 0.025)],
            segments: 96,
            crease: 60,
            bump: (a, y) =>
              -0.055 * Math.abs(Math.sin((a * flutes) / 2)) ** 0.6 -
              (last ? clamp(y / each - 0.4 - Math.sin(a * 2 + seed) * 0.3 - Math.sin(a * 5 + seed * 3) * 0.1, 0, 1) * 1.1 : 0),
          },
        )
      }
    },
    { seed, lods: false, ground: false, collide: 'none' },
  )

/**
 * A round floor at the level of an endless still sea, at the hour when the sky
 * is brighter than the ground. Broken pieces of something enormous stand
 * around it, best seen looking along `yaw`. The floor and the sea share one mirror.
 */
export function mirrorSea(ctx: DemoContext, yaw = 0) {
  const { game, render } = ctx
  const env = render.environment
  const lib = game.service('surfaces')
  game.service('physics').addStatic({ kind: 'box', half: [90, 1, 90] }, new THREE.Vector3(0, -1, 0), null, { surface: 'stone' })

  const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(FLOOR, 128).rotateX(-Math.PI / 2), floorMaterial(ctx))
  floorMesh.receiveShadow = true
  render.add(floorMesh)
  const mirror = render.addMirror(floorMesh, { resolution: 0.6, always: true, distortion: 0.6 })
  ;(floorMesh.material as SurfaceMaterial).traits.mirror = mirror

  // Any smoother, and the sun's glint is too bright for the image to hold.
  const sea = new SurfaceMaterial({ roughness: 0.09, traits: { rim: 0, mirror } })
  sea.colorNode = color('#070b1c')
  sea.normalNode = ripples(env, 2.6, 0.02)
  const water = new THREE.Mesh(new THREE.RingGeometry(FLOOR - 0.2, 2600, 96, 6).rotateX(-Math.PI / 2), sea)
  water.position.y = -0.06
  water.receiveShadow = true
  render.add(water)
  // The sea looks into the mirror too, so it can't be in the picture.
  mirror.hide.push(water)
  const ruins = new THREE.Group()
  ruins.rotation.y = yaw
  render.add(ruins)
  const kerb = makeModel(
    (b) => {
      b.use({ surface: 'gold', bevel: 0.012 })
      const at = (r: number, y: number): V3[] =>
        Array.from({ length: 160 }, (_, i) => [Math.cos((i / 160) * TAU) * r, y, -Math.sin((i / 160) * TAU) * r] as const)
      b.sweep(
        at(FLOOR, -0.05),
        [
          [-0.09, -0.09],
          [0.09, -0.09],
          [0.09, 0.09],
          [-0.09, 0.09],
        ],
        { loop: true, up: [0, 1, 0] },
      )
    },
    { seed: 1, lods: false, ground: false, collide: 'none' },
  )
  render.add(lib.mesh(kerb))

  const rng = new Rng(12)
  const kinds = [column(11, 1), column(7.5, 2), column(4.2, 3), column(14.5, 4)]
  const n = 13
  for (let i = 0; i < n; i++) {
    const a = ((i + rng.range(-0.22, 0.22)) / n) * TAU
    const r = rng.range(28, 33)
    const c = place(lib.mesh(kinds[i % 4]), Math.cos(a) * r, rng.range(-1.1, -0.3), Math.sin(a) * r, 1, rng.range(0, TAU))
    // Some have sunk to one side.
    if (i % 3 === 1) c.rotation.set(rng.range(-0.2, 0.2), c.rotation.y, rng.range(-0.22, 0.22))
    ruins.add(c)
  }
  const ring = (r: number, wide: number, arc: [number, number], at: V3, turn: V3, seed: number) => {
    const m = lib.mesh(brokenRing(r, wide, arc[0] * DEG, arc[1] * DEG, seed))
    m.position.set(...at)
    m.rotation.set(turn[0] * DEG, turn[1] * DEG, turn[2] * DEG, 'YXZ')
    ruins.add(m)
  }
  ring(46, 5, [-14, 158], [-14, -4, -74], [8, 18, 6], 21)
  ring(33, 3.4, [20, 236], [34, 3, -62], [-14, -38, 0], 22)
  ring(74, 7, [8, 118], [46, -10, -150], [4, -20, 0], 23)
  ring(40, 4.2, [-10, 132], [-70, -3, 20], [6, 96, 0], 24)
  ring(52, 5, [30, 190], [78, -6, 44], [-6, -72, 10], 25)
  ring(38, 4, [0, 150], [10, -5, 84], [8, 170, 0], 26)
}
