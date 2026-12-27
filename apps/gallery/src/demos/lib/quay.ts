/** A small stone quay on a lake, with a crane. A place where heavy things get dropped, swung, and lost overboard. */
import { hash01, smoothstep } from '@gf/core'
import { type Model, makeModel } from '@gf/procgen'
import { noiseAtCpu } from '@gf/render'
import { DRY, GROUND_KINDS, type LandSource, type LandTile } from '@gf/world'

/** Top of the paving, and the edge that drops into the water. The lake's level is 0. */
export const DECK = 1.35
export const EDGE = 9

const wander = (x: number, z: number, size: number, seed: number) =>
  noiseAtCpu(x / size / 4 + seed * 0.173, z / size / 4 + seed * 0.291, 0) * 2 - 1

export function shoreHeight(x: number, z: number): number {
  let h = 1.2 + wander(x, z, 9, 1) * 0.12
  // Deep water along the quay, and a beach on both sides of it.
  const along = smoothstep(9, 15, Math.abs(z + 0.5))
  const edge = EDGE - 1.2 - along * 2.5 + wander(x, z, 14, 3) * 1.6 * along
  h -= smoothstep(edge, edge + 3 + along * 9, x) * 5.4
  // The far shore.
  const far = Math.hypot(x - 60, z)
  h += smoothstep(78, 240, far) * (9 + wander(x, z, 90, 5) * 6)
  h += smoothstep(170, 1400, far) * (120 + wander(x, z, 380, 6) * 90 + Math.abs(wander(x, z, 140, 7)) * 60)
  // The land behind the quay rises gently.
  h += smoothstep(6, -60, x) * (4 + wander(x, z, 40, 4) * 2.5)
  return h
}

const kind = (k: (typeof GROUND_KINDS)[number]) => GROUND_KINDS.indexOf(k)

export const shore: LandSource = {
  frame: null,
  planetRadius: 6_371_000,
  async tile(x, z, size, cells) {
    const n = cells + 1
    const t: LandTile = {
      x,
      z,
      size,
      cells,
      heights: new Float32Array(n * n),
      water: new Float32Array(n * n),
      kinds: new Uint8Array(n * n),
      trees: new Uint8Array(n * n),
      moisture: new Uint8Array(n * n),
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i
        const [wx, wz] = [x + (i / cells) * size, z + (j / cells) * size]
        const h = shoreHeight(wx, wz)
        t.heights[k] = h
        t.water[k] = h < 1 && wx > 0 && wx < 260 && Math.abs(wz) < 260 ? 0 : DRY
        const worn = Math.abs(wz + 0.5) < 9 && wx > -9 && wx < EDGE
        t.kinds[k] = kind(
          h < 0.45 ? (h < -1.5 ? 'mud' : 'pebbles') : worn ? 'dirt' : h > 60 ? 'forest' : wander(wx, wz, 7, 9) > 0.35 ? 'meadow' : 'grass',
        )
        t.trees[k] = h > 3.4 && Math.hypot(wx, wz) > 40 ? 190 : 0
        t.moisture[k] = 120
      }
    return t
  },
  async features() {
    return []
  },
}

/** Paving, and a wall of big blocks down into the water. Its corner at x = 0 and z = 0 is `EDGE` from the drop. */
export const quay = (): Model =>
  makeModel(
    (b) => {
      const [length, from] = [15, -8]
      b.use({ surface: 'cobble', bevel: 0.02, wear: 0.6 }).box([EDGE + 1.4, 0.3, length], {
        at: [(EDGE - 1.4) / 2 - 0.4, DECK - 0.16, from + length / 2],
      })
      b.use({ surface: 'cut-stone', tint: '#d8cfbf', bevel: 0.03, wear: 0.9, loose: 0.012 })
      for (let i = 0; i < 12; i++) {
        const w = length / 12
        const z = from + (i + 0.5) * w
        b.box([0.72, 0.36, w - 0.015], { at: [EDGE - 0.3, DECK - 0.15, z] })
        for (let k = 0; k < 4; k++)
          b.box([0.8, 0.62, w - 0.02], {
            at: [EDGE - 0.44, DECK - 0.64 - k * 0.63, z + (k % 2 ? w / 2 : 0)],
            tint: k > 1 ? '#8f8d78' : '#c4bba9',
          })
      }
      for (const z of [from, from + length])
        for (let k = 0; k < 4; k++)
          for (let i = 0; i < 6; i++) b.box([1.7, 0.62, 0.7], { at: [EDGE - 1.2 - i * 1.72, DECK - 0.64 - k * 0.63, z] })
      // Posts for mooring.
      b.use({ surface: 'wood-dark', bevel: 0.02, wear: 0.9 })
      for (const z of [-6.2, 1.4, 5.8])
        b.log(
          [
            [EDGE - 0.35, DECK - 0.1, z],
            [EDGE - 0.35, DECK + 0.62, z],
          ],
          0.13,
        )
    },
    { seed: 3, lods: false, collide: 'none' },
  )

/** Where the crane's chain hangs from, when it stands at x, z. */
export const TIP = { x: 0, y: 6.7, z: 4.3 }

/** A treadwheel crane reaching toward +Z, standing on the paving. */
export const crane = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'wood-weathered', bevel: 0.018, wear: 0.9, loose: 0.006 })
      b.beam([0, 0, 0], [0, 7.4, 0], 0.36, 0.36)
      b.beam([0, 6.9, -1.5], [0, 7.05, 4.6], 0.24, 0.3)
      b.beam([0, 4.2, 0.1], [0, 6.85, 2.7], 0.2, 0.22)
      b.beam([0, 5.2, -0.1], [0, 6.85, -1.3], 0.16, 0.18)
      for (const [x, z] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        b.beam([0, 0.14, 0], [x * 1.5, 0.14, z * 1.5], 0.26, 0.28)
        b.beam([x * 1.25, 0.2, z * 1.25], [x * 0.12, 1.9, z * 0.12], 0.16, 0.18)
      }
      // The wheel that lifts, on its axle.
      b.group({ at: [0.62, 2.7, 0], turn: [0, Math.PI / 2, 0] }, () => {
        b.use({ surface: 'wood', bevel: 0.01 })
        for (const y of [-0.24, 0.24]) b.ring(1, 0.055, { at: [0, 0, y], turn: [Math.PI / 2, 0, 0], sides: 6 })
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2
          b.box([0.05, 0.02, 0.5], { at: [Math.cos(a) * 1, Math.sin(a) * 1, 0], turn: [0, 0, a] })
        }
        for (let i = 0; i < 4; i++)
          for (const y of [-0.24, 0.24]) b.box([1.98, 0.09, 0.05], { at: [0, 0, y], turn: [0, 0, (i / 4) * Math.PI] })
      })
      b.use({ surface: 'iron', bevel: 0.006 })
      b.beam([-0.3, 2.7, 0], [1, 2.7, 0], 0.09, 0.09)
      for (const y of [4.25, 5.25, 6.85]) b.box([0.42, 0.09, 0.42], { at: [0, y, 0] })
      b.box([0.3, 0.12, 0.34], { at: [0, 7.02, TIP.z] })
      b.ring(0.11, 0.03, { at: [0, TIP.y + 0.12, TIP.z], turn: [Math.PI / 2, 0, 0] })
    },
    { seed: 8, lods: false, collide: 'none' },
  )

/** A stone ball in an iron cage, with a ring on top. The origin is its middle. */
export const wreckingBall = (r: number): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'stone', tint: '#a8a49c', wear: 1, bevel: 0 }).ball(r, {
        crease: 180,
        bump: (a, y) => (hash01(Math.round(a * 4), Math.round(y * 9)) - 0.5) * 0.014,
      })
      b.use({ surface: 'iron', bevel: 0.006, wear: 0.8 })
      for (const a of [0, 1, 2]) b.ring(r * 1.01, 0.035, { turn: [Math.PI / 2, 0, (a / 3) * Math.PI], sides: 5, segments: 30 })
      b.ring(r * 1.01, 0.04, { sides: 5, segments: 30 })
      b.cylinder(0.13, 0.12, { at: [0, r - 0.02, 0] })
      b.ring(0.12, 0.032, { at: [0, r + 0.2, 0], turn: [Math.PI / 2, 0, 0] })
    },
    { seed: 2, lods: false, collide: 'none' },
  )

/** A plank to jump on, 4.4 m long. The origin is its middle. */
export const plank = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'planks', tint: '#d6bd96', bevel: 0.012, wear: 0.9 })
      for (const x of [-0.17, 0.17]) b.box([0.32, 0.075, 4.4], { at: [x, 0, 0] })
      b.use({ surface: 'iron', bevel: 0.004 })
      for (const z of [-2.05, 0, 2.05]) b.box([0.72, 0.02, 0.12], { at: [0, 0.045, z] })
    },
    { seed: 4, lods: false, collide: 'none' },
  )
/** What the plank rocks on. */
export const trestle = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'wood-dark', bevel: 0.014, wear: 0.9 })
      b.log(
        [
          [-0.55, 0.62, 0],
          [0.55, 0.62, 0],
        ],
        0.09,
      )
      for (const x of [-0.42, 0.42]) for (const s of [-1, 1]) b.beam([x, 0, s * 0.42], [x, 0.66, 0], 0.11, 0.11)
    },
    { seed: 5, lods: false, collide: 'none' },
  )

/** A post with an arm toward -Z that a sign hangs from, and a hook on the other side. */
export const gallows = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'wood-weathered', bevel: 0.014, wear: 0.9, loose: 0.005 })
      b.beam([0, -0.2, 0], [0, 3.5, 0], 0.17, 0.17)
      b.beam([0, 3.2, 0.7], [0, 3.2, -1.45], 0.12, 0.13)
      b.beam([0, 2.5, -0.05], [0, 3.16, -0.72], 0.09, 0.1)
      b.box([0.26, 0.08, 0.26], { at: [0, 3.52, 0], top: [0.5, 0.5] })
      b.use({ surface: 'iron', bevel: 0.003 })
      for (const z of [-0.42, -1.18, 0.6]) b.ring(0.045, 0.011, { at: [0, 3.1, z], turn: [Math.PI / 2, 0, 0] })
    },
    { seed: 6, lods: false, collide: 'none' },
  )
/** A painted board, hung by two eyes in its top edge. The origin is its middle, and it faces along X. */
export const signBoard = (): Model =>
  makeModel(
    (b) => {
      const face = (f: () => void) => b.group({ turn: [0, Math.PI / 2, 0] }, f)
      face(() => {
        b.use({ surface: 'planks', tint: '#7c3b2c', bevel: 0.01, wear: 1 }).box([0.98, 0.6, 0.05])
        b.use({ surface: 'wood', tint: '#d9b25f', bevel: 0.006 })
        for (const y of [-0.28, 0.28]) b.box([1.02, 0.05, 0.075], { at: [0, y, 0] })
        for (const x of [-0.49, 0.49]) b.box([0.05, 0.6, 0.075], { at: [x, 0, 0] })
        // An anchor, on both sides.
        for (const s of [-1, 1]) {
          const z = s * 0.032
          b.box([0.035, 0.34, 0.02], { at: [0, -0.01, z] }).box([0.2, 0.034, 0.02], { at: [0, 0.1, z] })
          b.ring(0.036, 0.012, { at: [0, 0.19, z], turn: [Math.PI / 2, 0, 0] })
          for (let i = 0; i < 9; i++) {
            const a = Math.PI + ((i + 0.5) / 9) * Math.PI
            b.box([0.062, 0.034, 0.02], { at: [Math.cos(a) * 0.15, -0.03 + Math.sin(a) * 0.14, z], turn: [0, 0, a + Math.PI / 2] })
          }
        }
        b.use({ surface: 'iron', bevel: 0.003 })
        for (const x of [-0.38, 0.38]) b.ring(0.035, 0.009, { at: [x, 0.34, 0], turn: [Math.PI / 2, 0, 0] })
      })
    },
    { seed: 7, lods: false, collide: 'none' },
  )

/** The bed of a wagon. The origin is at the height of its axles. */
export const wagonBed = (): Model =>
  makeModel(
    (b) => {
      b.use({ surface: 'planks', tint: '#c9ab80', bevel: 0.01, wear: 0.9 })
      for (let i = 0; i < 5; i++) b.box([0.235, 0.05, 2.3], { at: [(i - 2) * 0.24, 0.2, 0] })
      b.use({ surface: 'wood-weathered' })
      for (const x of [-0.6, 0.6]) {
        b.box([0.06, 0.34, 2.36], { at: [x, 0.42, 0] })
        for (const z of [-1, 0, 1]) b.box([0.07, 0.5, 0.08], { at: [x * 1.06, 0.36, z] })
      }
      for (const z of [-1.16, 1.16]) b.box([1.2, 0.34, 0.05], { at: [0, 0.42, z] })
      for (const z of [-0.78, 0.78]) b.box([1.36, 0.14, 0.14], { at: [0, 0.02, z] }).box([0.2, 0.14, 0.16], { at: [0, 0.12, z] })
      b.beam([0, 0.05, -1.1], [0, 0.32, -2.5], 0.09, 0.09)
    },
    { seed: 9, lods: false, collide: 'none' },
  )
