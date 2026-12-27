import { Color, type ColorRepresentation, Matrix4, Vector4 } from 'three'
import { BARKS, type BarkStyle } from './bark.ts'

/** Colors for foliage, from the shaded inside of a crown to its sunlit edge. */
export interface LeafColors {
  shade: ColorRepresentation
  base: ColorRepresentation
  light: ColorRepresentation
}

/** How a plant's leaves look in one season. */
export interface LeafLook extends LeafColors {
  /** A second set of colors. Each tree and each clump lands somewhere between the two. */
  vary?: LeafColors
  /** Petals, berries, and grain. */
  accent?: ColorRepresentation
  /** Light passing through leaves from behind, 0..1. */
  glow?: number
  /** Swap the painting, for example to blossom in spring. */
  foliage?: string
  /** Share of leaves on the tree. Below 1, bare twigs show. */
  leaves?: number
}

export interface BarkLook {
  style: BarkStyle
  dark: ColorRepresentation
  light: ColorRepresentation
  /** Green growth near the ground and on top of branches, 0..1. */
  moss?: number
  mossColor?: ColorRepresentation
  /** Fresh wood where it's cut or broken. */
  cut?: ColorRepresentation
  /** Depth of the bark, 0..1. */
  relief?: number
}

const c = new Color()

/**
 * A plant's colors as shader inputs. Every plant shares a few materials and
 * brings its look along, so a forest of forty species is a handful of shaders.
 * Changing a look changes every plant that uses it, at once: fade summer into
 * autumn, or dust a whole wood with snow.
 */
export class PlantLook {
  /** Columns: shade, base, light, accent. The last number is 1 when instance tints color the accent instead of the leaves. */
  readonly leafA = new Matrix4()
  /** Columns: varied shade, base, and light, then snow, glow, twig mode, gloss. */
  readonly leafB = new Matrix4()
  /** Columns: dark and bark layer, light and moss amount, moss color and snow, cut wood and relief. */
  readonly wood = new Matrix4()
  /** Radians per second for trunk, branches, and leaves, and how strongly it all moves. */
  readonly motion = new Vector4(2, 4, 9, 1)

  private column(m: Matrix4, i: number, color: ColorRepresentation, w: number) {
    c.set(color)
    const e = m.elements
    e[i * 4] = c.r
    e[i * 4 + 1] = c.g
    e[i * 4 + 2] = c.b
    e[i * 4 + 3] = w
  }

  setLeaves(l: LeafLook) {
    const v = l.vary ?? l
    this.column(this.leafA, 0, l.shade, 0)
    this.column(this.leafA, 1, l.base, 0)
    this.column(this.leafA, 2, l.light, 0)
    this.column(this.leafA, 3, l.accent ?? '#ffffff', l.accent ? 1 : 0)
    this.column(this.leafB, 0, v.shade, 0)
    this.column(this.leafB, 1, v.base, 0)
    this.column(this.leafB, 2, v.light, 0)
    this.glow = l.glow ?? 0.5
    return this
  }

  setBark(b: BarkLook) {
    this.column(this.wood, 0, b.dark, BARKS.indexOf(b.style))
    this.column(this.wood, 1, b.light, b.moss ?? 0)
    this.column(this.wood, 2, b.mossColor ?? '#5f7a34', this.snow)
    this.column(this.wood, 3, b.cut ?? '#c9a878', b.relief ?? 0.6)
    return this
  }

  /** Blend toward another look, for slow seasons. */
  lerp(a: PlantLook, b: PlantLook, t: number) {
    for (const k of ['leafA', 'leafB', 'wood'] as const)
      for (let i = 0; i < 16; i++) this[k].elements[i] = a[k].elements[i] + (b[k].elements[i] - a[k].elements[i]) * t
    this.wood.elements[3] = t < 0.5 ? a.wood.elements[3] : b.wood.elements[3]
    return this
  }

  /** Snow resting on this plant on top of the weather, 0..1. */
  get snow() {
    return this.leafB.elements[12]
  }
  set snow(v: number) {
    this.leafB.elements[12] = this.wood.elements[11] = v
  }
  get glow() {
    return this.leafB.elements[13]
  }
  set glow(v: number) {
    this.leafB.elements[13] = v
  }
  /** Bare twigs: the accent marks where snow rests instead of petals. */
  set twigs(v: boolean) {
    this.leafB.elements[14] = v ? 1 : 0
  }

  clone(): PlantLook {
    const l = new PlantLook()
    l.leafA.copy(this.leafA)
    l.leafB.copy(this.leafB)
    l.wood.copy(this.wood)
    l.motion.copy(this.motion)
    return l
  }
}
