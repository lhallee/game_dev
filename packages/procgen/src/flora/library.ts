/** The built-in plants. Everything here is data: copy an entry to make your own. */
import { defineFoliage, foliageIsBuiltIn } from './atlas.ts'
import type { BarkLook, LeafLook } from './look.ts'
import * as P from './paint.ts'
import { defineSpecies, type PlantUse } from './species.ts'

// --- paintings. The first page holds tree foliage, the second small plants. ---
defineFoliage('oval', P.leafCluster('oval'))
defineFoliage('oak', P.leafCluster('oak', { size: [0.26, 0.38], leaves: 80 }))
defineFoliage('maple', P.leafCluster('maple', { size: [0.24, 0.34], leaves: 78 }))
defineFoliage('ivy', P.leafCluster('heart', { size: [0.22, 0.32], leaves: 80 }))
defineFoliage('birch', P.leafCluster('birch', { size: [0.15, 0.23], leaves: 130, sprigs: 17 }))
defineFoliage('chestnut', P.leafCluster('chestnut', { size: [0.34, 0.5], leaves: 66 }))
defineFoliage('waxy', P.leafCluster('waxy', { size: [0.34, 0.5], leaves: 62, droop: 0.2 }))
defineFoliage('lance', P.leafCluster('lance', { size: [0.32, 0.5], leaves: 92, droop: 0.8, width: 1.2 }))
defineFoliage('pinnate', P.pinnateCluster())
defineFoliage('birch-strand', P.strand({ shape: 'birch', length: 0.15, leaves: 44, strands: 6 }))
defineFoliage('twigs', P.twigCluster())
defineFoliage('needle-spray', P.needleSpray({ needles: 24, length: 0.12, shoots: 13, droop: 0.35 }))
defineFoliage('needle-tuft', P.needleTuft())
defineFoliage('scale-spray', P.scaleSpray())
defineFoliage('soft-spray', P.needleSpray({ needles: 26, length: 0.095, shoots: 14, droop: 0.6 }))
defineFoliage('willow', P.strand())

defineFoliage('fern', P.fernFrond())
defineFoliage('tuft', P.grassTuft())
defineFoliage('reeds', P.reeds({ kind: 'plume' }))
defineFoliage('cattail', P.reeds({ kind: 'cattail', width: 0.07, blades: 20 }))
defineFoliage('daisy', P.flowers('daisy'))
defineFoliage('poppy', P.flowers('poppy'))
defineFoliage('bell', P.flowers('bell'))
defineFoliage('spike', P.flowers('spike'))
defineFoliage('plume', P.flowers('plume', { stems: 4 }))
defineFoliage('umbel', P.flowers('umbel'))
defineFoliage('star', P.flowers('star'))
defineFoliage('ball', P.flowers('ball'))
defineFoliage('grain', P.grain())
defineFoliage('maize', P.maize())
defineFoliage('rosette', P.rosette('oval'))
defineFoliage('litter', P.litter(['oak', 'maple', 'oval', 'birch']))
defineFoliage('scrub', P.scrub())

defineFoliage('cup', P.flowers('cup'))
defineFoliage('blossom', P.blossomCluster())
defineFoliage('cabbage', P.cabbage())
defineFoliage('beard', P.beard())
defineFoliage('berries', P.leafCluster('waxy', { size: [0.22, 0.34], leaves: 84, berries: 5 }))
defineFoliage('heather', P.scrub({ stems: 48, size: 0.062, bloom: 0.26, fan: 0.6 }))
defineFoliage('banana', P.frond({ pairs: 15, shape: 'waxy', length: 0.62, width: 1.5, angle: 1.25 }))
defineFoliage('rushes', P.reeds())
defineFoliage('rhododendron', P.leafCluster('waxy', { size: [0.3, 0.44], leaves: 60, berries: 9 }))
defineFoliage('frond', P.frond({ pairs: 34, width: 0.34, angle: 0.82, length: 0.78 }))
defineFoliage('hosta', P.broadMound('heart'))
defineFoliage('litter-gold', P.litter(['birch', 'heart', 'oval'], { leaves: 36, size: [0.12, 0.22] }))
defineFoliage('small-berries', P.leafCluster('oval', { size: [0.1, 0.16], leaves: 260, sprigs: 20, berries: 2 }))
foliageIsBuiltIn()

// --- shared pieces ---
const bark = {
  oak: { style: 'ridged', dark: '#352b24', light: '#93826c', moss: 0.35, scale: 1.1 },
  elm: { style: 'ridged', dark: '#3a322b', light: '#9a8b78', moss: 0.2, scale: 0.9 },
  maple: { style: 'flaky', dark: '#4a4038', light: '#9c8f7d', moss: 0.2, scale: 1 },
  beech: { style: 'smooth', dark: '#57544d', light: '#9a968b', moss: 0.35, scale: 1.4 },
  chestnut: { style: 'ridged', dark: '#41352b', light: '#a08c74', moss: 0.2, scale: 1.2 },
  birch: { style: 'birch', dark: '#2a2523', light: '#ece6d8', relief: 0.35, scale: 0.9 },
  aspen: { style: 'birch', dark: '#3d3d34', light: '#cfd0b8', relief: 0.3, scale: 1.1 },
  pine: { style: 'plates', dark: '#3a2a22', light: '#a87f5f', scale: 1 },
  spruce: { style: 'flaky', dark: '#41352e', light: '#8d7a68', moss: 0.15, scale: 0.8 },
  hemlock: { style: 'ridged', dark: '#3c2e28', light: '#8a7060', moss: 0.35, scale: 0.8 },
  cedar: { style: 'fibrous', dark: '#4c3329', light: '#a8826a', scale: 0.9 },
  cherry: { style: 'smooth', dark: '#4a332e', light: '#8f6b60', scale: 0.8 },
  gray: { style: 'smooth', dark: '#4a4741', light: '#928e83', moss: 0.2, scale: 1 },
  dead: { style: 'fibrous', dark: '#5d564e', light: '#b8aea0', relief: 0.8, scale: 1 },
} satisfies Record<string, BarkLook & { scale: number }>

const spanishMoss: LeafLook = { shade: '#4a5a4c', base: '#8a9a84', light: '#c6cfb8', glow: 0.6 }

const softwood = (hits: number, wood: number): PlantUse => ({ hits, wood, burn: 70, catches: 0.6 })
const hardwood = (hits: number, wood: number): PlantUse => ({ hits, wood, burn: 120, catches: 0.3 })

const green: LeafLook = {
  shade: '#264a34',
  base: '#53803a',
  light: '#b2c95a',
  vary: { shade: '#2e5436', base: '#668d38', light: '#c9d166' },
  glow: 0.55,
}
const spring = (l: LeafLook): LeafLook => ({
  ...l,
  shade: '#3a6b3c',
  base: '#7fae48',
  light: '#d3e27c',
  vary: { shade: '#447543', base: '#93b84e', light: '#e2e88a' },
  glow: 0.75,
})
const gold: LeafLook = {
  shade: '#7a4d1c',
  base: '#cf9626',
  light: '#f6da62',
  vary: { shade: '#6d5a22', base: '#b79c30', light: '#e6e077' },
  glow: 0.8,
  leaves: 0.85,
}
const flame: LeafLook = {
  shade: '#7a2322',
  base: '#c8401f',
  light: '#f58a34',
  vary: { shade: '#8f4a17', base: '#e08c22', light: '#fbd354' },
  glow: 0.8,
  leaves: 0.88,
}
const russet: LeafLook = {
  shade: '#5a321d',
  base: '#a65f2a',
  light: '#dd9f50',
  vary: { shade: '#5d4a22', base: '#a8842e', light: '#dcc35c' },
  glow: 0.6,
  leaves: 0.88,
}

// --- temperate broadleaf ---
export const oak = defineSpecies({
  name: 'oak',
  group: 'broadleaf',
  height: [13, 18],
  girth: 0.036,
  form: {
    kind: 'tree',
    trunk: { wander: 0.03, leader: 0.22, flare: 0.85, buttress: 0.3, roots: 6 },
    crown: { shape: 'ball', base: 0.24, width: 1.12, puffs: 46, puff: 0.105, lumps: 0.6, flat: 0.78 },
    branch: { rise: 0.18, twist: 0.95, direct: 0.28, tip: 0.03 },
  },
  bark: bark.oak,
  leaf: { foliage: 'oak' },
  seasons: { summer: green, spring: spring(green), autumn: russet },
  wind: { lean: 0.6, sway: 0.8 },
  use: hardwood(9, 16),
})
export const maple = defineSpecies({
  name: 'maple',
  group: 'broadleaf',
  height: [12, 17],
  girth: 0.026,
  form: {
    kind: 'tree',
    trunk: { wander: 0.02, leader: 0.55, flare: 0.7 },
    crown: { shape: 'egg', base: 0.2, width: 0.78, puffs: 44, puff: 0.092, lumps: 0.42 },
    branch: { rise: 0.5, twist: 0.45, direct: 0.5 },
  },
  bark: bark.maple,
  leaf: { foliage: 'maple' },
  seasons: { summer: { ...green, base: '#4c7f3a' }, spring: spring(green), autumn: flame },
  use: hardwood(7, 12),
})
export const beech = defineSpecies({
  name: 'beech',
  group: 'broadleaf',
  height: [15, 21],
  girth: 0.026,
  form: {
    kind: 'tree',
    trunk: { wander: 0.015, leader: 0.62, flare: 0.8, buttress: 0.22 },
    crown: { shape: 'tall', base: 0.24, width: 0.66, puffs: 48, puff: 0.082, lumps: 0.45, flat: 0.62 },
    branch: { rise: 0.42, twist: 0.4, direct: 0.5 },
  },
  bark: bark.beech,
  leaf: { foliage: 'oval' },
  seasons: {
    summer: {
      shade: '#244c3a',
      base: '#4a7f3e',
      light: '#a9c95f',
      vary: { shade: '#2b563c', base: '#5c8f46', light: '#c0d468' },
      glow: 0.65,
    },
    spring: spring(green),
    autumn: {
      shade: '#6b3518',
      base: '#c1702a',
      light: '#f0b45a',
      vary: { shade: '#74451a', base: '#cf9034', light: '#f3cf70' },
      glow: 0.8,
      leaves: 0.9,
    },
  },
  use: hardwood(8, 15),
})
export const chestnut = defineSpecies({
  name: 'chestnut',
  group: 'broadleaf',
  height: [17, 25],
  girth: 0.034,
  form: {
    kind: 'tree',
    trunk: { wander: 0.02, leader: 0.42, flare: 0.9, buttress: 0.3, roots: 6 },
    crown: { shape: 'ball', base: 0.26, width: 0.86, puffs: 50, puff: 0.09, lumps: 0.5 },
    branch: { rise: 0.35, twist: 0.65, direct: 0.36, tip: 0.03 },
  },
  bark: bark.chestnut,
  leaf: { foliage: 'chestnut' },
  seasons: {
    summer: { ...green, shade: '#234e30', base: '#54883a', light: '#bcd064' },
    spring: { ...spring(green), accent: '#f3ecc4' },
    autumn: gold,
  },
  wind: { lean: 0.6 },
  use: hardwood(11, 24),
})
export const elm = defineSpecies({
  name: 'elm',
  group: 'broadleaf',
  height: [18, 26],
  girth: 0.026,
  form: {
    kind: 'tree',
    trunk: { wander: 0.015, leader: 0.12, flare: 0.9 },
    crown: { shape: 'vase', base: 0.36, width: 0.86, puffs: 48, puff: 0.08, lumps: 0.5, flat: 0.66 },
    branch: { rise: 0.75, twist: 0.35, direct: 0.55 },
  },
  bark: bark.elm,
  leaf: { foliage: 'oval' },
  seasons: { summer: green, spring: spring(green), autumn: gold },
  wind: { lean: 0.8, sway: 1.2 },
  use: hardwood(9, 18),
})
export const linden = defineSpecies({
  ...maple,
  name: 'linden',
  height: [14, 20],
  form: {
    kind: 'tree',
    trunk: { wander: 0.015, leader: 0.6, flare: 0.8 },
    crown: { shape: 'egg', base: 0.18, width: 0.64, puffs: 46, puff: 0.086, lumps: 0.3 },
    branch: { rise: 0.35, twist: 0.35, direct: 0.55 },
  },
  bark: bark.elm,
  leaf: { foliage: 'ivy' },
  seasons: { summer: { ...green, base: '#56893a' }, spring: spring(green), autumn: gold },
})

// --- birch and aspen ---
export const birch = defineSpecies({
  name: 'birch',
  group: 'birch',
  height: [10, 15],
  girth: 0.013,
  form: {
    kind: 'tree',
    trunk: { wander: 0.03, lean: 0.05, leader: 0.88, flare: 0.5, buttress: 0.12, roots: 4 },
    crown: { shape: 'tall', base: 0.28, width: 0.42, puffs: 40, puff: 0.06, lumps: 0.75, flat: 0.9 },
    branch: { rise: 0.45, twist: 0.4, direct: 0.8, tip: 0.012 },
  },
  bark: bark.birch,
  leaf: { foliage: 'birch', density: 40, size: 0.62, loose: 0.42 },
  seasons: {
    summer: {
      shade: '#33623a',
      base: '#6c9f42',
      light: '#c6d968',
      vary: { shade: '#3b6a3e', base: '#7caa45', light: '#d6e07a' },
      glow: 0.75,
    },
    spring: { ...spring(green), leaves: 0.7 },
    autumn: { ...gold, base: '#dca828', light: '#fbe26a', leaves: 0.75 },
  },
  hanging: { foliage: 'birch-strand', count: 2.4, length: 0.1, width: 0.8, clear: 2.2 },
  wind: { lean: 1.5, sway: 1.5, flutter: 1.4 },
  use: hardwood(4, 6),
})
export const aspen = defineSpecies({
  ...birch,
  name: 'aspen',
  height: [12, 18],
  form: {
    kind: 'tree',
    trunk: { wander: 0.015, leader: 0.92, flare: 0.4, buttress: 0.1, roots: 3 },
    crown: { shape: 'egg', base: 0.42, width: 0.34, puffs: 34, puff: 0.056, lumps: 0.5 },
    branch: { rise: 0.5, twist: 0.3, direct: 0.9, tip: 0.012 },
  },
  bark: bark.aspen,
  leaf: { foliage: 'birch', density: 46, size: 0.6, loose: 0.36 },
  hanging: undefined,
  seasons: {
    ...birch.seasons,
    autumn: { ...gold, shade: '#8a5a18', base: '#e5a821', light: '#ffe05e', vary: { shade: '#96531a', base: '#e08f24', light: '#fbc94e' } },
  },
  wind: { lean: 1.3, sway: 1.2, flutter: 2.2 },
})

// --- conifers ---
const needles = (shade: string, base: string, light: string, vary?: LeafLook['vary']): LeafLook => ({
  shade,
  base,
  light,
  vary,
  glow: 0.25,
})
export const whitePine = defineSpecies({
  name: 'white pine',
  group: 'conifer',
  height: [20, 32],
  girth: 0.019,
  form: {
    kind: 'conifer',
    shape: [
      [0, 0.72],
      [0.18, 1],
      [0.45, 0.86],
      [0.7, 0.62],
      [0.9, 0.34],
      [1, 0.05],
    ],
    base: 0.26,
    width: 0.44,
    spacing: 0.052,
    perTier: 5,
    angle: [0.02, 0.5],
    droop: 0.12,
    lift: 0.5,
    fan: 0.3,
    fold: 0.18,
    ragged: 0.42,
    gaps: 0.18,
    clumps: 5,
    hang: -0.25,
    spray: 'needle-tuft',
    tuft: 'needle-tuft',
  },
  bark: bark.pine,
  leaf: { foliage: 'needle-tuft' },
  seasons: { summer: needles('#15393a', '#356e5a', '#93ba80', { shade: '#1a4038', base: '#42785a', light: '#a6c284' }) },
  wind: { lean: 0.8, sway: 0.9 },
  use: softwood(8, 22),
})
export const spruce = defineSpecies({
  name: 'spruce',
  group: 'conifer',
  height: [14, 24],
  girth: 0.016,
  form: {
    kind: 'conifer',
    shape: [
      [0, 0.88],
      [0.1, 1],
      [0.4, 0.7],
      [0.75, 0.32],
      [1, 0.02],
    ],
    base: 0.06,
    width: 0.4,
    spacing: 0.036,
    perTier: 6,
    angle: [-0.22, 0.45],
    droop: 0.42,
    lift: 0.62,
    fan: 0.36,
    fold: 0.5,
    ragged: 0.24,
    gaps: 0.04,
    clumps: 3,
    hang: 0.55,
    core: 1.15,
    spray: 'needle-spray',
    tuft: 'soft-spray',
  },
  bark: bark.spruce,
  leaf: { foliage: 'needle-spray' },
  seasons: { summer: needles('#0c2a2a', '#235240', '#7c9f5c', { shade: '#10302e', base: '#2b5c4a', light: '#8aa96a' }) },
  wind: { lean: 0.8, sway: 0.8, flutter: 0.6 },
  use: softwood(6, 14),
})
export const fir = defineSpecies({
  ...spruce,
  name: 'fir',
  height: [11, 19],
  form: {
    kind: 'conifer',
    shape: [
      [0, 0.95],
      [0.08, 1],
      [0.5, 0.56],
      [1, 0.02],
    ],
    base: 0.04,
    width: 0.36,
    spacing: 0.04,
    perTier: 7,
    angle: [0.02, 0.4],
    droop: 0.12,
    lift: 0.25,
    fan: 0.42,
    fold: 0.25,
    ragged: 0.13,
    gaps: 0.02,
    clumps: 3,
    hang: 0.12,
    core: 1.2,
    spray: 'needle-spray',
    tuft: 'needle-spray',
  },
  bark: bark.gray,
  seasons: { summer: needles('#0c2c2e', '#25584c', '#7fa886', { shade: '#10322f', base: '#2f634c', light: '#93b386' }) },
})
export const hemlock = defineSpecies({
  ...spruce,
  name: 'hemlock',
  height: [16, 26],
  girth: 0.02,
  form: {
    kind: 'conifer',
    shape: [
      [0, 0.8],
      [0.14, 1],
      [0.5, 0.74],
      [0.8, 0.38],
      [1, 0.04],
    ],
    base: 0.1,
    width: 0.46,
    spacing: 0.04,
    perTier: 5,
    angle: [-0.05, 0.4],
    droop: 0.55,
    lift: 0.12,
    fan: 0.42,
    fold: 0.3,
    ragged: 0.36,
    gaps: 0.08,
    clumps: 3,
    hang: 0.7,
    core: 1.1,
    spray: 'soft-spray',
    tuft: 'soft-spray',
  },
  bark: bark.hemlock,
  leaf: { foliage: 'soft-spray' },
  seasons: { summer: needles('#112f24', '#2f5c38', '#8caa56', { shade: '#15362a', base: '#396641', light: '#9ab264' }) },
  wind: { lean: 0.8, sway: 1.1, flutter: 0.7 },
})
export const cedar = defineSpecies({
  ...spruce,
  name: 'cedar',
  height: [9, 16],
  girth: 0.019,
  form: {
    kind: 'conifer',
    shape: [
      [0, 0.7],
      [0.12, 1],
      [0.5, 0.8],
      [0.82, 0.42],
      [1, 0.06],
    ],
    base: 0.04,
    width: 0.32,
    spacing: 0.042,
    perTier: 7,
    angle: [0.3, 0.95],
    droop: 0.1,
    lift: 0.3,
    fan: 0.46,
    fold: 0.15,
    ragged: 0.24,
    gaps: 0.03,
    clumps: 3,
    hang: -0.5,
    core: 1.3,
    spray: 'scale-spray',
    tuft: 'scale-spray',
    trunk: { flare: 0.8, buttress: 0.3 },
  },
  bark: bark.cedar,
  leaf: { foliage: 'scale-spray' },
  seasons: { summer: needles('#1f3d2a', '#4b7138', '#a5b457', { shade: '#27452c', base: '#5b7d3c', light: '#b4bd62' }) },
})

// --- willow, blossom, wetland ---
export const willow = defineSpecies({
  name: 'willow',
  group: 'willow',
  height: [10, 15],
  girth: 0.042,
  form: {
    kind: 'tree',
    trunk: { wander: 0.05, lean: 0.12, leader: 0.18, flare: 0.8, buttress: 0.25 },
    crown: { shape: 'fountain', base: 0.42, width: 1.1, puffs: 28, puff: 0.1, lumps: 0.5, flat: 0.68 },
    branch: { rise: 0.55, twist: 0.6, direct: 0.35 },
  },
  bark: { ...bark.oak, light: '#a0906f' },
  leaf: { foliage: 'lance', density: 44 },
  hanging: { foliage: 'willow', count: 20, length: 0.52, width: 0.42, clear: 0.9 },
  seasons: {
    summer: {
      shade: '#2f5f3a',
      base: '#7da344',
      light: '#d2de78',
      vary: { shade: '#37663c', base: '#8cac4a', light: '#dde585' },
      glow: 0.75,
    },
    autumn: { ...gold, base: '#c9a838', light: '#f0e07c' },
  },
  wind: { lean: 0.7, sway: 2, flutter: 1.2 },
  use: softwood(6, 9),
})
export const cherry = defineSpecies({
  name: 'cherry',
  group: 'blossom',
  height: [7, 10],
  girth: 0.036,
  form: {
    kind: 'tree',
    trunk: { wander: 0.05, lean: 0.12, leader: 0.1, flare: 0.7 },
    crown: { shape: 'umbrella', base: 0.34, width: 1.35, puffs: 40, puff: 0.1, lumps: 0.6, flat: 0.6 },
    branch: { rise: 0.28, twist: 0.9, direct: 0.3 },
  },
  bark: bark.cherry,
  leaf: { foliage: 'oval' },
  seasons: {
    summer: green,
    spring: {
      shade: '#a8627c',
      base: '#e79db4',
      light: '#fff0f2',
      vary: { shade: '#b06f86', base: '#f0b8c6', light: '#fffafa' },
      accent: '#ffe6ec',
      glow: 0.85,
      foliage: 'blossom',
      leaves: 1,
    },
    autumn: flame,
  },
  wind: { sway: 1.1 },
  use: hardwood(5, 5),
})
export const cypress = defineSpecies({
  name: 'cypress',
  group: 'wetland',
  height: [18, 27],
  girth: 0.03,
  form: {
    kind: 'tree',
    trunk: { wander: 0.012, leader: 0.85, flare: 2.1, buttress: 0.5, roots: 7, knees: 11 },
    crown: { shape: 'dome', base: 0.42, width: 0.56, puffs: 38, puff: 0.07, lumps: 0.7, flat: 0.52 },
    branch: { rise: 0.05, twist: 0.6, direct: 0.8 },
  },
  bark: { style: 'fibrous', dark: '#5a463a', light: '#b09c86', moss: 0.5, scale: 1.2 },
  leaf: { foliage: 'scale-spray', density: 48 },
  hanging: { foliage: 'beard', count: 5, length: 0.13, width: 0.5, clear: 4, look: spanishMoss },
  seasons: {
    summer: {
      shade: '#2f5540',
      base: '#64904a',
      light: '#bccd74',
      vary: { shade: '#365c42', base: '#74994e', light: '#c9d27c' },
      glow: 0.6,
    },
    autumn: { ...russet, shade: '#642d1b', base: '#ac5a2c', light: '#e0975a' },
  },
  wind: { lean: 0.5, sway: 1 },
  use: softwood(9, 20),
})

// --- tropics, savanna, desert, Mediterranean ---
export const palm = defineSpecies({
  name: 'palm',
  group: 'palm',
  height: [7, 13],
  girth: 0.017,
  form: {
    kind: 'fronds',
    trunk: { lean: 0.34, swell: 0.92 },
    length: 4.1,
    count: 26,
    width: 0.24,
    fold: 0.5,
    pitch: [-0.75, 1.25],
    curl: 1.45,
  },
  bark: { style: 'rings', dark: '#5a4c3e', light: '#b3a288', scale: 0.9 },
  leaf: { foliage: 'frond' },
  twigs: false,
  evergreen: true,
  seasons: {
    summer: {
      shade: '#1f5238',
      base: '#4f9044',
      light: '#b9d364',
      vary: { shade: '#2c5c3a', base: '#6a9c44', light: '#cdd86c' },
      glow: 0.6,
    },
  },
  wind: { lean: 2, sway: 1.6, flutter: 1 },
  use: softwood(5, 5),
})
export const kapok = defineSpecies({
  name: 'kapok',
  group: 'tropical',
  height: [26, 38],
  girth: 0.03,
  form: {
    kind: 'tree',
    trunk: { wander: 0.01, leader: 0.5, flare: 2.4, buttress: 0.75, roots: 8 },
    crown: { shape: 'dome', base: 0.56, width: 0.9, puffs: 52, puff: 0.072, lumps: 0.55, flat: 0.56 },
    branch: { rise: 0.3, twist: 0.5, direct: 0.5, tip: 0.04 },
  },
  bark: { ...bark.gray, moss: 0.6 },
  leaf: { foliage: 'waxy' },
  evergreen: true,
  seasons: {
    summer: {
      shade: '#123f34',
      base: '#2f7440',
      light: '#8fc25a',
      vary: { shade: '#1a4a34', base: '#4a863c', light: '#aecb5c' },
      glow: 0.45,
    },
  },
  hanging: {
    foliage: 'beard',
    count: 3,
    length: 0.1,
    width: 0.4,
    clear: 9,
    look: { shade: '#2a4a34', base: '#567a48', light: '#a3b878', glow: 0.5 },
  },
  wind: { lean: 0.4, sway: 0.7 },
  use: hardwood(14, 40),
})
export const fig = defineSpecies({
  ...kapok,
  name: 'fig',
  height: [12, 18],
  girth: 0.045,
  form: {
    kind: 'tree',
    trunk: { stems: 3, wander: 0.05, leader: 0.2, flare: 1.4, buttress: 0.5, roots: 9 },
    crown: { shape: 'ball', base: 0.2, width: 1.25, puffs: 50, puff: 0.105, lumps: 0.5, flat: 0.68 },
    branch: { rise: 0.15, twist: 0.8, direct: 0.35 },
  },
  hanging: undefined,
  use: hardwood(12, 18),
})
export const banana = defineSpecies({
  name: 'banana',
  group: 'tropical',
  height: [2.2, 3.6],
  girth: 0.04,
  form: { kind: 'fronds', trunk: { lean: 0.1 }, length: 2.4, count: 11, width: 0.24, fold: 0.3, pitch: [0.15, 1.35], curl: 1.3 },
  bark: { style: 'fibrous', dark: '#5c6a34', light: '#a8a860', scale: 0.8 },
  leaf: { foliage: 'banana' },
  twigs: false,
  evergreen: true,
  seasons: { summer: { shade: '#1f5a34', base: '#5a9e3e', light: '#c6de6a', glow: 0.85 } },
  wind: { lean: 1, sway: 1.5 },
  use: { hits: 2, wood: 0, burn: 15, catches: 0.2 },
})
export const acacia = defineSpecies({
  name: 'acacia',
  group: 'savanna',
  height: [7, 11],
  girth: 0.026,
  form: {
    kind: 'tree',
    trunk: { wander: 0.05, lean: 0.12, leader: 0.12, flare: 0.5 },
    crown: {
      shape: [
        [0, 0.7],
        [0.4, 1],
        [1, 0.8],
      ],
      base: 0.7,
      width: 1.5,
      puffs: 42,
      puff: 0.1,
      lumps: 0.6,
      flat: 0.32,
      hollow: 0.3,
    },
    branch: { rise: 0.7, twist: 0.8, direct: 0.42 },
  },
  bark: { style: 'ridged', dark: '#3f342b', light: '#94826a', scale: 0.8 },
  leaf: { foliage: 'pinnate', density: 52, size: 0.55 },
  evergreen: true,
  seasons: {
    summer: {
      shade: '#36532f',
      base: '#75893e',
      light: '#c6c66c',
      vary: { shade: '#405830', base: '#87903f', light: '#d2c973' },
      glow: 0.55,
    },
  },
  wind: { lean: 0.6 },
  use: hardwood(5, 6),
})
export const baobab = defineSpecies({
  name: 'baobab',
  group: 'savanna',
  height: [13, 19],
  girth: 0.13,
  form: {
    kind: 'tree',
    trunk: { wander: 0.01, leader: 0.12, flare: 0.35, buttress: 0.12, roots: 7 },
    crown: { shape: 'umbrella', base: 0.64, width: 1.05, puffs: 36, puff: 0.066, lumps: 0.85, flat: 0.62, hollow: 0.5 },
    branch: { rise: 0.45, twist: 0.9, direct: 0.5, tip: 0.05 },
  },
  bark: { ...bark.beech, dark: '#6d5c50', light: '#b7a18e', moss: 0, scale: 2 },
  leaf: { foliage: 'chestnut', density: 40 },
  seasons: { summer: { shade: '#34552f', base: '#6f8c3c', light: '#bcc766' }, autumn: { ...gold, leaves: 0.35 } },
  wind: { lean: 0.1, sway: 0.6 },
  use: hardwood(20, 30),
})
export const saguaro = defineSpecies({
  name: 'saguaro',
  group: 'cactus',
  height: [4, 8],
  girth: 0.045,
  form: { kind: 'cactus', ribs: 14, depth: 0.11, arms: 3.4, shape: 'column' },
  bark: { style: 'waxy', dark: '#2f5238', light: '#9fb56a', cut: '#c9c37a', scale: 0.7, relief: 0.4 },
  leaf: { foliage: 'tuft' },
  evergreen: true,
  seasons: { summer: green },
  wind: { lean: 0 },
  use: { hits: 4, wood: 2, burn: 20, catches: 0.1 },
})
export const pricklyPear = defineSpecies({
  ...saguaro,
  name: 'prickly pear',
  height: [0.7, 1.5],
  girth: 0.1,
  form: { kind: 'cactus', ribs: 8, depth: 0, arms: 0, shape: 'pads' },
  bark: { style: 'waxy', dark: '#3f6b3f', light: '#a9c272', scale: 0.4, relief: 0.5 },
  room: 0.7,
  solid: false,
  use: { hits: 1, wood: 0, burn: 8, catches: 0.1 },
})
export const barrelCactus = defineSpecies({
  ...saguaro,
  name: 'barrel cactus',
  height: [0.4, 0.9],
  girth: 0.42,
  form: { kind: 'cactus', ribs: 16, depth: 0.12, arms: 0, shape: 'barrel' },
  room: 0.6,
  solid: false,
  use: { hits: 1, wood: 0, burn: 8, catches: 0.1 },
})
export const olive = defineSpecies({
  name: 'olive',
  group: 'mediterranean',
  height: [5, 8],
  girth: 0.055,
  form: {
    kind: 'tree',
    trunk: { stems: 2, wander: 0.09, lean: 0.15, leader: 0.1, flare: 0.9, buttress: 0.5 },
    crown: { shape: 'ball', base: 0.3, width: 1.05, puffs: 34, puff: 0.118, lumps: 0.6, flat: 0.78 },
    branch: { rise: 0.4, twist: 1.2, direct: 0.35 },
  },
  bark: { style: 'ridged', dark: '#4a4238', light: '#a39a86', scale: 0.7 },
  leaf: { foliage: 'lance', density: 56 },
  evergreen: true,
  seasons: {
    summer: {
      shade: '#3d5546',
      base: '#74896a',
      light: '#c2cda6',
      vary: { shade: '#465a45', base: '#829268', light: '#ccd1a4' },
      glow: 0.35,
    },
  },
  use: hardwood(6, 5),
})
export const stonePine = defineSpecies({
  name: 'stone pine',
  group: 'mediterranean',
  height: [13, 20],
  girth: 0.024,
  form: {
    kind: 'tree',
    trunk: { wander: 0.03, lean: 0.07, leader: 0.1, flare: 0.5 },
    crown: {
      shape: [
        [0, 0.8],
        [0.4, 1],
        [0.8, 0.85],
        [1, 0.4],
      ],
      base: 0.66,
      width: 0.86,
      puffs: 42,
      puff: 0.074,
      lumps: 0.4,
      flat: 0.6,
      hollow: 0.4,
    },
    branch: { rise: 0.7, twist: 0.5, direct: 0.5 },
  },
  bark: bark.pine,
  leaf: { foliage: 'needle-tuft', density: 58 },
  twigs: false,
  evergreen: true,
  seasons: { summer: needles('#173a2c', '#40713c', '#a3bd62', { shade: '#1d4230', base: '#4e7c3f', light: '#b1c56a' }) },
  use: softwood(7, 10),
})
export const italianCypress = defineSpecies({
  ...cedar,
  name: 'column cypress',
  group: 'mediterranean',
  height: [9, 16],
  form: {
    kind: 'conifer',
    shape: 'column',
    base: 0.03,
    width: 0.15,
    spacing: 0.032,
    perTier: 6,
    angle: [1.05, 1.25],
    droop: 0,
    lift: 0.1,
    fan: 0.6,
    fold: 0.1,
    ragged: 0.12,
    gaps: 0,
    clumps: 2,
    hang: -0.8,
    core: 1.6,
    spray: 'scale-spray',
    tuft: 'scale-spray',
  },
  seasons: { summer: needles('#152f27', '#2f5636', '#7f9b52') },
})
export const bamboo = defineSpecies({
  name: 'bamboo',
  group: 'bamboo',
  height: [8, 13],
  girth: 0.0042,
  form: { kind: 'stems', count: 19, spread: 0.085, arch: 0.24, bare: 0.46, leaves: 17, leafSize: 0.044 },
  bark: { style: 'culm', dark: '#3f6a34', light: '#a9bd58', scale: 0.42, relief: 0.5 },
  leaf: { foliage: 'lance' },
  twigs: false,
  evergreen: true,
  seasons: {
    summer: {
      shade: '#255a34',
      base: '#69a03f',
      light: '#cade6c',
      vary: { shade: '#2f633a', base: '#7dab45', light: '#d8e47a' },
      glow: 0.75,
    },
  },
  wind: { lean: 3, sway: 1.8, flutter: 1.4 },
  use: { hits: 3, wood: 4, burn: 30, catches: 0.6 },
})

// --- dead and burnt ---
export const deadTree = defineSpecies({
  name: 'dead tree',
  group: 'dead',
  height: [8, 14],
  girth: 0.03,
  form: {
    kind: 'tree',
    trunk: { wander: 0.05, lean: 0.08, leader: 0.55, flare: 0.9, buttress: 0.35, roots: 7 },
    crown: { shape: 'ball', base: 0.3, width: 0.85, puffs: 20, puff: 0.11, lumps: 0.7 },
    branch: { rise: 0.2, twist: 1.4, direct: 0.35 },
  },
  bark: bark.dead,
  leaf: { foliage: 'twigs' },
  twigs: false,
  broken: 0.45,
  seasons: { summer: { ...green, leaves: 0 } },
  wind: { lean: 0.4, sway: 0.4 },
  use: { hits: 4, wood: 8, burn: 60, catches: 0.9 },
})
export const burntTree = defineSpecies({
  ...deadTree,
  name: 'burnt tree',
  height: [7, 13],
  bark: { style: 'plates', dark: '#0b0a0b', light: '#332f30', cut: '#1d1917', relief: 0.9, scale: 0.9 },
  broken: 0.75,
  twigs: false,
  use: { hits: 3, wood: 3, burn: 25, catches: 0.5 },
})

// --- shrubs ---
const shrubForm = { shape: 'dome', base: 0.04, width: 1.35, puffs: 13, puff: 0.26, lumps: 0.5, flat: 0.85, hollow: 0.5 } as const
export const bush = defineSpecies({
  name: 'bush',
  group: 'shrub',
  height: [1.1, 2.1],
  girth: 0.022,
  form: {
    kind: 'tree',
    trunk: { stems: 4, wander: 0.04, leader: 0.3, flare: 0.3, buttress: 0, roots: 0 },
    crown: shrubForm,
    branch: { rise: 0.5, twist: 0.5, direct: 0.7, tip: 0.008 },
  },
  bark: { ...bark.gray, scale: 0.4 },
  leaf: { foliage: 'oval', density: 150, size: 0.66 },
  seasons: { summer: green, spring: spring(green), autumn: flame },
  wind: { lean: 2, sway: 2 },
  room: 0.9,
  solid: false,
  use: { hits: 2, wood: 1, burn: 15, catches: 0.7 },
})
export const holly = defineSpecies({
  ...bush,
  name: 'holly',
  height: [1.6, 3.2],
  leaf: { foliage: 'berries', density: 110, size: 0.66 },
  evergreen: true,
  seasons: { summer: { shade: '#12352c', base: '#2c6238', light: '#86ad5c', accent: '#d8342c', glow: 0.25 } },
})
export const rhododendron = defineSpecies({
  ...bush,
  name: 'rhododendron',
  height: [1.6, 2.8],
  leaf: { foliage: 'waxy', density: 100, size: 0.68 },
  evergreen: true,
  seasons: {
    summer: { shade: '#18402f', base: '#3c7240', light: '#92b665' },
    spring: { shade: '#1d4632', base: '#457a42', light: '#a2c26c', accent: '#e879b0', foliage: 'rhododendron' },
  },
})
export const juniper = defineSpecies({
  ...bush,
  name: 'juniper',
  height: [0.7, 1.5],
  leaf: { foliage: 'scale-spray', density: 130, size: 0.7 },
  twigs: false,
  evergreen: true,
  seasons: { summer: needles('#24433c', '#54796a', '#a6bfa2') },
})
export const sagebrush = defineSpecies({
  name: 'sagebrush',
  group: 'shrub',
  height: [0.5, 1.1],
  form: { kind: 'patch', cards: 26, spread: 0.72, aspect: 1, dome: 0.44 },
  leaf: { foliage: 'scrub' },
  evergreen: true,
  seasons: { summer: { shade: '#4a5a4c', base: '#8a9a7c', light: '#cdd2b0', glow: 0.3 } },
  room: 0.6,
})
export const heather = defineSpecies({
  ...sagebrush,
  name: 'heather',
  height: [0.28, 0.5],
  form: { kind: 'patch', cards: 34, spread: 1.05, aspect: 1.15, lean: 0.55 },
  leaf: { foliage: 'heather' },
  seasons: {
    summer: { shade: '#33382f', base: '#5a5f45', light: '#94946a', accent: '#8d6a88', glow: 0.15 },
    winter: { shade: '#3f342f', base: '#75594a', light: '#a98f70', accent: '#8a6a58', glow: 0.2 },
  },
})
export const lowBush = defineSpecies({
  ...sagebrush,
  name: 'blueberry',
  height: [0.3, 0.6],
  form: { kind: 'patch', cards: 22, spread: 0.9, aspect: 1, dome: 0.55 },
  leaf: { foliage: 'small-berries' },
  evergreen: false,
  seasons: {
    summer: { shade: '#28452c', base: '#55763d', light: '#9aad62', accent: '#47588f', glow: 0.35 },
    autumn: { ...flame, shade: '#6b1a24', base: '#b02a2c', light: '#e2603c', accent: '#4a5fae' },
  },
})

// --- ground plants ---
export const fern = defineSpecies({
  name: 'fern',
  group: 'fern',
  height: [0.45, 0.85],
  form: { kind: 'fronds', length: 1.3, count: 13, width: 0.24, fold: 0.18, pitch: [0.4, 1.22], curl: 1.3 },
  leaf: { foliage: 'fern' },
  seasons: {
    summer: {
      shade: '#24553a',
      base: '#5b9440',
      light: '#bcd868',
      vary: { shade: '#2d5e3c', base: '#6ea045', light: '#cce074' },
      glow: 0.8,
    },
    autumn: { ...russet, leaves: 1 },
  },
  wind: { lean: 0, sway: 3, flutter: 0.8 },
  room: 0.4,
})
export const treeFern = defineSpecies({
  ...fern,
  name: 'tree fern',
  group: 'tropical',
  height: [2.5, 4.5],
  girth: 0.035,
  form: { kind: 'fronds', trunk: { lean: 0.08 }, length: 2.3, count: 16, width: 0.2, fold: 0.2, pitch: [-0.35, 1], curl: 1.2 },
  bark: { style: 'rings', dark: '#2e241e', light: '#6f5b4a', scale: 0.5 },
  twigs: false,
  evergreen: true,
  wind: { lean: 1, sway: 1.4, flutter: 0.8 },
  room: 1.5,
  solid: true,
  use: { hits: 3, wood: 2, burn: 20, catches: 0.3 },
})
const patch = (cards: number, spread: number, aspect = 1) => ({ kind: 'patch', cards, spread, aspect }) as const
const meadow = {
  shade: '#3a6a34',
  base: '#76a03e',
  light: '#c9d96a',
  vary: { shade: '#4a6f34', base: '#8fa644', light: '#d8dc78' },
  glow: 0.7,
}
const flower = (name: string, foliage: string, accent: string, height: [number, number] = [0.32, 0.55], look: Partial<LeafLook> = {}) =>
  defineSpecies({
    name,
    group: 'flower',
    height,
    form: patch(4, 0.42),
    leaf: { foliage },
    seasons: { summer: { ...meadow, ...look, accent } },
    wind: { lean: 1, flutter: 0.6 },
    room: 0.25,
  })
export const flowerSpecies = [
  flower('daisy', 'daisy', '#fff8e6'),
  flower('poppy', 'poppy', '#e8402a', [0.4, 0.65]),
  flower('bluebell', 'bell', '#959ae0', [0.28, 0.45]),
  flower('lupine', 'spike', '#8a66d0', [0.55, 0.95]),
  flower('queen anne lace', 'umbel', '#fbfaf0', [0.6, 1]),
  flower('aster', 'star', '#a983e0', [0.4, 0.7]),
  flower('clover', 'ball', '#e39ac0', [0.18, 0.3]),
  flower('goldenrod', 'plume', '#f0cd52', [0.7, 1.1]),
  flower('tulip', 'cup', '#ee6a5a', [0.3, 0.45]),
  flower('buttercup', 'star', '#ffd83a', [0.3, 0.5]),
]
export const tallGrass = defineSpecies({
  name: 'tall grass',
  group: 'grass',
  height: [0.7, 1.15],
  form: patch(5, 0.34, 0.95),
  leaf: { foliage: 'tuft' },
  seasons: {
    summer: meadow,
    autumn: { shade: '#6a5a34', base: '#b59c58', light: '#ecd998', glow: 0.7 },
    winter: { shade: '#6b6048', base: '#ab9c76', light: '#ddd2ac', glow: 0.5 },
  },
  wind: { lean: 1.4, flutter: 0.7 },
  room: 0.35,
})
export const reeds = defineSpecies({
  ...tallGrass,
  name: 'reeds',
  group: 'reed',
  height: [1.6, 2.6],
  form: patch(6, 0.2, 0.62),
  leaf: { foliage: 'reeds' },
  seasons: {
    summer: { shade: '#3f6240', base: '#87a04e', light: '#d3d883', accent: '#b99a78', glow: 0.7 },
    autumn: { shade: '#7a6438', base: '#c2a45e', light: '#f0dca0', accent: '#d9c4a0', glow: 0.7 },
    winter: { shade: '#75674a', base: '#b7a47a', light: '#e6d8b0', accent: '#d8c8a8', glow: 0.6 },
  },
})
export const cattail = defineSpecies({
  ...reeds,
  name: 'cattail',
  height: [1.4, 2.2],
  form: patch(5, 0.22, 0.6),
  leaf: { foliage: 'cattail' },
  seasons: {
    ...reeds.seasons,
    summer: { ...reeds.seasons.summer, accent: '#5f3a24' },
    autumn: { ...reeds.seasons.autumn!, accent: '#6a4028' },
    winter: { ...reeds.seasons.winter!, accent: '#6f4a34' },
  },
})
export const saltGrass = defineSpecies({
  ...tallGrass,
  name: 'salt grass',
  height: [0.45, 0.85],
  form: patch(6, 0.5, 1),
  leaf: { foliage: 'rushes' },
  seasons: {
    summer: { shade: '#4a6a44', base: '#94a659', light: '#dcd98c', glow: 0.7 },
    autumn: { shade: '#8a5f34', base: '#cc9c50', light: '#f3d694', glow: 0.7 },
    winter: tallGrass.seasons.winter,
  },
})
export const duneGrass = defineSpecies({
  ...tallGrass,
  name: 'dune grass',
  height: [0.55, 0.95],
  form: { ...patch(5, 0.28, 1.05), lean: 0.4 },
  leaf: { foliage: 'rushes' },
  seasons: { summer: { shade: '#5a7350', base: '#a5af72', light: '#e5e1ae', glow: 0.6 }, winter: tallGrass.seasons.winter },
})
export const hosta = defineSpecies({
  ...fern,
  name: 'broad leaves',
  group: 'herb',
  height: [0.25, 0.45],
  form: patch(4, 0.5, 1.15),
  leaf: { foliage: 'hosta' },
  seasons: { summer: { ...meadow, shade: '#24553a', base: '#4f8c42', light: '#b0d070' } },
  wind: { lean: 0.5, flutter: 0.5 },
  room: 0.3,
})
export const ivyPatch = defineSpecies({
  ...hosta,
  name: 'ivy',
  height: [0.16, 0.26],
  form: { kind: 'patch', cards: 16, spread: 3, aspect: 1, dome: 1 },
  leaf: { foliage: 'ivy' },
  evergreen: true,
  seasons: { summer: { shade: '#16402f', base: '#37703c', light: '#94bb60' } },
})
export const leafLitter = defineSpecies({
  name: 'leaf litter',
  group: 'litter',
  height: [1.1, 1.6],
  form: { kind: 'patch', cards: 3, spread: 0.45, aspect: 1, flat: true },
  leaf: { foliage: 'litter' },
  evergreen: true,
  seasons: { summer: { shade: '#5a3a20', base: '#a56c34', light: '#dcaa60', accent: '#cc5a2a', glow: 0.1 } },
  room: 0.2,
})

// --- mushrooms, logs, stumps ---
export const redMushroom = defineSpecies({
  name: 'red mushroom',
  group: 'mushroom',
  height: [0.14, 0.24],
  form: { kind: 'mushrooms', count: 4, cap: 0.5, bell: 0.45 },
  bark: { style: 'waxy', dark: '#c0281e', light: '#f3efe0', cut: '#efe6d0', scale: 0.12, relief: 0.6 },
  leaf: { foliage: 'tuft' },
  seasons: { summer: green },
  evergreen: true,
  room: 0.25,
})
export const brownMushroom = defineSpecies({
  ...redMushroom,
  name: 'brown mushroom',
  height: [0.1, 0.2],
  form: { kind: 'mushrooms', count: 7, cap: 0.48, bell: 0.7 },
  bark: { style: 'smooth', dark: '#8a5a34', light: '#d9a870', cut: '#f0e2c6', scale: 0.3, relief: 0.3 },
})
export const fallenLog = defineSpecies({
  name: 'fallen log',
  group: 'log',
  height: [3.2, 6],
  girth: 0.072,
  form: { kind: 'log', stubs: 4, moss: 0.8 },
  bark: { ...bark.oak, moss: 0.95 },
  leaf: { foliage: 'tuft' },
  seasons: { summer: green },
  evergreen: true,
  solid: true,
  room: 1.6,
  use: { hits: 4, wood: 8, burn: 60, catches: 0.5 },
})
export const birchLog = defineSpecies({
  ...fallenLog,
  name: 'birch log',
  girth: 0.045,
  form: { kind: 'log', stubs: 3, moss: 0.2 },
  bark: { ...bark.birch, moss: 0.35 },
})
export const driftwood = defineSpecies({
  ...fallenLog,
  name: 'driftwood',
  height: [2, 4],
  girth: 0.055,
  form: { kind: 'log', stubs: 5, moss: 0 },
  bark: { ...bark.dead, light: '#d0c6b6', cut: '#c4b8a4' },
})
export const stump = defineSpecies({
  name: 'stump',
  group: 'log',
  height: [0.35, 0.7],
  girth: 0.62,
  form: { kind: 'stump' },
  bark: { ...bark.oak, moss: 0.7 },
  leaf: { foliage: 'tuft' },
  seasons: { summer: green },
  evergreen: true,
  solid: true,
  room: 0.8,
  use: { hits: 3, wood: 2, burn: 40, catches: 0.4 },
})

// --- crops ---
const crop = (
  name: string,
  foliage: string,
  height: [number, number],
  form: ReturnType<typeof patch>,
  summer: LeafLook,
  more: { autumn?: LeafLook } = {},
) =>
  defineSpecies({
    name,
    group: 'crop',
    height,
    form,
    leaf: { foliage },
    seasons: { summer, ...more },
    wind: { lean: 1.2, flutter: 0.6 },
    room: 0.3,
  })
export const cropSpecies = [
  crop('wheat', 'grain', [0.8, 1.05], patch(5, 0.36, 0.95), {
    shade: '#7a6528',
    base: '#c9a545',
    light: '#f6e08e',
    accent: '#ecc766',
    glow: 0.7,
  }),
  crop('green wheat', 'grain', [0.7, 0.95], patch(5, 0.36, 0.95), { ...meadow, accent: '#a5bd62' }),
  crop(
    'maize',
    'maize',
    [1.8, 2.4],
    patch(3, 0.18, 0.9),
    { shade: '#2f5d34', base: '#6a9a3e', light: '#c6d868', accent: '#e3c97c', glow: 0.7 },
    { autumn: { shade: '#7a5f30', base: '#c0a058', light: '#efdc9c', accent: '#d9b464', glow: 0.6 } },
  ),
  crop('cabbage', 'cabbage', [0.32, 0.45], patch(3, 0.2, 1.25), { shade: '#2f6a58', base: '#74ae7c', light: '#d2e8ac', glow: 0.5 }),
]

export type BuiltInPlant =
  | 'oak'
  | 'maple'
  | 'beech'
  | 'chestnut'
  | 'elm'
  | 'linden'
  | 'birch'
  | 'aspen'
  | 'white pine'
  | 'spruce'
  | 'fir'
  | 'hemlock'
  | 'cedar'
  | 'willow'
  | 'cherry'
  | 'cypress'
  | 'palm'
  | 'kapok'
  | 'fig'
  | 'banana'
  | 'acacia'
  | 'baobab'
  | 'saguaro'
  | 'prickly pear'
  | 'barrel cactus'
  | 'olive'
  | 'stone pine'
  | 'column cypress'
  | 'bamboo'
  | 'dead tree'
  | 'burnt tree'
  | 'bush'
  | 'holly'
  | 'rhododendron'
  | 'juniper'
  | 'sagebrush'
  | 'heather'
  | 'blueberry'
  | 'fern'
  | 'tree fern'
  | 'daisy'
  | 'poppy'
  | 'bluebell'
  | 'lupine'
  | 'queen anne lace'
  | 'aster'
  | 'clover'
  | 'goldenrod'
  | 'tulip'
  | 'buttercup'
  | 'tall grass'
  | 'reeds'
  | 'cattail'
  | 'salt grass'
  | 'dune grass'
  | 'broad leaves'
  | 'ivy'
  | 'leaf litter'
  | 'red mushroom'
  | 'brown mushroom'
  | 'fallen log'
  | 'birch log'
  | 'driftwood'
  | 'stump'
  | 'wheat'
  | 'green wheat'
  | 'maize'
  | 'cabbage'
