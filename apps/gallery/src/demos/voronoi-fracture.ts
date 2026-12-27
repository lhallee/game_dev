/** Six solids opened up along the cells they were cut into, each in the way its material breaks. */
import { hash01, Order, saturate } from '@gf/core'
import {
  destructionModule,
  type FracturePattern,
  physicsModule,
  type Shape,
  type StructureMaterial,
  type StructurePlan,
  volumeOf,
} from '@gf/physics'
import { type Builder, makeModel, procgenModule } from '@gf/procgen'
import { type Dress, destructionViewModule, type Shards } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { stage } from './lib/fx-stage.ts'

const solid = (shape: Shape, material: StructureMaterial, turn = new THREE.Quaternion()): StructurePlan => ({
  pieces: [
    { shape, position: [0, 0, 0], quaternion: turn.toArray() as [number, number, number, number], volume: volumeOf(shape), material },
  ],
  bonds: [],
})
const hull = (points: number[]): Shape => ({ kind: 'hull', points: new Float32Array(points) })

/** A boulder with flat patches, about as wide as it's tall. */
function boulder(r: number): Shape {
  const points: number[] = []
  const n = 46
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n
    const a = i * 2.39996
    const s = Math.sqrt(1 - y * y)
    const k = r * (0.86 + hash01(i, 3) * 0.26)
    points.push(Math.cos(a) * s * k * 1.08, y * k * 0.92, Math.sin(a) * s * k)
  }
  return hull(points)
}
/** An upright prism, with a point on top if `tip` is given. */
function prism(sides: number, r: number, height: number, tip = 0): Shape {
  const points: number[] = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + 0.2
    const k = r * (0.93 + hash01(i, sides) * 0.14)
    for (const y of [-height / 2, height / 2 - tip * (0.75 + hash01(i, 5) * 0.5)]) points.push(Math.cos(a) * k, y, Math.sin(a) * k)
  }
  if (tip) points.push(r * 0.12, height / 2, 0)
  return hull(points)
}

interface Specimen {
  plan: StructurePlan
  count: number
  again?: number
  /** How it breaks, where its material alone doesn't say. */
  pattern?: FracturePattern
  hit: [number, number, number]
  dress?: Partial<Record<StructureMaterial, Partial<Dress>>>
  /** Half its height. */
  half: number
  turn: number
  /** How far it opens, and when in the cycle. */
  open: number
  phase: number
}

const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0, 0.12))
const specimens: Specimen[] = [
  {
    plan: solid({ kind: 'box', half: [0.6, 0.42, 0.52] }, 'stone', new THREE.Quaternion().setFromEuler(new THREE.Euler(0.26, 0, 0.1))),
    count: 18,
    pattern: 'plates',
    hit: [0.5, 0.3, 0.4],
    half: 0.6,
    turn: 0.5,
    open: 0.6,
    phase: 0.05,
    dress: { stone: { outside: 'slate', inside: 'slate', bevel: 0.02, rough: 0.35 } },
  },
  {
    plan: solid(prism(12, 0.25, 2.1), 'wood', lean),
    count: 26,
    hit: [0, 0.1, 0.2],
    half: 1.08,
    turn: 0,
    open: 0.75,
    phase: 0.3,
    dress: { wood: { outside: 'bark-oak', tints: ['#ffffff'], inside: 'wood', across: 'end-grain', bevel: 0.02, through: 0 } },
  },
  {
    plan: solid(boulder(0.82), 'stone'),
    count: 15,
    again: 5,
    hit: [0.6, 0.5, 0.6],
    half: 0.78,
    turn: 0.4,
    open: 0.62,
    phase: 0.12,
    dress: { stone: { outside: 'rock', inside: 'crystal', bevel: 0.03, rough: 1.25, through: 0 } },
  },
  {
    plan: solid({ kind: 'box', half: [0.62, 0.62, 0.62] }, 'stone'),
    count: 16,
    again: 5,
    hit: [0.62, 0.62, 0.62],
    half: 0.62,
    turn: 0.62,
    open: 0.55,
    phase: 0,
    dress: { stone: { outside: 'marble', tints: ['#ffffff'], bevel: 0.02, inside: 'rock' } },
  },
  {
    plan: solid({ kind: 'box', half: [0.7, 0.92, 0.022] }, 'glass'),
    count: 46,
    hit: [-0.16, 0.24, 0],
    half: 0.92,
    turn: -0.35,
    open: 0.55,
    phase: 0.22,
  },
  {
    plan: solid(prism(6, 0.44, 2, 0.5), 'ice', new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.08))),
    count: 15,
    again: 3,
    hit: [0.3, -0.2, 0.3],
    half: 1,
    turn: 0.3,
    open: 0.6,
    phase: 0.4,
  },
]

function plinth(b: Builder) {
  b.use({ surface: 'cut-stone', tint: '#d9d2c4', bevel: 0.018, wear: 0.75, loose: 0.004 })
  b.box([1.42, 0.16, 1.42], { from: 'base' }).box([1.2, 0.1, 1.2], { at: [0, 0.16, 0], from: 'base', top: [0.92, 0.92] })
  b.box([1.02, 0.36, 1.02], { at: [0, 0.26, 0], from: 'base' })
  b.box([1.16, 0.08, 1.16], { at: [0, 0.62, 0], from: 'base' }).box([1.3, 0.1, 1.3], { at: [0, 0.7, 0], from: 'base' })
}

const CYCLE = 11
/** Whole, cracked, open, and back together. */
function opening(t: number): number {
  const u = t % CYCLE
  const out = saturate((u - 0.5) / 2.6)
  const back = saturate((u - 7.6) / 1.9)
  return (1 - (1 - out) ** 4) * (1 - back * back * (3 - 2 * back))
}

export default demo({
  title: 'Voronoi fracture',
  about:
    'Exact cells cut from solid shapes: layers of slate, splinters of oak, a geode that breaks twice, marble, a pane of glass, and ice. Every cut has a surface of its own.',
  techniques: ['voronoi-fracture'],
  shotAt: 3.1,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule(), physicsModule())
    await stage(ctx, { hour: 16.6, bias: 0.15, figure: false, stones: false, grass: '#5b6b3a', dry: '#8a7d55' })
    await game.use(destructionModule(), destructionViewModule())
    const view = game.service('destructionView')
    const stand = game.service('surfaces')
    const base = makeModel(plinth, { seed: 4 })
    const shown = specimens.map((s, i): { shards: Shards; spec: Specimen; group: THREE.Group } => {
      const shards = view.shards(s.plan, { count: s.count, again: s.again, pattern: s.pattern, at: s.hit, seed: 7 + i, dress: s.dress })
      // An arc around the viewer.
      const a = ((i - (specimens.length - 1) / 2) / specimens.length) * 1.32
      const group = new THREE.Group()
      group.position.set(Math.sin(a) * 11, 0, 10.6 - Math.cos(a) * 11.4)
      group.rotation.y = -a + s.turn
      shards.object.position.y = 0.8 + s.half
      const p = stand.mesh(base)
      p.rotation.y = -s.turn
      group.add(shards.object, p)
      render.add(group)
      return { shards, spec: s, group }
    })
    look([0.35, 2.5, 10.3], [-0.12, 1.72, 0], 46)

    const offset = new THREE.Vector3()
    const turn = new THREE.Quaternion()
    const axis = new THREE.Vector3()
    let t = 0
    game.system('update', Order.update.logic, 'demo:open', (dt) => {
      t += dt
      for (const { shards, spec } of shown) {
        const k = opening(t - spec.phase) * spec.open
        shards.object.position.y = 0.8 + spec.half * (1 + k * 0.62)
        shards.list.forEach((s, i) => {
          // First the large chunks part, then what broke off them.
          offset.subVectors(s.from, shards.middle).multiplyScalar(k)
          offset.x += (s.home.x - s.from.x) * Math.max(0, k - 0.3) * 1.3
          offset.y += (s.home.y - s.from.y) * Math.max(0, k - 0.3) * 1.3
          offset.z += (s.home.z - s.from.z) * Math.max(0, k - 0.3) * 1.3
          axis.set(hash01(i, 1) - 0.5, hash01(i, 2) - 0.5, hash01(i, 3) - 0.5).normalize()
          const sway = Math.sin(t * 0.5 + i) * 0.1 + (hash01(i, 4) - 0.5) * 0.7
          shards.place(i, offset, turn.setFromAxisAngle(axis, sway * k))
        })
      }
    })
  },
})
