import { makeModel, type PropOptions, procgenModule, props, type V2, type V3, type Weapon, type WeaponOptions, weapons } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { showroom } from './lib/showroom.ts'

const q = new URLSearchParams(location.search)
/** The face of the back wall, and half the width of the room. */
const BACK = -4.2
const SIDE = 4.25
const { PI } = Math

/** How far a weapon reaches below the grip. */
const foot = (w: Weapon) => {
  w.geometry.computeBoundingBox()
  return -(w.geometry.boundingBox as THREE.Box3).min.y
}

/** Both halves of the room hold the same kinds of things, in different styles. */
interface Pair {
  type: string
  /** Left, then right. */
  styles: [string, string]
  /** Distance from the middle of the bay, toward the outside. */
  x: number
  y: number
  /** How far it leans from upright, toward the outside. */
  turn?: number
  z?: number
  o?: Partial<WeaponOptions>
}
const bay: Pair[] = [
  { type: 'greataxe', styles: ['double', 'moon'], x: 0.42, y: 2.72, turn: 0.72, o: { length: 1.35 } },
  { type: 'greataxe', styles: ['bearded', 'double'], x: -0.42, y: 2.72, turn: -0.72, z: 0.04, o: { length: 1.35 } },
  { type: 'shield', styles: ['heater', 'round'], x: 0, y: 3.2, z: 0.12 },
  { type: 'sword', styles: ['straight', 'broad'], x: -0.5, y: 2.36, turn: PI / 2, o: { length: 1.15 } },
  { type: 'sword', styles: ['curved', 'falchion'], x: -0.48, y: 2.1, turn: PI / 2 },
  { type: 'sword', styles: ['leaf', 'hooked'], x: -0.44, y: 1.86, turn: PI / 2 },
  { type: 'sword', styles: ['rapier', 'jagged'], x: -0.48, y: 1.6, turn: PI / 2 },
  { type: 'axe', styles: ['bearded', 'crescent'], x: -0.92, y: 1.0 },
  { type: 'hammer', styles: ['square', 'war'], x: -0.55, y: 0.9, o: { length: 0.72 } },
  { type: 'mace', styles: ['flanged', 'studded'], x: -0.2, y: 0.98 },
  { type: 'axe', styles: ['double', 'hatchet'], x: 0.14, y: 0.98 },
  { type: 'hammer', styles: ['maul', 'rune'], x: 0.54, y: 0.9, o: { length: 0.76 } },
  { type: 'mace', styles: ['club', 'flanged'], x: 0.92, y: 0.98 },
]
const poles: [string, string][][] = [
  [
    ['spear', 'leaf'],
    ['polearm', 'halberd'],
    ['staff', 'crescent'],
    ['spear', 'winged'],
    ['scythe', 'reaper'],
    ['staff', 'gnarled'],
    ['staff', 'orb'],
  ],
  [
    ['spear', 'trident'],
    ['polearm', 'glaive'],
    ['staff', 'crook'],
    ['spear', 'barbed'],
    ['scythe', 'farm'],
    ['staff', 'rings'],
    ['staff', 'bloom'],
  ],
]

export default demo({
  title: 'Weapons',
  about:
    'An armory made from fourteen kinds of weapon in nearly seventy styles. Each takes a length, metal, ornament, wear, and seed, and marks its grip and blade for trails and hits. Add &seed=2 for another set.',
  techniques: ['pbr-textures', 'emissive-bloom', 'anisotropic-reflections'],
  shotAt: 0.6,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule())
    await game.use(vfxModule())
    const { put, light, lamp, burn } = showroom(ctx)
    const { environment: env } = render
    const set = Number(q.get('seed') ?? 1)
    const pegs: V3[] = []

    // --- on the walls ---
    let n = 0
    const hang = (type: string, style: string, at: V3, turn: number, side: -1 | 1, o: Partial<WeaponOptions> = {}) => {
      const w = weapons.make({ type, style, seed: set * 100 + n++, ...o })
      const face = type === 'shield'
      // Shields face out. Everything else shows its profile, cutting edge toward the outside.
      const object = put(w, at[0], at[2], { y: at[1], yaw: face ? PI : (-side * PI) / 2, tilt: face ? undefined : [-turn, 0] })
      return { w, object }
    }
    for (const side of [-1, 1] as const)
      for (const { type, styles, x, y, turn = 0, z = 0, o } of bay) {
        const at: V3 = [side * (2.56 + x), y, BACK + 0.17 + z]
        hang(type, styles[side < 0 ? 0 : 1], at, turn, side, o)
        if (type === 'sword') for (const d of [0.16, 0.62]) pegs.push([at[0] + side * d, y - 0.035, BACK + 0.06])
        else if (type !== 'shield' && type !== 'greataxe') for (const d of [-0.035, 0.035]) pegs.push([at[0] + d, y + 0.3, BACK + 0.06])
      }
    for (const side of [-1, 1] as const) {
      hang('bow', side < 0 ? 'recurve' : 'horn', [side * 1.17, 2.25, BACK + 0.36], 0, side, { length: 1.5 })
      poles[side < 0 ? 0 : 1].forEach(([type, style], i) => {
        const w = weapons.make({ type, style, seed: set * 100 + 50 + i + side * 3 })
        put(w, side * (SIDE - 0.2 - 0.015 * i), BACK + 0.42 + i * 0.4, { y: 0.1 + foot(w), yaw: (-side * PI) / 2 })
      })
    }

    // --- the sword everyone came to see ---
    const hero = weapons.make({
      type: 'greatsword',
      style: q.get('hero') ?? 'crystal',
      seed: set + 5,
      length: 1.62,
      ornament: 1,
      wear: 0.05,
      magic: '#66d4ff',
      trim: 'gold',
    })
    const plinth = 0.78
    put(hero, 0, BACK - 0.02, { y: plinth - 0.1 + hero.tip[1], yaw: PI / 2, tilt: [PI, 0] })
    lamp(new THREE.Vector3(0, plinth + 0.75, BACK + 0.42), '#66cfff', 2.4, { reach: 4.5, glow: 0.6 })

    // --- the room ---
    const [half, spring] = [0.8, 2.35]
    const arch = Array.from({ length: 19 }, (_, i): V2 => [-Math.cos((i / 18) * PI) * half, spring + Math.sin((i / 18) * PI) * half])
    const HIGH = 4.75
    const room = makeModel(
      (b) => {
        b.use({ surface: 'cut-stone', bevel: 0.01, even: true })
        // Three slabs of wall, the middle one with an arched niche.
        for (const s of [-1, 1]) b.box([SIDE - 0.9, HIGH, 0.9], { at: [s * (0.9 + (SIDE - 0.9) / 2), HIGH / 2, BACK - 0.45] })
        // The arch is cut in from below, so the outline runs around it.
        const crown = spring + half + 0.12
        b.extrude([[0.9, 0], [0.9, crown], [-0.9, crown], [-0.9, 0], [-half, 0], ...arch, [half, 0]], 0.9, {
          at: [0, 0, BACK - 0.45],
          crease: 30,
        })
        b.box([1.8, HIGH - crown, 0.9], { at: [0, (HIGH + crown) / 2, BACK - 0.45] })
        b.box([2, HIGH, 0.3], { at: [0, HIGH / 2, BACK - 0.95], tint: '#8d93a8' })
        for (const s of [-1, 1]) b.box([0.5, HIGH, 9.4], { at: [s * (SIDE + 0.25), HIGH / 2, BACK + 4.6] })
        // Arch stones.
        b.use({ even: false, bevel: 0.018, tint: '#e9e2d4' })
        const stones = 11
        for (let i = 0; i < stones; i++) {
          const a = ((i + 0.5) / stones) * PI
          const key = i === (stones - 1) / 2
          const [r, w] = [half + 0.13, (PI * (half + 0.13)) / stones - 0.012]
          b.box([w, key ? 0.36 : 0.27, key ? 0.24 : 0.17], {
            at: [Math.cos(a) * (r + (key ? 0.03 : 0)), spring + Math.sin(a) * (r + (key ? 0.03 : 0)), BACK + 0.02],
            turn: [0, 0, a - PI / 2],
            top: [1.16, 1],
          })
        }
        for (const s of [-1, 1]) {
          for (let i = 0; i < 6; i++)
            b.box([0.27, spring / 6 - 0.012, 0.16], { at: [s * (half + 0.13), ((i + 0.5) * spring) / 6, BACK + 0.02] })
          // Columns carry the roof beams.
          b.lathe(
            [
              [0.25, 0],
              [0.25, 0.12],
              [0.2, 0.16],
              [0.22, 0.2],
              [0.2, 0.26],
              [0.155, 0.32],
              [0.15, 3.7],
              [0.17, 3.74],
              [0.155, 3.8],
              [0.22, 4.02],
              [0.22, 4.08],
            ],
            { at: [s * 1.17, 0, BACK + 0.12], segments: 24, crease: 40 },
          )
          b.box([0.52, 0.14, 0.52], { at: [s * 1.17, 4.15, BACK + 0.12] })
          b.box([0.56, 0.1, 0.56], { at: [s * 1.17, 0.02, BACK + 0.12] })
        }
        // A skirting course and a ledge under the roof.
        for (const s of [-1, 1]) {
          b.box([SIDE - 1.4, 0.3, 0.1], { at: [s * ((SIDE + 1.45) / 2), 0.15, BACK + 0.03] })
          b.box([SIDE - 1.4, 0.16, 0.2], { at: [s * ((SIDE + 1.45) / 2), 4.0, BACK + 0.06], top: [1, 0.55], turn: [PI, 0, 0] })
        }

        // Pale cloth behind the weapons, so their outlines read.
        for (const s of [-1, 1]) {
          const [w, low, high] = [2.42, 0.62, 3.72]
          b.box([w, high - low, 0.05], { at: [s * 2.56, (low + high) / 2, BACK + 0.03], surface: 'linen', tint: '#aebcc2' })
          b.use({ surface: 'wood-dark', tint: '#8f7056', bevel: 0.012, even: false })
          for (const y of [low, high]) b.box([w + 0.16, 0.13, 0.11], { at: [s * 2.56, y, BACK + 0.06] })
          for (const e of [-1, 1])
            b.box([0.13, high - low + 0.13, 0.12], { at: [s * 2.56 + e * (w / 2 + 0.02), (low + high) / 2, BACK + 0.06], grain: 'y' })
          for (const e of [-1, 1])
            for (const y of [low, high])
              b.stud([s * 2.56 + e * (w / 2 + 0.02), y, BACK + 0.12], [0, 0, 1], 0.03, { surface: 'iron', tint: '#ffffff' })
          // Racks for the long weapons.
          for (const y of [0.22, 1.05]) {
            b.box([0.12, 0.09, 3], { at: [s * (SIDE - 0.1), y, BACK + 1.62] })
            for (let i = 0; i <= 7; i++) b.box([0.2, 0.05, 0.05], { at: [s * (SIDE - 0.2), y, BACK + 0.22 + i * 0.4] })
          }
        }
        for (const s of [-1, 1])
          b.chain(
            [
              [s * 2.75, 4.24, BACK + 1.7],
              [s * 2.75, 4.03, BACK + 1.7],
            ],
            0.004,
            { surface: 'iron', tint: '#ffffff' },
          )
        for (const p of pegs) b.cylinder(0.011, 0.13, { surface: 'iron', tint: '#ffffff', at: p, turn: [PI / 2, 0, 0] })

        // Roof beams, and a square opening for the moon.
        b.use({ surface: 'wood-dark', tint: '#a58468', bevel: 0.02 })
        for (const x of [-3.4, -1.17, 1.17, 3.4]) b.box([0.3, 0.36, 9.4], { at: [x, 4.4, BACK + 4.6] })
        b.use({ surface: 'planks', tint: '#8a725c', bevel: 0 })
        const [l, r, n0, f] = [-0.55, 0.95, -0.75, -2.35]
        b.box([SIDE + l + 0.5, 0.12, 9.6], { at: [(l - SIDE - 0.5) / 2, 4.64, BACK + 4.6] })
        b.box([SIDE - r + 0.5, 0.12, 9.6], { at: [(r + SIDE + 0.5) / 2, 4.64, BACK + 4.6] })
        b.box([r - l, 0.12, f - BACK + 1], { at: [(l + r) / 2, 4.64, (f + BACK - 1) / 2] })
        b.box([r - l, 0.12, 5.4 - n0], { at: [(l + r) / 2, 4.64, (n0 + 5.4) / 2] })

        // The plinth: three steps and a drum.
        b.use({ surface: 'marble', tint: '#dfe3ee', bevel: 0.014 })
        const drum: V2[] = [
          [0.66, 0],
          [0.66, 0.13],
          [0.52, 0.14],
          [0.52, 0.27],
          [0.4, 0.28],
          [0.36, 0.34],
          [0.33, 0.62],
          [0.4, 0.68],
          [0.4, plinth],
        ]
        b.lathe(drum, { at: [0, 0, BACK - 0.02], segments: 40, crease: 30 })
        b.box([1.7, 0.1, 1], { at: [0, -0.05, BACK - 0.5], tint: '#4a4e5e' })
        // Floor tiles, light and dark.
        for (let i = 0; i < 12; i++)
          for (let j = 0; j < 13; j++)
            b.box([0.715, 0.1, 0.715], {
              at: [(i - 5.5) * 0.72, -0.05, BACK + 0.36 + j * 0.72],
              tint: (i + j) % 2 ? '#8b8fa0' : '#4a4e5e',
              bevel: 0.006,
              turn: ((i * 7 + j * 3) % 4) * (PI / 2),
            })
      },
      { seed: 4, collide: 'none', lods: false },
    )
    put(room, 0, 0, { lods: false })

    // --- things standing about ---
    const thing = (name: string, x: number, z: number, o: PropOptions & { yaw?: number; y?: number; tilt?: [number, number] } = {}) => {
      const { yaw = 0, y = 0, tilt, ...rest } = o
      const model = props.make(name, { seed: set * 10 + Math.round(Math.abs(x * 7 + z * 13)), ...rest })
      return { model, object: put(model, x, z, { yaw, y, tilt }) }
    }
    for (const s of [-1, 1]) {
      const fire = thing('brazier', s * 1.62, BACK + 1.35, { variant: 'iron', yaw: s * 0.6 })
      light(fire.model, fire.object, { gain: 0.75, reach: 9, glow: 0.35, flicker: 1 })
      burn(fire.model, fire.object)
      const hung = thing('lantern', s * 2.75, BACK + 1.7, { variant: 'hanging', y: 4.05 })
      light(hung.model, hung.object, { gain: 1.7, reach: 6, glow: 0.3, below: 0.4 })
      thing('banner', s * (SIDE - 0.02), BACK + 4.1, { variant: 'wall', y: 3.9, yaw: (s * PI) / 2, color: s < 0 ? '#7c2f35' : '#2f4a72' })
    }
    thing('rug', 0, -0.75, { length: 4.6, yaw: PI / 2, y: 0.003, color: '#7d2f36' })
    const [tx, tz, turn] = [-2.2, -0.95, 0.32]
    thing('table', tx, tz, { variant: 'trestle', yaw: turn })
    const onTable = (x: number, z: number): [number, number] => [
      tx + x * Math.cos(turn) + z * Math.sin(turn),
      tz - x * Math.sin(turn) + z * Math.cos(turn),
    ]
    for (const [i, [type, style, x]] of (
      [
        ['dagger', 'ritual', -0.62],
        ['dagger', 'leaf', -0.36],
        ['dagger', 'curved', -0.1],
        ['wand', 'turned', 0.14],
        ['dagger', 'needle', 0.36],
      ] as const
    ).entries()) {
      const w = weapons.make({ type, style, seed: set * 100 + 80 + i })
      const [px, pz] = onTable(x, 0.12)
      put(w, px, pz, { y: 0.815, yaw: turn - PI / 2 + (i - 2) * 0.05, tilt: [0, PI / 2] })
    }
    const candle = thing('candles', ...onTable(0.72, -0.12), { variant: 'cluster', y: 0.79 })
    light(candle.model, candle.object, { gain: 1.2, reach: 4, glow: 0.4, flicker: 0.7 })
    // A barrel of cheap ones.
    const [bx, bz] = [2.35, -0.85]
    thing('barrel', bx, bz, { variant: 'open' })
    for (const [i, [type, style]] of (
      [
        ['sword', 'broad'],
        ['spear', 'leaf'],
        ['sword', 'straight'],
        ['sword', 'falchion'],
        ['greatsword', 'wave'],
      ] as const
    ).entries()) {
      const w = weapons.make({
        type,
        style,
        seed: set * 100 + 90 + i,
        ornament: 0.1,
        wear: 0.7,
        length: type === 'spear' ? 1.7 : undefined,
      })
      const a = i * 1.26 + 0.4
      const down = type !== 'spear'
      put(w, bx + Math.cos(a) * 0.13, bz + Math.sin(a) * 0.13, {
        y: down ? 0.12 + w.tip[1] : 0.12 + foot(w),
        yaw: a,
        tilt: [down ? PI + 0.1 : 0.1, 0.06],
      })
    }
    thing('chest', 3.35, 0.55, { variant: 'treasure', yaw: PI + 0.75 })

    env.setTimeOfDay(23)
    env.moonDirection.set(0.05, 0.86, 0.5).normalize()
    env.moonPhase = 1
    env.clouds.cover = 0.1
    env.fog.dust = 0.05
    env.exposureBias = -0.25
    env.rebuildSky()
    render.skyLightGain = 0.4
    look([0.4, 1.72, 2.7], [0, 1.88, BACK], 47)
  },
})
