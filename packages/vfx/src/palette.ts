import { type Element, lerp } from '@gf/core'
import * as THREE from 'three/webgpu'

/**
 * Five colors from hottest to coolest. Every effect draws a shape as heat and
 * looks its color up here, so one definition can burn, freeze, or crackle, and
 * a whole game keeps one color language.
 *
 *   core   the near-white center
 *   hot    just outside it, a pale tint
 *   main   the color people will name
 *   deep   darker, with the hue shifted
 *   edge   nearly black; reads as an inked outline against bright backgrounds
 */
export interface Palette {
  core: string
  hot: string
  main: string
  deep: string
  edge: string
  /** Overall brightness. 1 suits magic; use less for dust and smoke. */
  gain?: number
}

export const elementPalettes: Record<Element, Palette> = {
  physical: { core: '#ffffff', hot: '#fff6e2', main: '#e8dcc4', deep: '#8f8270', edge: '#1d1a17', gain: 0.85 },
  fire: { core: '#fff8dc', hot: '#ffd35c', main: '#ff7d1f', deep: '#cf2414', edge: '#35070a' },
  frost: { core: '#ffffff', hot: '#d2f7ff', main: '#62ccff', deep: '#2a63e4', edge: '#071346' },
  lightning: { core: '#ffffff', hot: '#dfe6ff', main: '#93a4ff', deep: '#6b3cf2', edge: '#160838' },
  wind: { core: '#ffffff', hot: '#e6fff3', main: '#a2efd2', deep: '#3fb2a2', edge: '#0a3034' },
  water: { core: '#f6ffff', hot: '#b3f0ff', main: '#38a9ee', deep: '#1457bd', edge: '#041640' },
  earth: { core: '#fff0c8', hot: '#e8bd74', main: '#b0763f', deep: '#644024', edge: '#1c110a', gain: 0.8 },
  nature: { core: '#fcffdc', hot: '#d6f97e', main: '#6fd63e', deep: '#1c8c42', edge: '#052a16' },
  light: { core: '#ffffff', hot: '#fff0c8', main: '#ffcf6a', deep: '#ea8f36', edge: '#4c2208' },
  void: { core: '#fbeaff', hot: '#d596ff', main: '#8e3aff', deep: '#3d0fa4', edge: '#07010f' },
}

/** Palettes beyond the elements. Add a game's own with `vfx.palettes.define`. */
export const extraPalettes = {
  /** Plain steel moving fast. */
  blade: { core: '#ffffff', hot: '#f2f7ff', main: '#bfd2f5', deep: '#5f7cc0', edge: '#0f1836', gain: 1.1 },
  arcane: { core: '#ffffff', hot: '#d8f1ff', main: '#70b4ff', deep: '#5a4cff', edge: '#0d0740' },
  crimson: { core: '#fff2ea', hot: '#ff9184', main: '#f4263e', deep: '#7c0829', edge: '#150006' },
  heal: { core: '#ffffff', hot: '#e4ffd8', main: '#8df0a0', deep: '#2fb58a', edge: '#053428' },
  /** Leans toward orange. Bright yellow turns lime over blue shadows. */
  gold: { core: '#fffaf0', hot: '#ffdf9c', main: '#ffb02a', deep: '#c9681a', edge: '#3a1804' },
  rose: { core: '#ffffff', hot: '#ffe0ec', main: '#ff94bd', deep: '#c8448d', edge: '#3a0d2e' },
  poison: { core: '#f4ffd2', hot: '#c7f24c', main: '#7cbf1f', deep: '#5a2c86', edge: '#150722' },
  shadow: { core: '#b9a7d8', hot: '#6b5a9a', main: '#352a5c', deep: '#150f2c', edge: '#020105', gain: 0.8 },
  smoke: { core: '#d9d6d2', hot: '#a8a39e', main: '#6d6966', deep: '#3a3837', edge: '#121111', gain: 0.6 },
  /** Black oil smoke, for what a fire leaves behind. */
  soot: { core: '#8f8a86', hot: '#5c5754', main: '#3b3735', deep: '#221f1f', edge: '#0c0b0b', gain: 0.6 },
  /** Steam, white smoke, and powder. */
  vapor: { core: '#ffffff', hot: '#f6f3ee', main: '#dcd8d2', deep: '#aaa59f', edge: '#4a4644', gain: 0.85 },
  dust: { core: '#fdf6e9', hot: '#efe2ca', main: '#d8c2a0', deep: '#ab9270', edge: '#443827', gain: 0.85 },
  stone: { core: '#f2eee6', hot: '#cdc6ba', main: '#948d82', deep: '#5c5750', edge: '#1f1d1a', gain: 0.6 },
  mud: { core: '#d8c3a0', hot: '#a8865c', main: '#6f5236', deep: '#443020', edge: '#17100a', gain: 0.6 },
  ash: { core: '#f0ebe6', hot: '#b8b0aa', main: '#7a736f', deep: '#443f3d', edge: '#171514', gain: 0.6 },
  snow: { core: '#ffffff', hot: '#f1f7ff', main: '#d3e2f5', deep: '#93abd0', edge: '#2a3856', gain: 0.75 },
  steel: { core: '#ffffff', hot: '#fff1c9', main: '#ffb648', deep: '#d0551a', edge: '#260c04' },
  wood: { core: '#fbe7c0', hot: '#d9b179', main: '#a4753f', deep: '#5f4022', edge: '#1d1209', gain: 0.6 },
  leaf: { core: '#f0f7b8', hot: '#bcd45a', main: '#7aa334', deep: '#3f6b26', edge: '#13260d', gain: 0.7 },
  petal: { core: '#ffffff', hot: '#ffe9f0', main: '#ffc0d3', deep: '#e07a9f', edge: '#5a2038', gain: 0.8 },
  autumn: { core: '#ffe9a8', hot: '#ffb84a', main: '#e2701f', deep: '#a3301a', edge: '#33100a', gain: 0.7 },
} satisfies Record<string, Palette>

export type PaletteName = Element | keyof typeof extraPalettes

export const LUT_WIDTH = 64
const MAX_PALETTES = 64
/** Where each color sits between the hottest and coolest point. */
const STOPS = [0, 0.15, 0.42, 0.74, 1]
/** Brightness at each stop as it should appear on screen, before bloom. The core lands well past the bloom threshold. */
const LEVELS = [4.6, 2.3, 1.15, 0.52, 0.12]

/** The palettes in use, as one lookup texture. Rows are palettes; left is hot, right is cool. */
export class PaletteTable {
  readonly data = new Uint16Array(LUT_WIDTH * MAX_PALETTES * 4)
  readonly rows = MAX_PALETTES
  private readonly index = new Map<string, number>()
  private readonly missing = new Set<string>()
  private readonly colors: Palette[] = []
  private tex: THREE.DataTexture | null = null

  constructor() {
    for (const [name, p] of Object.entries({ ...elementPalettes, ...extraPalettes })) this.define(name, p)
  }

  get texture(): THREE.DataTexture {
    if (!this.tex) {
      const t = new THREE.DataTexture(this.data, LUT_WIDTH, MAX_PALETTES, THREE.RGBAFormat, THREE.HalfFloatType)
      t.magFilter = t.minFilter = THREE.LinearFilter
      t.colorSpace = THREE.NoColorSpace
      t.needsUpdate = true
      this.tex = t
    }
    return this.tex
  }

  /** Add or replace a palette. Effects already playing pick up the change. */
  define(name: string, p: Palette): number {
    let row = this.index.get(name)
    if (row === undefined) {
      row = this.colors.length
      if (row >= MAX_PALETTES) throw new Error(`Too many effect palettes (limit ${MAX_PALETTES}). Reuse one, or replace one by name.`)
      this.index.set(name, row)
    }
    this.colors[row] = p
    const stops = [p.core, p.hot, p.main, p.deep, p.edge].map((c) => new THREE.Color(c))
    for (let i = 0; i < LUT_WIDTH; i++) {
      const u = i / (LUT_WIDTH - 1)
      let k = 1
      while (k < STOPS.length - 1 && u > STOPS[k]) k++
      const t = (u - STOPS[k - 1]) / (STOPS[k] - STOPS[k - 1])
      const s = t * t * (3 - 2 * t) * 0.6 + t * 0.4
      const level = lerp(LEVELS[k - 1], LEVELS[k], s) * (p.gain ?? 1)
      const a = stops[k - 1]
      const b = stops[k]
      const at = (row * LUT_WIDTH + i) * 4
      this.data[at] = THREE.DataUtils.toHalfFloat(lerp(a.r, b.r, s) * level)
      this.data[at + 1] = THREE.DataUtils.toHalfFloat(lerp(a.g, b.g, s) * level)
      this.data[at + 2] = THREE.DataUtils.toHalfFloat(lerp(a.b, b.b, s) * level)
      this.data[at + 3] = THREE.DataUtils.toHalfFloat(1)
    }
    if (this.tex) this.tex.needsUpdate = true
    return row
  }

  /** Row of a palette by name. A name nobody defined warns once and gives the first palette, since a wrong color shouldn't stop a game. */
  row(name: string): number {
    const r = this.index.get(name)
    if (r !== undefined) return r
    if (!this.missing.has(name)) {
      this.missing.add(name)
      console.warn(
        `No effect palette named "${name}". Define it with vfx.palettes.define, or use one of: ${[...this.index.keys()].join(', ')}`,
      )
    }
    return 0
  }
  get(name: string): Palette {
    return this.colors[this.row(name)]
  }
  has(name: string) {
    return this.index.has(name)
  }
  names(): string[] {
    return [...this.index.keys()]
  }
}
