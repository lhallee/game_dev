/** A walled courtyard at night: arches down one side let in long bars of moonlight, and fires burn at the corners. */
import { DEG, hash01, Order, yawToDir } from '@gf/core'
import { Layer, type Shape } from '@gf/physics'
import { type Builder, type Model, makeModel, props, type V2 } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { land, rolling } from './props.ts'

/** Half the width of the open floor. */
export const YARD = 11.4
const BAY = 3.8
const TOP = 4.5

const UP = new THREE.Vector3(0, 1, 0)

/** Half-circle arch points from right to left, on top of straight sides. */
function archLine(w: number, h: number, n = 14): V2[] {
  const r = w / 2
  const spring = h - r
  return [
    [r, 0],
    ...Array.from({ length: n + 1 }, (_, i): V2 => [Math.cos((i / n) * Math.PI) * r, spring + Math.sin((i / n) * Math.PI) * r]),
    [-r, 0],
  ]
}

/** One pillar of the arcade, facing +Z. */
function pillar(b: Builder) {
  b.use({ surface: 'cut-stone', bevel: 0.02, wear: 0.9, loose: 0.006 })
  b.solid('box', () => {
    b.box([1.24, 0.34, 1.24], { from: 'base' }).box([1.08, 0.2, 1.08], { at: [0, 0.34, 0], from: 'base', top: [0.9, 0.9] })
    for (let i = 0; i < 5; i++) {
      const y = 0.54 + i * 0.44
      b.box([0.88 + (i % 2) * 0.025, 0.435, 0.88 + (i % 2) * 0.025], { at: [0, y, 0], from: 'base', bevel: 0.028 })
    }
    b.box([1.0, 0.1, 1.0], { at: [0, 2.74, 0], from: 'base' })
      .box([0.98, 0.2, 0.98], { at: [0, 2.84, 0], from: 'base', top: [1.24, 1.24] })
      .box([1.26, 0.13, 1.26], { at: [0, 3.04, 0], from: 'base' })
  })
  // A flat buttress carries the line up to the roof.
  b.box([0.5, TOP - 3.17, 0.2], { at: [0, 3.17, 0.44], from: 'base' })
}

/** The wall over one opening, with the ring of stones around its arch. */
function archWall(b: Builder, blind: boolean) {
  const [w, h] = [2.6, 3.95]
  const line = archLine(w, h)
  const [half, base] = [BAY / 2, 3.17]
  b.use({ surface: 'cut-stone', bevel: 0.014, wear: 0.8 })
  // Everything above the pillars, with the arch cut out of its lower edge.
  const cut = line.filter((p) => p[1] > base)
  const edge = Math.sqrt((w / 2) ** 2 - (base - (h - w / 2)) ** 2)
  b.extrude([[-half, base], [-edge, base], ...cut.reverse(), [edge, base], [half, base], [half, TOP], [-half, TOP]], 0.72, {
    at: [0, 0, 0],
  })
  // Wedge-shaped stones standing slightly proud.
  const n = 13
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI
    const key = i === (n - 1) / 2
    const r = w / 2 + (key ? 0.24 : 0.17)
    const y = h - w / 2 + Math.sin(a) * r
    if (y < base - 0.1) continue
    b.box([(Math.PI * r) / n - 0.012, key ? 0.52 : 0.36, 0.84 + (key ? 0.08 : (i % 2) * 0.02)], {
      at: [Math.cos(a) * r, y, 0],
      turn: [0, 0, a - Math.PI / 2],
      top: [1.14, 1],
      bevel: 0.018,
    })
  }
  if (blind) {
    b.box([BAY, h + 0.3, 0.3], { at: [0, 0, -0.42], from: 'base', surface: 'fieldstone', wear: 0.4 }).box([w + 0.3, 0.28, 0.34], {
      at: [0, 0, -0.18],
      from: 'base',
    })
    b.collide({ kind: 'box', half: [BAY / 2, 3, 0.2] }, { at: [0, 3, -0.4] })
  } else {
    // A low wall to lean on, open above.
    b.solid('box', () => {
      for (let i = 0; i < 5; i++)
        b.lathe(
          [
            [0.1, 0],
            [0.1, 0.06],
            [0.055, 0.12],
            [0.105, 0.3],
            [0.06, 0.55],
            [0.1, 0.62],
            [0.1, 0.68],
          ],
          { at: [(i - 2) * 0.46, 0.16, 0], segments: 10, bevel: 0 },
        )
      b.box([w + 0.3, 0.16, 0.5], { from: 'base' }).box([w + 0.3, 0.13, 0.46], { at: [0, 0.83, 0], from: 'base' })
    })
  }
  b.box([BAY + 0.02, 0.16, 0.96], { at: [0, TOP, 0], from: 'base' }).box([BAY + 0.02, 0.12, 1.2], { at: [0, TOP + 0.16, 0], from: 'base' })
  for (let i = 0; i < 6; i++) b.box([0.2, 0.2, 0.2], { at: [(i - 2.5) * (BAY / 6), TOP - 0.02, 0.44] })
}

/** A strip of roof leaning on the wall behind it. */
function roof(b: Builder, deep: number, rise: number) {
  const slope = Math.atan2(rise, deep)
  const length = Math.hypot(deep, rise)
  b.group({ at: [0, TOP + 0.28, 0.72], turn: [slope, 0, 0] }, () => {
    b.box([BAY + 0.02, 0.1, length], { at: [0, 0, -length / 2], surface: 'planks' })
    // Rows of half-round tiles, each lapping the one below.
    const across = 11
    for (let i = 0; i < across; i++) {
      const x = ((i + 0.5) / across - 0.5) * BAY
      const tint = ['#c06a48', '#b25f42', '#a8593f', '#c77a55'][Math.floor(hash01(i, 3) * 4)]
      const steps = Math.max(3, Math.round(length / 0.62))
      const rows = Array.from({ length: steps * 2 + 1 }, (_, k): [number, number, number][] => {
        const row = Math.floor(k / 2)
        const lip = k % 2 ? 0.022 : 0
        const z = -((row + (k % 2)) / steps) * length
        const r = 0.15 - lip * 0.3
        return Array.from({ length: 7 }, (_, j) => {
          const a = (j / 6) * Math.PI
          return [x + Math.cos(a) * r, 0.05 + Math.sin(a) * r * 0.72 + 0.022 - lip, z] as [number, number, number]
        })
      })
      b.grid(rows.reverse(), { surface: 'ceramic', tint, crease: 40 })
    }
  })
}

/** The wall above the roof, with a small lit window. */
function upper(b: Builder, height: number, lit: boolean) {
  b.use({ surface: 'plaster', tint: '#d8c7ab', wear: 0.5, bevel: 0.02 })
  const y0 = TOP - 0.2
  const w = 0.92
  const [lo, hi] = [y0 + height - 2.35, y0 + height - 0.95]
  b.extrude(
    [
      [-BAY / 2, y0],
      [BAY / 2, y0],
      [BAY / 2, y0 + height],
      [-BAY / 2, y0 + height],
    ],
    0.5,
    {
      holes: [
        [
          [-w / 2, lo],
          [w / 2, lo],
          [w / 2, hi],
          [-w / 2, hi],
        ],
      ],
    },
  )
  b.use({ surface: 'cut-stone', tint: '#ffffff' })
  b.box([w + 0.5, 0.16, 0.66], { at: [0, lo - 0.08, 0] }).box([w + 0.44, 0.2, 0.62], { at: [0, hi + 0.1, 0] })
  for (const s of [-1, 1]) b.box([0.16, hi - lo, 0.58], { at: [s * (w / 2 + 0.06), (lo + hi) / 2, 0] })
  b.use({ surface: 'wood-dark', bevel: 0.006 })
  b.box([0.05, hi - lo, 0.06], { at: [0, (lo + hi) / 2, 0.02] })
  for (const k of [0.33, 0.66]) b.box([w, 0.04, 0.06], { at: [0, lo + (hi - lo) * k, 0.02] })
  b.box([w, hi - lo, 0.03], { at: [0, (lo + hi) / 2, -0.06], surface: 'glass', tint: lit ? '#ffb861' : '#4d5a66', lamp: lit ? 0.85 : 0 })
  b.use({ surface: 'cut-stone' }).box([BAY + 0.02, 0.24, 0.72], { at: [0, y0 + height, 0.02], from: 'base' })
}

/** The way in: heavy doors under a tall arch, up three steps. */
function gate(b: Builder) {
  const [w, h] = [3.0, 4.6]
  b.use({ surface: 'cut-stone', bevel: 0.022, wear: 0.9, loose: 0.005 })
  for (const s of [-1, 1]) {
    b.solid('box', () => {
      b.box([0.95, 0.5, 1.5], { at: [s * 2.05, 0, 0.1], from: 'base' })
      for (let i = 0; i < 9; i++)
        b.box([0.8 + (i % 2) * 0.05, 0.5, 1.2 + (i % 2) * 0.05], { at: [s * 2.05, 0.5 + i * 0.5, 0.05], from: 'base', bevel: 0.03 })
    })
    b.box([1.0, 0.24, 1.44], { at: [s * 2.05, 5, 0.1], from: 'base' })
    b.lathe(
      [
        [0.3, 0],
        [0.34, 0.08],
        [0.2, 0.22],
        [0.36, 0.62],
        [0.12, 1.0],
        [0, 1.12],
      ],
      { at: [s * 2.05, 5.92, 0.1], segments: 12 },
    )
  }
  const line = archLine(w, h, 18)
  const outline: V2[] = [[-1.7, 2.9], ...line.filter((p) => p[1] > 2.9).reverse(), [1.7, 2.9], [1.7, 5.3], [-1.7, 5.3]]
  b.extrude(outline, 0.9)
  const n = 15
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * Math.PI
    const key = i === (n - 1) / 2
    const r = w / 2 + (key ? 0.32 : 0.22)
    b.box([(Math.PI * r) / n - 0.014, key ? 0.72 : 0.46, 1.08 + (key ? 0.12 : (i % 2) * 0.03)], {
      at: [Math.cos(a) * r, h - w / 2 + Math.sin(a) * r, 0],
      turn: [0, 0, a - Math.PI / 2],
      top: [1.13, 1],
      bevel: 0.022,
    })
  }
  b.box([5.3, 0.26, 1.5], { at: [0, 5.24, 0.08], from: 'base' }).box([5.5, 0.18, 1.7], { at: [0, 5.5, 0.08], from: 'base' })
  b.box([4.4, 0.9, 0.5], { at: [0, 5.6, -0.1], from: 'base', top: [0.7, 1] })
  // Doors of thick planks, banded with iron.
  b.solid('box', () => {
    for (let i = 0; i < 10; i++) {
      const x = (i - 4.5) * 0.3
      const tall = h - w / 2 + Math.sqrt(Math.max(0, (w / 2) ** 2 - (Math.abs(x) + 0.13) ** 2)) - 0.03
      b.box([0.29, tall, 0.14], { at: [x, 0, -0.3], from: 'base', surface: 'wood-dark', tint: '#a07a5a', bevel: 0.012, grain: 'y' })
    }
  })
  b.use({ surface: 'iron', tint: '#8d8f95', bevel: 0.008 })
  for (const y of [0.55, 1.7, 2.85])
    for (const s of [-1, 1]) {
      b.box([1.38, 0.13, 0.05], { at: [s * 0.74, y, -0.21] })
      for (let i = 0; i < 5; i++) b.ball(0.035, { at: [s * (0.16 + i * 0.29), y, -0.18], squash: 0.6, segments: 8 })
    }
  for (const s of [-1, 1]) b.ring(0.13, 0.018, { at: [s * 0.24, 1.32, -0.17], segments: 18, sides: 7 })
  b.use({ surface: 'cut-stone', tint: '#ffffff', bevel: 0.025 })
  for (let i = 0; i < 3; i++)
    b.box([4.9 + (2 - i) * 0.7, 0.16, 1.1 + (2 - i) * 0.42], { at: [0, i * 0.16 - 0.16 + 0.01, 0.55 + (2 - i) * 0.2], from: 'base' })
}

/** A square tower with a steep roof, seen over the walls. */
function tower(b: Builder, height: number, wide: number) {
  b.use({ surface: 'fieldstone', bevel: 0.05, tint: '#cfc6bb' })
  b.box([wide, height, wide], { from: 'base', top: [0.94, 0.94] })
  b.use({ surface: 'cut-stone' })
  b.box([wide * 1.08, 0.5, wide * 1.08], { at: [0, height, 0], from: 'base' })
  for (let i = -1; i <= 1; i++)
    for (const s of [-1, 1]) {
      b.box([0.9, 1.0, 0.5], { at: [i * wide * 0.36, height + 0.5, s * wide * 0.5], from: 'base' })
      b.box([0.5, 1.0, 0.9], { at: [s * wide * 0.5, height + 0.5, i * wide * 0.36], from: 'base' })
    }
  b.lathe(
    [
      [wide * 0.62, 0],
      [wide * 0.42, wide * 0.55],
      [wide * 0.2, wide * 1.25],
      [0.05, wide * 1.95],
    ],
    { at: [0, height + 0.6, 0], segments: 8, surface: 'slate', tint: '#8b95ab', crease: 20 },
  )
  for (const [x, y, z] of [
    [0, height - 1.7, wide / 2],
    [0, height * 0.55, wide / 2],
    [wide * 0.25, height * 0.3, wide / 2],
  ])
    b.box([0.42, 1.0, 0.1], { at: [x, y, z - 0.02], surface: 'glass', tint: '#ffb861', lamp: 0.95 })
}

export interface Courtyard {
  /** Where a fire burns, for more light or effects. */
  fires: THREE.Vector3[]
  /** Stand a model somewhere, with collision. `yaw` 0 faces -Z. */
  put(model: Model, x: number, z: number, yaw?: number, o?: { y?: number; solid?: boolean; turn?: THREE.Quaternion }): THREE.Object3D
}

export interface CourtyardOptions {
  /** Height of the moon in degrees. With `day`, of the sun. */
  height?: number
  /** Where the light comes from, in degrees from the back wall toward the open side. */
  from?: number
  day?: boolean
  fires?: boolean
  /** Brightness of the firelight. */
  glow?: number
  tree?: boolean
}

/** Needs the physics, procgen, and vfx modules. */
export function courtyard({ game, render }: DemoContext, o: CourtyardOptions = {}): Courtyard {
  const surfaces = game.service('surfaces')
  const physics = game.service('physics')
  const vfx = game.service('vfx')
  const q = new THREE.Quaternion()
  const solid = (shape: Shape, at: THREE.Vector3, turn: THREE.Quaternion | null = null, surface = 'stone', layer: number = Layer.static) =>
    physics.addStatic(shape, at, turn, { layer, surface })

  const put: Courtyard['put'] = (model, x, z, yaw = 0, p = {}) => {
    const object = surfaces.mesh(model)
    object.position.set(x, p.y ?? 0, z)
    object.quaternion.copy(p.turn ?? q.setFromAxisAngle(UP, yaw))
    render.add(object)
    if (p.solid !== false)
      for (const c of model.colliders) {
        const at = new THREE.Vector3(...c.position).applyQuaternion(object.quaternion).add(object.position)
        solid(c.shape, at, object.quaternion.clone().multiply(new THREE.Quaternion(...c.quaternion)), c.surface)
      }
    return object
  }

  // --- ground ---
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(27, 27, 1, 1).rotateX(-Math.PI / 2),
    surfaces.material('cobble', { mapping: 'world' }),
  )
  floor.receiveShadow = true
  render.add(floor)
  solid({ kind: 'box', half: [40, 1, 40] }, new THREE.Vector3(0, -1, 0), null, 'stone', Layer.terrain)
  // The fighting ring: dressed slabs inside two raised bands.
  const ring = new THREE.Mesh(
    new THREE.CircleGeometry(6.02, 72).rotateX(-Math.PI / 2),
    surfaces.material('cut-stone', { mapping: 'world' }),
  )
  ring.position.y = 0.012
  ring.receiveShadow = true
  render.add(ring)
  put(
    makeModel(
      (b) => {
        b.use({ surface: 'marble', tint: '#b9b2a6', bevel: 0.012, wear: 0.8 })
        const band = (r: number, w: number, n: number, tint: string) => {
          for (let i = 0; i < n; i++)
            b.lathe(
              [
                [r + w / 2, 0],
                [r + w / 2, 0.028],
                [r - w / 2, 0.028],
                [r - w / 2, 0],
              ],
              { arc: (Math.PI * 2) / n - 0.012 / r, turn: (i / n) * Math.PI * 2, segments: 5, caps: false, tint },
            )
        }
        band(6.18, 0.4, 28, '#a9a196')
        band(4.1, 0.16, 20, '#7d7a7c')
        band(1.15, 0.12, 8, '#7d7a7c')
      },
      { seed: 2, ground: false, collide: 'none', lods: false },
    ),
    0,
    0,
    0,
    { solid: false },
  )

  // --- walls ---
  const at = YARD + 0.6
  const post = makeModel(pillar, { seed: 11, lods: false })
  const open = makeModel((b) => archWall(b, false), { seed: 12, lods: false })
  const blind = makeModel((b) => archWall(b, true), { seed: 13, lods: false })
  const strip = makeModel((b) => roof(b, 2.6, 1.5), { seed: 14, collide: 'none', lods: false, ground: false })
  const eave = makeModel((b) => roof(b, 1.9, 1.0), { seed: 15, collide: 'none', lods: false, ground: false })
  const above = [true, false].map((lit) => makeModel((b) => upper(b, 4.2, lit), { seed: 16, collide: 'none', lods: false, ground: false }))
  /** A row of bays along a wall that faces the yard. */
  const row = (
    yaw: number,
    bays: number,
    body: (i: number, x: number, set: (m: Model, x: number, back?: number, solid?: boolean) => void) => unknown,
  ) => {
    const facing = yawToDir(yaw).negate()
    const right = new THREE.Vector3(-facing.z, 0, facing.x).negate()
    const set = (m: Model, x: number, back = 0, hard = true) =>
      void put(m, -facing.x * (at + back) + right.x * x, -facing.z * (at + back) + right.z * x, yaw, { solid: hard })
    for (let i = 0; i < bays; i++) body(i, (i - (bays - 1) / 2) * BAY, set)
  }
  // Back wall: the gate between blind arches.
  const infill = makeModel(
    (b) => {
      b.use({ surface: 'fieldstone', bevel: 0.02, wear: 0.5 }).solid('box', () => void b.box([1.7, TOP + 0.3, 0.7], { from: 'base' }))
      b.use({ surface: 'cut-stone' }).box([1.72, 0.18, 0.9], { at: [0, TOP + 0.3, 0], from: 'base' })
    },
    { seed: 18, lods: false },
  )
  row(0, 6, (i, x, set) => {
    set(above[i % 2], x, i < 2 || i > 3 ? 2.4 : 1.7, false)
    if (i === 2 || i === 3) return set(infill, x + (i === 2 ? -1 : 1) * 1.15)
    set(blind, x)
    set(strip, x, 0, false)
    set(post, x + (i < 2 ? -BAY / 2 : BAY / 2))
    if (i === 1 || i === 4) set(post, x + (i < 2 ? BAY / 2 : -BAY / 2))
  })
  put(makeModel(gate, { seed: 17, lods: false }), 0, -at, 0)
  // The open side, toward the sun.
  row(Math.PI / 2, 6, (i, x, set) => {
    set(open, x)
    set(post, x - BAY / 2)
    set(eave, x, 0, false)
    if (i === 5) set(post, x + BAY / 2)
  })
  // The far side: blind arches under a tall house wall.
  row(-Math.PI / 2, 6, (i, x, set) => {
    set(blind, x)
    set(post, x - BAY / 2)
    set(strip, x, 0, false)
    set(above[(i + 1) % 2], x, 2.4, false)
    if (i === 5) set(post, x + BAY / 2)
  })
  // Behind the usual view, a plainer copy of the back.
  row(Math.PI, 6, (i, x, set) => {
    set(blind, x)
    set(eave, x, 0, false)
    set(post, x - BAY / 2)
    if (i === 5) set(post, x + BAY / 2)
  })

  // --- beyond the walls ---
  put(
    makeModel((b) => tower(b, 15, 5), { seed: 21, lods: false }),
    9.5,
    -24,
    0.2,
    { solid: false },
  )
  put(
    makeModel((b) => tower(b, 11, 3.8), { seed: 22, lods: false }),
    -15,
    -27,
    -0.3,
    { solid: false },
  )
  const hills = land({
    size: 5200,
    segments: 150,
    grass: '#4a5a3f',
    dry: '#6d6a4c',
    rock: '#6f6b70',
    height(x, z) {
      const d = Math.hypot(x, z)
      const k = Math.min(1, Math.max(0, (d - 160) / 1100))
      return -46 + (rolling(x, z, 420, 3) * 0.5 + 0.55) * 520 * k ** 1.5 + rolling(x, z, 90, 5) * 20 * Math.min(1, d / 200)
    },
  })
  hills.castShadow = false
  render.add(hills)

  // --- things standing about ---
  const banner = (color: string, seed: number) => props.make('banner', { variant: 'standing', color, seed, wear: 0.45 })
  put(banner('#8f2f2c', 3), -4.1, -YARD + 1.0, 0)
  put(banner('#8f2f2c', 4), 4.1, -YARD + 1.0, 0)
  put(props.make('statue', { variant: 'sword', seed: 5, wear: 0.6 }), 8.6, -8.6, -0.78)
  put(props.make('barrel', { seed: 6 }), 10.0, -4.5)
  put(props.make('barrel', { seed: 7, variant: 'open' }), 10.3, -3.6)
  put(props.make('crate', { seed: 8 }), 10.1, -2.4, 0.3)
  put(props.make('training-dummy', { seed: 9 }), 9.7, 1.6, 1.4)
  put(props.make('bench', { seed: 10 }), 10.3, 4.4, Math.PI / 2)
  put(props.make('stone-lantern', { seed: 12, wear: 0.6 }), -10.2, -9.9, 0.4)
  if (o.tree !== false) {
    const flora = new Flora(render)
    const tree = flora.make('maple', { seed: 4, season: 'autumn', age: 0.5 })
    const m = tree.mesh()
    m.position.set(-8.6, 0, -8.7)
    const k = 7.2 / tree.height
    m.scale.setScalar(k)
    render.add(m)
    solid({ kind: 'cylinder', halfHeight: 2, radius: Math.max(0.2, tree.girth * k) }, new THREE.Vector3(-8.6, 2, -8.7), null, 'wood')
    // A curb around its roots.
    put(
      makeModel(
        (b) => {
          b.use({ surface: 'cut-stone', bevel: 0.025, loose: 0.01 })
          for (let i = 0; i < 12; i++)
            b.lathe(
              [
                [1.45, 0],
                [1.45, 0.3],
                [1.15, 0.3],
                [1.15, 0],
              ],
              { arc: Math.PI / 6 - 0.012, turn: (i * Math.PI) / 6, segments: 3, caps: false },
            )
          b.cylinder(1.2, 0.2, { surface: 'moss', segments: 20 })
        },
        { seed: 31, collide: 'cylinder' },
      ),
      -8.6,
      -8.7,
    )
  }

  // --- fire ---
  const fires: THREE.Vector3[] = []
  const lamps: THREE.PointLight[] = []
  if (o.fires !== false)
    for (const [x, z] of [
      [-6.6, -6.2],
      [6.6, -6.2],
      [-7.6, 4.6],
      [7.6, 4.6],
    ]) {
      const bowl = props.make('brazier', { variant: 'iron', seed: 20 + x, scale: 1.15 })
      put(bowl, x, z, x)
      const flame = bowl.anchors.find((a) => a.kind === 'flame')
      const p = new THREE.Vector3(x, 0, z).add(new THREE.Vector3(...(flame?.at ?? [0, 0.9, 0])).applyAxisAngle(UP, x))
      fires.push(p)
      vfx.play('campfire', { at: p, scale: 0.82, quiet: true })
      const lamp = new THREE.PointLight('#ff9348', 0, 13, 1.7)
      lamp.position.copy(p).y += 0.45
      render.add(lamp)
      lamps.push(lamp)
    }
  // Flames never burn evenly: a slow swell, and a quick flutter on top.
  game.system('update', Order.update.world, 'firelight', () => {
    const t = game.time.elapsed
    lamps.forEach((l, i) => {
      l.intensity =
        (o.glow ?? 5) *
        (0.86 + Math.sin(t * 2.3 + i * 1.9) * 0.07 + Math.sin(t * 11.3 + i * 4.1) * 0.05 + Math.sin(t * 23.7 + i * 2.7) * 0.03)
    })
  })

  // --- light and air ---
  const env = render.environment
  const up = (o.height ?? 35) * DEG
  const round = (o.from ?? 72) * DEG
  const light = new THREE.Vector3(-Math.sin(round) * Math.cos(up), Math.sin(up), -Math.cos(round) * Math.cos(up)).normalize()
  if (o.day) env.sunDirection.copy(light)
  else {
    // The last of the dusk is still behind the towers.
    env.sunDirection.set(-0.5, -0.24, -0.8).normalize()
    env.moonDirection.copy(light)
    env.moonPhase = 1
  }
  env.clouds.cover = 0.34
  env.fog.density = 0.0026
  env.fog.height = 60
  env.fog.base = 0
  env.fog.dust = 0.012
  env.rebuildSky()
  return { fires, put }
}

/** The plain material used for markers. */
export const flat = (color: string) => new SurfaceMaterial({ color, roughness: 0.8 })
