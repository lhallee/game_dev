import { clamp, hypot, lerp, Rng, smoothstep, TAU } from '@gf/core'
import { Quaternion, Vector3 } from 'three'
import { B, bone, SIDES, type Side, sideSign } from '../bones.ts'
import type { Body } from './body.ts'
import type { HeadBuild } from './head.ts'
import { armTube, buildFoot, legTube, torsoTube } from './limbs.ts'
import { type MeshBuilder, mixSkin, type Paint, type PatternName, paint, rgb, type Skin, scaleRgb, strongest } from './mesh.ts'
import { type Collar, FEEL, type FeelName, offSheet, type Padding, type Sheet, type SheetSet, sheetSkin } from './sheet.ts'
import { AXES, blob, facing, type Surface, shell, strap, type Trim } from './shell.ts'

/** What cloth is made of: how it shines, how it's woven, and how it moves. */
export const FABRICS = {
  linen: { roughness: 0.88, metalness: 0, pattern: 'weave', thin: 0.25, feel: 'cloth' },
  wool: { roughness: 0.96, metalness: 0, pattern: 'knit', thin: 0.05, feel: 'heavy' },
  felt: { roughness: 0.98, metalness: 0, pattern: 'plain', thin: 0, feel: 'heavy' },
  silk: { roughness: 0.42, metalness: 0, pattern: 'plain', thin: 0.4, feel: 'silk' },
  velvet: { roughness: 0.7, metalness: 0, pattern: 'plain', thin: 0, feel: 'heavy' },
  leather: { roughness: 0.55, metalness: 0, pattern: 'leather', thin: 0, feel: 'leather' },
  hide: { roughness: 0.85, metalness: 0, pattern: 'leather', thin: 0.05, feel: 'leather' },
  fur: { roughness: 1, metalness: 0, pattern: 'fur', thin: 0.1, feel: 'heavy' },
  steel: { roughness: 0.34, metalness: 1, pattern: 'metal', thin: 0, feel: 'leather' },
  iron: { roughness: 0.58, metalness: 1, pattern: 'metal', thin: 0, feel: 'leather' },
  gold: { roughness: 0.26, metalness: 1, pattern: 'metal', thin: 0, feel: 'leather' },
  bone: { roughness: 0.6, metalness: 0, pattern: 'bone', thin: 0.05, feel: 'leather' },
  gauze: { roughness: 0.8, metalness: 0, pattern: 'plain', thin: 0.8, feel: 'silk' },
} as const satisfies Record<string, { roughness: number; metalness: number; pattern: PatternName; thin: number; feel: FeelName }>
export type Fabric = keyof typeof FABRICS

export interface ClothLook {
  color: string
  of?: Fabric
  /** Color of the inside. Defaults to a darker version of the outside. */
  lining?: string
  /** A band along the edges. */
  trim?: { color: string; of?: Fabric; width?: number }
}

/** How far down something reaches. Numbers continue the same scale: 0 waist, 1 hip, 2 mid-thigh, 3 knee, 4 mid-calf, 5 ankle. */
export type Length = 'crop' | 'waist' | 'hip' | 'thigh' | 'knee' | 'calf' | 'ankle' | number
const LENGTHS: Record<string, number> = { crop: -0.5, waist: 0, hip: 1, thigh: 2, knee: 3, calf: 4, ankle: 5 }

/** Shirts, tunics, coats, robes, and dresses: anything that covers the torso. */
export interface Top extends ClothLook {
  wear: 'top'
  length?: Length
  /** 0 is close to the body, 1 hangs loose. */
  fit?: number
  /** How much the skirt of it spreads toward the hem. */
  flare?: number
  /** Number of folds around the hem. */
  folds?: number
  /** Opening down the front, in radians on each side. `from` is where it starts: 0 waist, 1 collarbone. */
  open?: { top?: number; bottom?: number; from?: number }
  neck?: 'round' | 'v' | 'high' | 'boat' | 'wrap'
  collar?: 'none' | 'stand' | 'fold' | 'fur' | 'lapel'
  collarColor?: string
  sleeves?: Sleeves | false
  closure?: 'buttons' | 'toggles' | 'laces' | 'none'
  closureColor?: string
  /** A different color for the front panel or yoke. */
  panel?: { color: string; width?: number }
}
export interface Sleeves {
  /** 0 shoulder, 1 elbow, 2 wrist. */
  length?: number
  fit?: number
  /** Widening toward the hand. */
  flare?: number
  /** Fullness at the shoulder. */
  puff?: number
  cuff?: { width?: number; color?: string; of?: Fabric; turned?: boolean }
  color?: string
}
export interface Trousers extends ClothLook {
  wear: 'trousers'
  length?: number
  fit?: number
  /** Gathered at the bottom. */
  gathered?: boolean
}
export interface Skirt extends ClothLook {
  wear: 'skirt'
  length?: Length
  flare?: number
  folds?: number
  /** Splits up the sides or front, 0..1 of the length. */
  slit?: number
  apron?: boolean
  /** Torn hem, 0..1. */
  ragged?: number
}
export interface Boots extends ClothLook {
  wear: 'boots'
  /** 0 shoe, 0.4 ankle boot, 1 knee boot, 1.6 over the knee. */
  height?: number
  sole?: string
  heel?: number
  /** Pointed toe, 0..1. */
  point?: number
  cuff?: { color: string; of?: Fabric; height?: number }
  straps?: number
}
export interface Gloves extends ClothLook {
  wear: 'gloves'
  /** How far up the forearm, 0..1. */
  length?: number
  flare?: number
  fingerless?: boolean
}
export interface Belt extends ClothLook {
  wear: 'belt'
  width?: number
  /** Height: 0 on the hips, 1 at the waist. */
  at?: number
  buckle?: string
  pouches?: number
  /** Tie it as a sash, with hanging ends. */
  sash?: boolean
  slant?: number
}
export interface Cloak extends ClothLook {
  wear: 'cloak'
  length?: Length
  /** How far it wraps toward the front, 0..1. */
  wrap?: number
  flare?: number
  folds?: number
  clasp?: string
  collar?: 'none' | 'fur' | 'stand' | 'hood'
  collarColor?: string
  /** Wear the hood up. */
  hoodUp?: boolean
  /** Torn hem, 0..1. */
  ragged?: number
}
export interface Scarf extends ClothLook {
  wear: 'scarf'
  thickness?: number
  /** Length of the hanging ends in meters. 0 for none. */
  tails?: number
  side?: 'left' | 'right' | 'back' | 'front'
  stripes?: string
}
export interface Armor extends ClothLook {
  wear: 'armor'
  chest?: boolean
  shoulders?: 'both' | 'left' | 'right' | 'none'
  /** Number of overlapping shoulder plates. */
  plates?: number
  arms?: boolean
  legs?: boolean
  hips?: boolean
}
export interface Hat extends ClothLook {
  wear: 'hat'
  style: 'brim' | 'pointed' | 'cap' | 'beret' | 'fur' | 'straw' | 'headband' | 'circlet' | 'crown' | 'kerchief' | 'helm' | 'tricorn'
  brim?: number
  tall?: number
  band?: string
  tilt?: number
  gem?: string
}
export interface Bag extends ClothLook {
  wear: 'bag'
  style: 'satchel' | 'backpack' | 'bedroll' | 'quiver' | 'scroll'
  side?: Side
  strap?: string
}
export interface Jewelry {
  wear: 'jewelry'
  color?: string
  gem?: string
  earrings?: 'stud' | 'drop' | 'hoop' | 'feather'
  necklace?: 'pendant' | 'beads' | 'choker'
  bracelets?: boolean
}
export type Garment = Top | Trousers | Skirt | Boots | Gloves | Belt | Cloak | Scarf | Armor | Hat | Bag | Jewelry

/** Which skin still shows. Arm and leg positions run 0 at the body, 1 at the joint, 2 at the end. */
export interface Coverage {
  torso: boolean
  /** Lowest point covered by tops and highest covered by bottoms, in meters. Skin shows between them. */
  hem: number
  waist: number
  arms: [from: number, to: number]
  legs: [from: number, to: number]
  feet: boolean
  hands: Paint | null
  handOffset: number
  hat: Hat | null
  hood: boolean
}

const cloth = (c: string | readonly [number, number, number], of: Fabric): Paint => {
  const f = FABRICS[of]
  return paint(c, { roughness: f.roughness, metalness: f.metalness, pattern: f.pattern, thin: f.thin })
}
const dark = (hex: string, k = 0.45) => scaleRgb(rgb(hex), k)

const bootTop = (height: number) => (height <= 0.05 ? 3 : height <= 1 ? lerp(1.96, 1.14, height) : lerp(1.14, 0.72, (height - 1) / 0.6))
/** Shade cloth by how deep in a fold it is, so folds read even in flat light. */
const folded = (p: Paint, deep: number): Paint => (deep <= 0 ? p : { ...p, color: scaleRgb(p.color, 1 - 0.34 * deep) })
/** Columns packed toward the front of the body, where necklines and faces are. */
const frontal = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n + (0.4 / TAU) * Math.sin((i / n) * TAU))

/** Whether a garment closes around the hips, or lies on what does, as aprons do. */
const goesAround = (g: Garment): g is Top | Skirt => (g.wear === 'skirt' ? !!g.apron || !g.slit : g.wear === 'top' && !g.open)

/** How cloth below the hips moves, and the heights of its rows from the root down. */
interface Drape {
  sheet: Sheet
  levels: number[]
}
interface Hung {
  yRoot: number
  yHem: number
  off: number
  flare: number
  depth: number
  drape: Drape
  /** A place on top of it, for things that lie there and move with it. */
  on(a: number, y: number, lift: number, out: Vector3): Skin
}

const _spot = new Float64Array(3)
const _way = new Float64Array(6)

/** Dresses a body, piece by piece from the inside out. Each layer sits on top of the ones before it. */
export class Tailor {
  readonly mesh: MeshBuilder
  readonly body: Body
  readonly sheets: SheetSet
  readonly detail: number
  readonly cover: Coverage = {
    torso: false,
    hem: Infinity,
    waist: -Infinity,
    arms: [-0.3, 2],
    legs: [-0.12, 2],
    feet: true,
    hands: null,
    handOffset: 0,
    hat: null,
    hood: false,
  }
  /** Thickness already worn, in meters. */
  private readonly worn = { torso: 0.0025, hips: 0.0025, arms: 0.0025, legs: 0.0025 }
  /** Cloth already hanging from the hips. Whatever comes over it has to stay outside. */
  private readonly hung: Hung[] = []
  /** The lowest hem and the widest flare of what will go around the hips over the garment being made. */
  private ahead = { yHem: Infinity, flare: 0 }
  /** Heights where a later belt or waistband pulls cloth in. */
  private cinched: number[] = []
  private readonly head: HeadBuild
  private readonly rng: Rng
  /** Extra room taken by a cloak, scarf, or pack over the shoulders. */
  private outer = 0
  /** What reaches farthest out around the neck. */
  private collar: Collar | undefined
  /** The cloak, how far off its folds things have to stay, and its points at rest. */
  private cape: { sheet: Sheet; lift: number[]; points: Float64Array } | null = null
  /** How far a cloak that goes on later will reach. */
  private cloaked = { half: 0, yHem: Infinity }
  /** Every pouch so far, and the ones that a cloak went over. */
  private readonly pouches: NonNullable<Padding['gear']> = []
  private covered: Padding['gear']
  /** Where boots begin on the leg, so trousers can stop inside them. */
  private bootTop = 3

  constructor(mesh: MeshBuilder, body: Body, head: HeadBuild, sheets: SheetSet, detail = 1, seed: number | string = 1) {
    this.mesh = mesh
    this.body = body
    this.head = head
    this.sheets = sheets
    this.detail = detail
    this.rng = new Rng(seed)
  }

  /** Leave this much room, in meters, for a body bulkier than the one that was measured. */
  pad(room: number) {
    for (const k of ['torso', 'hips', 'arms', 'legs'] as const) this.worn[k] += room
  }

  /** Put on a whole outfit, in order from the inside out. */
  dress(outfit: readonly Garment[]) {
    const boots = outfit.find((g) => g.wear === 'boots')
    if (boots) this.bootTop = bootTop(boots.height ?? 0.8)
    // Nobody goes without underclothes, whatever the wind does to their robe.
    if (!outfit.some((g) => g.wear === 'trousers')) this.trousers({ wear: 'trousers', color: '#3a3438', fit: 0, length: 0.42 })
    if (this.body.figure > 0.5 && this.body.age > 12 && !outfit.some((g) => g.wear === 'top'))
      this.top({ wear: 'top', color: '#d8cfc0', length: 'crop', fit: 0, neck: 'boat', sleeves: false })
    outfit.forEach((g, i) => {
      const { body } = this
      this.cinched = outfit
        .slice(i + 1)
        .flatMap((o) => (o.wear === 'belt' ? [this.beltY(o.at ?? 0.72)] : o.wear === 'skirt' ? [body.torsoY(0.24), body.torsoY(0.1)] : []))
      this.ahead = { yHem: Infinity, flare: 0 }
      for (const o of outfit.slice(i + 1)) {
        if (!goesAround(o)) continue
        this.ahead.yHem = Math.min(this.ahead.yHem, this.hem(o.length ?? (o.wear === 'skirt' ? 'knee' : 'hip')))
        this.ahead.flare = Math.max(this.ahead.flare, o.flare ?? (o.wear === 'skirt' ? 0.35 : 0.2))
      }
      const cloak = outfit.slice(i + 1).find((o) => o.wear === 'cloak')
      this.cloaked = cloak ? this.reach(cloak) : { half: 0, yHem: Infinity }
      this.wear(g)
    })
  }

  private beltY(at: number) {
    return lerp(this.body.joints[B.leftUpperLeg].y + 0.05 * this.body.k, this.body.torsoY(0.3), at)
  }

  wear(g: Garment) {
    switch (g.wear) {
      case 'top':
        return this.top(g)
      case 'trousers':
        return this.trousers(g)
      case 'skirt':
        return this.skirt(g)
      case 'boots':
        return this.boots(g)
      case 'gloves':
        return this.gloves(g)
      case 'belt':
        return this.belt(g)
      case 'cloak':
        return this.cloak(g)
      case 'scarf':
        return this.scarf(g)
      case 'armor':
        return this.armor(g)
      case 'hat':
        return this.hat(g)
      case 'bag':
        return this.bag(g)
      case 'jewelry':
        return this.jewelry(g)
    }
  }

  /**
   * How far from the body's axis hair must hang to stay outside the clothes:
   * half the width of the torso, and its depth on the side that `a` faces.
   * Zero above the shoulders, where nothing is in the way.
   */
  clearance(): (y: number, a: number) => { x: number; z: number } {
    const { body } = this
    const off = this.worn.torso + this.outer + 0.01
    const p = new Vector3()
    const out = { x: 0, z: 0 }
    const top = body.torsoTop
    const k = body.k
    const { collar } = this
    const high = collar ? Math.max(0, collar.up + collar.size - 0.02 * k) : 0
    const thick = collar ? Math.max(0, collar.off + collar.size + 0.012 - off) : 0
    return (y, a) => {
      const near = smoothstep(top + 0.05 * k + high, top - 0.03 * k + high, y)
      if (near <= 0) {
        out.x = out.z = 0
        return out
      }
      const at = Math.min(y, top)
      // In front, collars are open and lie flat.
      const past = off + thick * smoothstep(top - 0.15 * k, top - 0.02 * k, y) * smoothstep(-0.3, 0.3, Math.cos(a))
      out.x = body.torso(at, Math.PI / 2, past, p).x * near
      out.z = Math.cos(a) > 0 ? body.torso(at, 0, past, p).z * near : body.torso(at, Math.PI, past, p).z * near
      return out
    }
  }

  private around(c: Collar) {
    if (!this.collar || c.off + c.size > this.collar.off + this.collar.size) this.collar = c
  }

  /** How thick everything put on so far is, for cloth and hair to stay outside of. */
  get padding(): Padding {
    const { torso, arms, legs } = this.worn
    return { torso, arms, legs, collar: this.collar, gear: this.covered }
  }

  /** The cloak, for hair to lie on. In a hood, hair stays under it. */
  get mantle(): NonNullable<Sheet['over']> {
    return this.cape && !this.cover.hood ? [{ sheet: this.cape.sheet, lift: this.cape.lift }] : []
  }

  /** Bring a place out of the cloak, if one is worn there, until it's `gap` meters over its folds. */
  private overCape(p: Vector3, gap: number) {
    if (!this.cape) return
    const { sheet, lift, points } = this.cape
    _spot.set([p.x, p.y, p.z])
    const held = offSheet(sheet, points, 0, _spot, _way)
    if (!held) return
    const r = Math.min(Math.floor(_way[3]), sheet.rows - 1)
    const more = held * Math.max(0, lerp(lift[r], lift[r + 1], _way[3] - r) + gap - _way[4])
    p.x += _way[0] * more
    p.y += _way[1] * more
    p.z += _way[2] * more
  }

  private n(x: number, min = 3) {
    return Math.max(min, Math.round(x * this.detail))
  }

  /** Height above the ground of a length name. */
  private hem(l: Length): number {
    const b = this.body
    const j = b.joints
    const at = typeof l === 'number' ? l : LENGTHS[l]
    const stops = [
      b.torsoY(0.46),
      b.torsoY(0.3),
      j[B.leftUpperLeg].y - 0.02 * b.k,
      lerp(j[B.leftUpperLeg].y, j[B.leftLowerLeg].y, 0.52),
      j[B.leftLowerLeg].y - 0.02 * b.k,
      lerp(j[B.leftLowerLeg].y, j[B.leftFoot].y, 0.52),
      j[B.leftFoot].y + 0.012 * b.k,
    ]
    const i = clamp(at + 1, 0, 6)
    const i0 = Math.min(5, Math.floor(i))
    return lerp(stops[i0], stops[i0 + 1], i - i0)
  }

  /**
   * The part of a garment below the hips: hangs from the body, spreads, folds,
   * and moves. Returns a surface where v = 0 is the hem and v = 1 is the root.
   */
  private hanging(
    name: string,
    o: {
      yRoot: number
      yHem: number
      off: number
      flare: number
      folds: number
      depth: number
      feel: FeelName
      gap?: (v: number) => number
      cols?: number
      hemShape?: (a: number) => number
      behind?: boolean
    },
  ): { surface: Surface; crease: (u: number, v: number) => number } {
    const { body } = this
    const k = body.k
    const wide = body.joints[B.leftUpperLeg].y - 0.01 * k
    const gap = o.gap ?? (() => 0)
    const closed = !o.gap
    const len = o.yRoot - o.yHem
    const cols = o.cols ?? (closed ? 12 : 11)
    const angle = (u: number, v: number) => {
      const g = gap(v)
      return closed ? u * TAU : o.behind ? lerp(g, TAU - g, u) : lerp(Math.PI + g, Math.PI * 3 - g, u)
    }
    const hip = body.joints[B.rightUpperLeg]
    const knee = body.joints[B.rightLowerLeg]
    const wave = (a: number) =>
      Math.cos(a * o.folds + 0.7 * Math.sin(a * 2 + 1)) * 0.74 + Math.cos(a * Math.round(o.folds * 0.5) + 1.3) * 0.26
    const grown = (down: number) => smoothstep(0.02, 0.85, down)
    const falls = (flare: number, drop: number) => flare * drop + 0.012 * k * smoothstep(0, 0.12 * k, drop)
    // A short hem has no room for deep folds.
    const depth = o.depth * lerp(0.3, 1, smoothstep(0.04 * k, 0.3 * k, len))
    const under = [...this.hung]
    /** How much farther out this layer lies than the innermost one. */
    const layer = under.length ? Math.max(0, o.off - under[0].off) : 0
    /** Folds go in as well as out. This keeps both the cloth's own and those of the layers beneath clear of each other. */
    const roomAt = (y: number) => {
      const inward = 0.65 * depth * grown(Math.min(1, (o.yRoot - y) / len))
      let room = inward
      for (const h of under) {
        const folds = 1.35 * h.depth * grown((h.yRoot - Math.max(y, h.yHem)) / (h.yRoot - h.yHem))
        room = Math.max(room, folds + inward + 0.006 * k)
      }
      return room
    }
    const hang = (a: number, y: number, lift: number, fold: number, out: Vector3, flare = o.flare) => {
      const down = Math.min(1, (o.yRoot - y) / len)
      const drop = Math.max(0, wide - y)
      let spread = falls(flare, drop)
      // Past the end of what is underneath, cloth falls straight from there.
      for (const h of under) spread = Math.max(spread, falls(h.flare, Math.max(0, wide - Math.max(y, h.yHem))) + h.off - o.off)
      const room = roomAt(y)
      const clear = under.length ? room * smoothstep(0, 0.04 * k, o.yRoot - y) : 0
      // Above the widest part of the hips it follows the body. Below, it falls straight and spreads.
      const c = new Vector3()
      if (y >= wide) body.torso(y, a, o.off + clear + lift, out)
      else {
        body.torso(wide, a, o.off + clear + lift, out)
        const s = Math.sin(a)
        const cz = Math.cos(a)
        out.x += s * spread
        out.z += cz * spread * 0.9
        out.y = y
      }
      // Never tighter than at the root, so a full skirt doesn't cling to the waist.
      body.torso(o.yRoot, a, o.off + lift, c)
      out.x = Math.abs(c.x) > Math.abs(out.x) ? c.x : out.x
      // Clear both legs and whatever they wear.
      const t = (hip.y - y) / (hip.y - knee.y)
      if (t > -0.4) {
        const leg = body.legShape(clamp(t, 0.05, 2))
        const past = this.worn.legs + 0.005 + lift + room + layer
        const ex = Math.abs(hip.x) + leg.x + leg.across + past
        const ez = leg.deep + 0.006 * k + past
        const inside = (Math.abs(out.x / ex) ** 2.6 + Math.abs((out.z - leg.z) / ez) ** 2.6) ** (1 / 2.6)
        // Not at the root, which is sewn to the part above.
        const need = smoothstep(-0.4, -0.05, t) * smoothstep(0, 0.05 * k, o.yRoot - y)
        if (inside < 1 && inside > 1e-3) {
          out.x = lerp(out.x, out.x / inside, need)
          out.z = lerp(out.z, leg.z + (out.z - leg.z) / inside, need)
        }
      }
      const push = (wave(a) + 0.35) * depth * grown(down) * fold
      out.x += Math.sin(a) * push
      out.z += Math.cos(a) * push
      if (o.hemShape) out.y += o.hemShape(a) * down * down
      return out
    }
    // Layers that go around the hips move as one. Each on its own, the inner one would come through the outer one.
    let drape = under.findLast((h) => h.drape.sheet.closed && h.drape.levels[h.drape.sheet.rows] <= o.yHem + 1e-3)?.drape
    if (!drape) {
      const low = closed ? Math.min(o.yHem, this.ahead.yHem) : o.yHem
      const flare = closed ? Math.max(o.flare, this.ahead.flare) : o.flare
      // The first row lies over the bend of the hips, where a thigh pushes hardest.
      const bend = Math.min(o.yRoot - low, 0.085 * k)
      const rest = o.yRoot - bend - low
      const more = rest < 0.02 * k ? 0 : clamp(Math.round(rest / (0.13 * k)), 1, 6)
      const levels = [o.yRoot, ...Array.from({ length: more + 1 }, (_, i) => o.yRoot - bend - (more ? (i / more) * rest : rest))]
      const rows = levels.length - 1
      const points: Vector3[] = []
      const anchor: Skin[] = []
      levels.forEach((y, r) => {
        for (let c = 0; c < cols; c++) {
          const a = angle(closed ? c / cols : c / (cols - 1), 1 - Math.min(1, (o.yRoot - y) / len))
          const p = hang(a, y, 0, 0, new Vector3(), flare)
          points.push(p)
          if (r === 0) anchor.push(this.hipSkin(p))
        }
      })
      const room = levels.map((y) => Math.max(layer, roomAt(y)))
      drape = {
        sheet: this.sheets.add({ name, cols, rows, closed, points, anchor, feel: FEEL[o.feel], avoid: ['legs'], room }),
        levels,
      }
    }
    const { sheet, levels } = drape
    /** Bones for a place at angle `a`, which is `u` of the way across an open sheet. */
    const skinAt = (a: number, u: number, y: number, out: Vector3): Skin => {
      const i = levels.findIndex((l) => l <= y)
      const r = i < 0 ? sheet.rows : i === 0 ? 0 : i - (y - levels[i]) / (levels[i - 1] - levels[i])
      const c = sheet.closed ? (a / TAU) * sheet.cols : u * (sheet.cols - 1)
      return mixSkin(this.hipSkin(out), sheetSkin(sheet, c, r), smoothstep(0, 0.55, r))
    }
    const surface: Surface = (u, v, lift, out) => {
      const a = angle(u, v)
      const y = o.yRoot - (1 - v) * len
      hang(a, y, lift, 1, out)
      return skinAt(a, u, y, out)
    }
    this.hung.push({
      ...o,
      depth,
      drape,
      on: (a, y, lift, out) => {
        const at = Math.max(y, o.yHem)
        const v = clamp(1 - (o.yRoot - at) / len, 0, 1)
        hang(a, at, lift + 1.35 * depth * grown(1 - v), 0, out)
        out.y += y - at
        const [from, to] = [angle(0, v), angle(1, v)]
        return skinAt(a, clamp((a + (a < from ? TAU : 0) - from) / (to - from), 0, 1), y, out)
      },
    })
    const crease = (u: number, v: number) => clamp(-wave(angle(u, v)) * 0.8 + 0.1, 0, 1) * grown(1 - v)
    return { surface, crease }
  }

  /** Bones for cloth at hip height: mostly the pelvis, so skirts don't stretch with each thigh. */
  private hipSkin(p: Vector3): Skin {
    const b = this.body
    const j = b.joints
    const up = smoothstep(j[B.spine].y - 0.03 * b.k, j[B.spine].y + 0.05 * b.k, p.y)
    if (up > 0) return b.torsoSkin(p.y, p.x)
    return [[B.hips, 1]]
  }

  private top(g: Top) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'linen'
    const fabric = FABRICS[of]
    const fit = g.fit ?? 0.3
    const under = this.worn.torso
    const thick = lerp(0.003, 0.0055, fabric.feel === 'heavy' ? 1 : 0)
    const off = (y: number) => {
      // Loose cloth hangs from the chest and shoulders, so the waist gets the most room.
      const waist = Math.exp(-(((y - body.torsoY(0.3)) / (0.17 * k)) ** 2))
      let loose = 0.006 + 0.026 * waist
      for (const c of this.cinched) loose *= 1 - 0.86 * Math.exp(-(((y - c) / (0.042 * k)) ** 2))
      return under + thick + fit * loose * k
    }
    const yHem = this.hem(g.length ?? 'hip')
    const root = body.joints[B.leftUpperLeg].y + 0.055 * k
    const hangs = yHem < root - 0.05 * k
    // Overlaps the part that hangs a little, or light shows through the seam.
    const base = hangs ? root - 0.006 * k : yHem
    const neckY = body.torsoTop
    const main = cloth(g.color, of)
    const lining = cloth(g.lining ? rgb(g.lining) : dark(g.color), of === 'fur' ? 'hide' : of)
    const from = g.open?.from ?? 1
    const gapAt = (y: number) => {
      if (!g.open) return 0
      const chest = body.torsoY(from)
      const above = g.open.top ?? 0
      const below = g.open.bottom ?? 0.12
      const t = smoothstep(body.torsoY(0.22), body.torsoY(0.02), y)
      return y > chest ? 0 : lerp(above, below, t)
    }
    const isOpen = !!g.open
    const necks = {
      round: (d: number) => 0.012 + 0.02 * Math.exp(-((d / 0.9) ** 2)),
      v: (d: number) => 0.006 + 0.105 * Math.max(0, 1 - Math.abs(d) / 0.62),
      high: () => 0,
      boat: (d: number) => 0.022 + 0.012 * Math.cos(d) ** 2,
      wrap: (d: number) => 0.008 + 0.075 * Math.max(0, 1 - Math.abs(d - 0.12) / 0.6),
    }
    const drop = necks[g.neck ?? 'round']
    const topAt = (a: number) => {
      const d = Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))
      return neckY - 0.004 * k - (drop as (d: number) => number)(d) * k
    }
    const cols = this.n(36, 10)
    const bodySurface: Surface = (u, v, lift, out) => {
      const probe = lerp(base, neckY, v)
      const gg = gapAt(probe)
      const a = isOpen ? lerp(Math.PI + gg, Math.PI * 3 - gg, u) : u * TAU
      const y = lerp(base, topAt(a), v)
      body.torso(y, a, off(y) + lift, out)
      return body.torsoSkin(y, out.x)
    }
    const trims: Trim[] = []
    const tr = g.trim
    if (tr && isOpen) {
      const w = (tr.width ?? 0.022) * 1.3
      trims.push(
        { edge: 'left', width: w, paint: cloth(tr.color, tr.of ?? of) },
        { edge: 'right', width: w, paint: cloth(tr.color, tr.of ?? of) },
      )
    }
    if (tr && !isOpen) trims.push({ edge: 'top', width: 0.05, paint: cloth(tr.color, tr.of ?? of) })
    if (tr && !hangs) trims.push({ edge: 'bottom', width: 0.06, paint: cloth(tr.color, tr.of ?? of) })
    const start = mesh.count
    shell(mesh, bodySurface, {
      cols,
      us: isOpen ? undefined : frontal(cols),
      rows: this.n(18, 7),
      paint: main,
      lining,
      thickness: thick,
      rims: hangs ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right'],
      trims,
    })
    if (hangs) {
      const folds = g.folds ?? Math.round(lerp(6, 11, clamp(g.flare ?? 0.2, 0, 1)))
      const { surface, crease } = this.hanging(`${g.wear}-skirt`, {
        yRoot: root,
        yHem,
        off: off(root),
        flare: g.flare ?? 0.2,
        folds,
        depth: (0.008 + 0.03 * (g.flare ?? 0.2)) * k * (1 + fit),
        feel: fabric.feel,
        gap: isOpen ? (v) => gapAt(lerp(yHem, root, v)) : undefined,
      })
      const bands: Trim[] = tr
        ? [{ edge: 'bottom', width: ((tr.width ?? 0.022) * 1.6) / (root - yHem), paint: cloth(tr.color, tr.of ?? of) }]
        : []
      if (tr && isOpen) bands.push(...trims.filter((t) => t.edge === 'left' || t.edge === 'right'))
      const rows = this.n(clamp((root - yHem) / 0.045, 5, 20), 3)
      shell(mesh, surface, {
        cols: this.n(Math.max(44, folds * 5), 12),
        rows,
        paint: (u, v) => folded(main, crease(u, v)),
        lining,
        thickness: thick,
        rims: ['bottom', 'left', 'right'],
        trims: bands,
      })
    }
    const torsoEnd = mesh.count

    if (g.panel) {
      const w = g.panel.width ?? 0.5
      const face: Surface = (u, v, lift, out) => {
        const a = Math.PI + (u - 0.5) * 2 * w * lerp(1, 0.72, v)
        const y = lerp(base, topAt(a) - 0.004, v)
        body.torso(y, a, off(y) + 0.002 + lift, out)
        return body.torsoSkin(y, out.x)
      }
      shell(mesh, face, { cols: this.n(10), rows: this.n(12), paint: cloth(g.panel.color, of) })
    }

    // --- sleeves ---
    if (g.sleeves !== false) {
      const sl = g.sleeves ?? {}
      const end = sl.length ?? 2
      const sfit = sl.fit ?? fit
      const flare = sl.flare ?? 0
      const puff = sl.puff ?? 0
      const armOff = this.worn.arms + thick
      const sleevePaint = sl.color ? cloth(sl.color, of) : main
      const t0 = -0.26
      const weldParts: [number, number][] = [[start, torsoEnd]]
      const lift0 = (t: number) => {
        const along = smoothstep(0.1, 2, t)
        return (
          armOff +
          sfit * (0.004 + 0.012 * Math.sin(Math.min(1, along) * Math.PI) ** 0.7) * k +
          flare * 0.075 * k * smoothstep(0.75, 2, t) ** 1.6 +
          puff * 0.035 * k * Math.exp(-(((t - 0.22) / 0.26) ** 2)) * smoothstep(-0.1, 0.1, t)
        )
      }
      for (const side of SIDES) {
        const s: Surface = (u, v, lift, out) => {
          const t = lerp(t0, end, v)
          const a = u * TAU
          // Folds gather inside the elbow and above the cuff.
          const fold =
            sfit *
            0.0035 *
            k *
            Math.sin(t * 34 + Math.sin(a) * 2.2) *
            smoothstep(0.75, 1, t) *
            smoothstep(1.35, 1.05, t) *
            (0.6 - 0.4 * Math.sin(a))
          body.arm(side, t, a, lift0(t) + lift + fold, out)
          // A wide sleeve hangs below the wrist.
          if (flare > 0.4) out.y -= (flare - 0.4) * 0.05 * k * smoothstep(1, 2, t) * Math.max(0, Math.cos(a))
          return body.armSkin(side, Math.min(t, 1.93))
        }
        const from2 = mesh.count
        shell(mesh, s, {
          cols: this.n(16, 7),
          rows: this.n(end > 1 ? 24 : 12, 6),
          paint: sleevePaint,
          lining,
          thickness: thick,
          rims: ['top'],
          flip: side === 'left',
          trims: tr && !sl.cuff && end > 0.4 ? [{ edge: 'top', width: 0.045, paint: cloth(tr.color, tr.of ?? of) }] : [],
        })
        weldParts.push([from2, mesh.count])
        if (sl.cuff) {
          const cw = (sl.cuff.width ?? 0.06) / body.joints[B.rightLowerArm].distanceTo(body.joints[B.rightHand])
          const cp = cloth(sl.cuff.color ?? g.trim?.color ?? g.color, sl.cuff.of ?? of)
          const turned = sl.cuff.turned ?? false
          const cuff: Surface = (u, v, lift, out) => {
            const t = lerp(end - cw, end + 0.015, v)
            body.arm(
              side,
              t,
              u * TAU,
              lift0(t) + 0.004 * k + (turned ? 0.007 * k * (1 - v) : 0.0025 * k * Math.sin(v * Math.PI)) + lift,
              out,
            )
            return body.armSkin(side, Math.min(t, 1.93))
          }
          shell(mesh, cuff, {
            cols: this.n(16, 7),
            rows: 4,
            paint: cp,
            lining,
            thickness: 0.006,
            rims: ['top', 'bottom'],
            flip: side === 'left',
          })
        }
      }
      mesh.weld(weldParts, 0.034 * k)
      this.cover.arms[0] = Math.max(this.cover.arms[0], end)
      this.worn.arms = Math.max(this.worn.arms, armOff + sfit * 0.006 * k)
    }

    // --- collar ---
    const collar = g.collar ?? 'none'
    if (collar !== 'none') {
      const cp = cloth(g.collarColor ?? g.trim?.color ?? g.color, collar === 'fur' ? 'fur' : of)
      if (collar === 'fur') this.furRoll(cp, off(neckY) + 0.004, isOpen ? Math.max(0.25, g.open?.top ?? 0.2) : 0)
      else {
        const half = isOpen ? Math.max(0.12, g.open?.top ?? 0) : collar === 'lapel' ? 0.2 : 0.05
        const high = (collar === 'stand' ? 0.046 : 0.034) * k
        const s: Surface = (u, v, lift, out) => {
          const a = lerp(Math.PI + half, Math.PI * 3 - half, u)
          const rise = collar === 'stand' ? v : v < 0.42 ? v / 0.42 : 1 - ((v - 0.42) / 0.58) * 1.15
          const outward = collar === 'stand' ? 0.004 + v * 0.007 : v < 0.42 ? 0.003 : 0.006 + ((v - 0.42) / 0.58) * 0.034
          body.torso(neckY, a, off(neckY) + outward * k + lift, out)
          const front = Math.max(0, -Math.cos(a))
          out.y = neckY - 0.01 * k + rise * high * lerp(1.18, 0.72, front) - front * 0.012 * k
          return [
            [B.neck, 0.45 * Math.max(0, rise)],
            [B.upperChest, 1 - 0.45 * Math.max(0, rise)],
          ]
        }
        shell(mesh, s, {
          cols: this.n(24, 8),
          rows: collar === 'stand' ? 3 : 6,
          paint: cp,
          lining: collar === 'stand' ? lining : cp,
          thickness: 0.004,
          rims: ['top', 'left', 'right'],
        })
      }
    }

    // --- fastenings down the front ---
    const closure = g.closure ?? 'none'
    if (closure !== 'none') {
      const cp = cloth(g.closureColor ?? '#c9a45c', closure === 'laces' ? 'leather' : 'gold')
      const count = 6
      const lo = hangs ? body.torsoY(0.02) : yHem + 0.02
      const hi = Math.min(topAt(Math.PI) - 0.018 * k, body.torsoY(from) + 0.02)
      const p = new Vector3()
      for (let i = 0; i < count; i++) {
        const y = lerp(lo, hi, i / (count - 1))
        const skin = body.torsoSkin(y, 0.001)
        if (closure === 'buttons') {
          body.torso(y, Math.PI - 0.06, off(y) + 0.003, p)
          blob(mesh, p, [0.007 * k, 0.007 * k, 0.0035 * k], facing(new Vector3(0.12, 0, -1)), cp, skin, { cols: 8, rows: 4 })
        } else {
          const path = Array.from({ length: 7 }, (_, q) => {
            const a = Math.PI + (q / 6 - 0.5) * (closure === 'laces' ? 0.34 : 0.46)
            const slant = closure === 'laces' ? (q / 6 - 0.5) * 0.03 * k * (i % 2 ? 1 : -1) : 0
            const pt = body.torso(y + slant, a, off(y) + 0.003, new Vector3())
            return { p: pt, out: new Vector3(Math.sin(a), 0, Math.cos(a)), skin }
          })
          strap(mesh, path, { width: 0.0075 * k, thick: 0.004 * k, paint: cp, segments: 5 })
          if (closure === 'toggles') {
            body.torso(y, Math.PI, off(y) + 0.007, p)
            blob(mesh, p, [0.02 * k, 0.0055 * k, 0.0055 * k], AXES, cloth('#e6dcc6', 'bone'), skin, { cols: 7, rows: 5 })
          }
        }
      }
    }
    this.cover.torso = true
    this.cover.hem = Math.min(this.cover.hem, yHem)
    this.worn.torso = off(body.torsoY(0.6)) + 0.001
    this.worn.hips = Math.max(this.worn.hips, off(root))
  }

  /** A soft roll of fur around the neck. */
  private furRoll(cp: Paint, off: number, gap: number, size = 0.034) {
    const { body, mesh } = this
    const k = body.k
    const y = body.torsoTop
    // As far as its thickest tufts reach.
    this.around({ size: size * k * 1.33, off, up: -0.006 * k })
    const start = mesh.count
    const first = mesh.index.length
    const c = new Vector3()
    mesh.grid(
      this.n(30, 10),
      9,
      (u, v) => {
        const a = lerp(Math.PI + gap, Math.PI * 3 - gap, u)
        const front = Math.max(0, -Math.cos(a))
        body.torso(y - 0.012 * k, a, off, c)
        const r = size * k * (1 + 0.16 * Math.sin(u * 61) * Math.sin(v * 17)) * smoothstep(0, 0.07, Math.min(u, 1 - u) + 0.012)
        const q = v * TAU
        const p = new Vector3(
          c.x + Math.sin(a) * Math.cos(q) * r * 1.15,
          c.y + 0.006 * k + Math.sin(q) * r - front * 0.028 * k,
          c.z + Math.cos(a) * Math.cos(q) * r * 1.15,
        )
        return mesh.vertex(p, u * 6, v * 2, cp, [
          [B.upperChest, 0.75],
          [B.neck, 0.25],
        ])
      },
      true,
    )
    mesh.outward(start, first)
    mesh.smooth(start, first)
  }

  private trousers(g: Trousers) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'linen'
    const main = cloth(g.color, of)
    const fit = g.fit ?? 0.35
    // Inside boots there's no need for cloth nobody sees.
    const end = Math.min(g.length ?? 1.95, this.bootTop + 0.14)
    const base = this.worn.legs + 0.003
    const parts: [number, number][] = []
    let from = mesh.count
    torsoTube(mesh, body, body.torsoBottom, body.torsoY(0.3), {
      offset: base + fit * 0.004 * k,
      paint: main,
      cols: this.n(26, 10),
      rows: this.n(9, 5),
    })
    parts.push([from, mesh.count])
    const lift = (t: number) => {
      const loose = fit * (0.006 + 0.02 * smoothstep(0.1, 0.7, t)) * k
      const gather = g.gathered ? 0.032 * fit * k * smoothstep(1, 1.6, t) * (1 - smoothstep(end - 0.16, end, t)) : 0
      return base + loose * (g.gathered ? 1 - smoothstep(end - 0.14, end, t) : 1) + gather
    }
    for (const side of SIDES) {
      from = mesh.count
      const s: Surface = (u, v, l, out) => {
        const t = lerp(-0.14, end, v)
        const a = u * TAU
        const fold =
          fit *
          0.004 *
          k *
          Math.sin(t * 30 + Math.cos(a) * 2) *
          (smoothstep(0.7, 0.95, t) * smoothstep(1.4, 1.05, t) + smoothstep(1.55, 1.85, t))
        body.leg(side, t, a, lift(t) + l + fold, out)
        return body.legSkin(side, Math.min(t, 1.9))
      }
      shell(mesh, s, {
        cols: this.n(18, 8),
        rows: this.n(28, 8),
        paint: main,
        lining: cloth(dark(g.color), of),
        thickness: 0.003,
        rims: ['top'],
        flip: side === 'left',
        trims: g.trim ? [{ edge: 'top', width: 0.04, paint: cloth(g.trim.color, g.trim.of ?? of) }] : [],
      })
      parts.push([from, mesh.count])
    }
    mesh.weld(parts, 0.04 * k)
    this.cover.legs[0] = Math.max(this.cover.legs[0], end)
    this.cover.waist = Math.max(this.cover.waist, body.torsoY(0.3))
    this.worn.legs = base + fit * 0.012 * k
    this.worn.torso = Math.max(this.worn.torso, base + fit * 0.003 * k)
  }

  private skirt(g: Skirt) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'linen'
    const fabric = FABRICS[of]
    const main = cloth(g.color, of)
    const lining = cloth(g.lining ? rgb(g.lining) : dark(g.color), of)
    const off = Math.max(this.worn.torso, this.worn.hips) + 0.003
    const waist = body.torsoY(0.26)
    const root = body.joints[B.leftUpperLeg].y + 0.05 * k
    const yHem = this.hem(g.length ?? 'knee')
    const flare = g.flare ?? 0.35
    const slit = g.slit ?? 0
    const gap = g.apron ? () => 1.9 : slit > 0 ? (v: number) => 0.02 + 0.5 * slit * (1 - v) : undefined
    const folds = g.folds ?? 14
    const { surface, crease } = this.hanging(g.apron ? 'apron' : 'skirt', {
      yRoot: root,
      yHem,
      off,
      flare,
      folds,
      depth: (0.008 + 0.034 * flare) * k,
      feel: fabric.feel,
      gap,
      // An apron covers the front and opens behind.
      behind: g.apron,
      cols: g.apron ? 5 : undefined,
    })
    const tr = g.trim
    const rag = g.ragged ?? 0
    const torn = Array.from({ length: rag > 0 ? 40 : 0 }, () => this.rng.float())
    const hem: Surface = (u, v, lift, p) => {
      const skin = surface(u, v, lift, p)
      const i = Math.floor(u * 39)
      if (rag > 0) p.y += smoothstep(0.45, 0, v) * rag * (root - yHem) * 0.5 * lerp(torn[i], torn[i + 1] ?? 0, u * 39 - i) ** 1.5
      return skin
    }
    shell(mesh, hem, {
      cols: this.n(g.apron ? 20 : Math.max(48, folds * 5), 14),
      rows: this.n(clamp((root - yHem) / 0.045, 5, 20), 3),
      paint: (u, v) => folded(main, crease(u, v)),
      lining,
      thickness: 0.004,
      rims: ['bottom', 'left', 'right'],
      trims: tr ? [{ edge: 'bottom', width: ((tr.width ?? 0.022) * 1.6) / (root - yHem), paint: cloth(tr.color, tr.of ?? of) }] : [],
    })
    torsoTube(mesh, body, root - 0.008 * k, waist, { offset: off + 0.001, paint: main, cols: this.n(28, 10), rows: 5 })
    const band = cloth(tr?.color ?? g.color, tr?.of ?? of)
    torsoTube(mesh, body, waist - 0.028 * k, waist, {
      offset: (v) => off + 0.004 * k * Math.sin(v * Math.PI) ** 0.4,
      paint: band,
      cols: this.n(28, 10),
      rows: 4,
    })
    if (!g.apron) this.cover.waist = Math.max(this.cover.waist, waist)
    this.worn.torso = Math.max(this.worn.torso, off + 0.004)
  }

  private boots(g: Boots) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'leather'
    const main = cloth(g.color, of)
    const height = g.height ?? 0.8
    const sole = g.sole ? cloth(g.sole, 'leather') : { ...cloth(dark(g.color, 0.4), 'leather') }
    const top = bootTop(height)
    const off = Math.max(0.0065, height > 0.2 ? this.worn.legs * 0.55 + 0.004 : 0)
    for (const side of SIDES) {
      const from = mesh.count
      buildFoot(mesh, body, side, main, { offset: 0.0055, sole, heel: g.heel ?? 0.008, point: g.point ?? 0, detail: this.detail })
      const footEnd = mesh.count
      if (height > 0.05) {
        const s: Surface = (u, v, lift, out) => {
          const t = lerp(top, 2.06, v)
          const a = u * TAU
          const slack = 0.006 * k * smoothstep(0.5, 0, v) + 0.0028 * k * Math.sin(v * 23 + Math.sin(a) * 1.4) * smoothstep(0.55, 0.85, v)
          body.leg(side, Math.min(t, 2), a, off * k + slack + lift, out)
          if (t > 2) out.y -= (t - 2) * 0.3 * k
          return body.legSkin(side, Math.min(t, 1.985))
        }
        shell(mesh, s, {
          cols: this.n(18, 8),
          rows: this.n(16, 5),
          paint: main,
          lining: cloth(dark(g.color, 0.35), 'hide'),
          thickness: 0.005,
          rims: ['bottom'],
          flip: side === 'left',
          trims: g.trim ? [{ edge: 'bottom', width: 0.05, paint: cloth(g.trim.color, g.trim.of ?? of) }] : [],
        })
        mesh.weld(
          [
            [from, footEnd],
            [footEnd, mesh.count],
          ],
          0.03 * k,
        )
        if (g.cuff) {
          const fur = (g.cuff.of ?? 'fur') === 'fur'
          const h = (g.cuff.height ?? 0.05) / 0.4
          const c: Surface = (u, v, lift, out) => {
            const t = top - 0.02 + v * h
            const puff = (fur ? 0.017 : 0.007) * k * Math.sin(clamp(v, 0.02, 0.98) * Math.PI) ** 0.5
            const tuft = fur ? 0.004 * k * Math.sin(u * 47) * Math.sin(v * 9) : 0
            body.leg(side, t, u * TAU, off * k + 0.004 * k + puff + tuft + lift, out)
            return body.legSkin(side, t)
          }
          shell(mesh, c, { cols: this.n(24, 8), rows: 6, paint: cloth(g.cuff.color, g.cuff.of ?? 'fur'), flip: side === 'left' })
        }
        for (let i = 0; i < (g.straps ?? 0); i++) {
          const t = lerp(1.93, top + 0.12, i / Math.max(1, g.straps ?? 1))
          const path = Array.from({ length: 16 }, (_, q) => {
            const a = (q / 16) * TAU
            const p = body.leg(side, t, a, off * k + 0.004 * k, new Vector3())
            const c = body.leg(side, t, a, 0, new Vector3())
            return { p, out: p.clone().sub(c).setY(0).normalize(), skin: body.legSkin(side, t) }
          })
          if (side === 'left') path.reverse()
          strap(mesh, path, { width: 0.016 * k, thick: 0.004 * k, paint: cloth(dark(g.color, 0.55), 'leather'), closed: true, segments: 5 })
        }
      }
    }
    this.cover.feet = false
    this.cover.legs[1] = Math.min(this.cover.legs[1], top + 0.12)
  }

  private gloves(g: Gloves) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'leather'
    if (!g.fingerless) {
      this.cover.hands = cloth(g.color, of)
      this.cover.handOffset = 0.0014
    }
    const len = g.length ?? 0.25
    const off = this.worn.arms + 0.004
    const flare = g.flare ?? 0.2
    for (const side of SIDES) {
      const s: Surface = (u, v, lift, out) => {
        const t = lerp(2 - len * 0.9, g.fingerless ? 2.02 : 2.0, v)
        body.arm(side, Math.min(2, t), u * TAU, off * lerp(1, 0.7, v) + flare * 0.028 * k * (1 - v) ** 1.5 + lift, out)
        return body.armSkin(side, Math.min(t, 1.93))
      }
      shell(mesh, s, {
        cols: this.n(16, 7),
        rows: this.n(7, 3),
        paint: cloth(g.color, of),
        lining: cloth(dark(g.color, 0.4), 'hide'),
        thickness: 0.004,
        rims: ['bottom', 'top'],
        flip: side === 'left',
        trims: g.trim ? [{ edge: 'bottom', width: 0.16, paint: cloth(g.trim.color, g.trim.of ?? of) }] : [],
      })
    }
    this.cover.arms[1] = Math.min(this.cover.arms[1], 2 - len * 0.9 + 0.12)
  }

  /** Points around the waist, for belts and sashes. */
  private waistPath(at: number, slant: number, off: number, n: number) {
    const { body } = this
    const y0 = this.beltY(at)
    return Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU
      const y = y0 + Math.sin(a) * slant * 0.05 * body.k
      const p = body.torso(y, a, off, new Vector3())
      return { p, out: new Vector3(Math.sin(a), 0, Math.cos(a)), skin: this.hipSkin(p) }
    })
  }

  private belt(g: Belt) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? (g.sash ? 'linen' : 'leather')
    const w = (g.width ?? (g.sash ? 0.075 : 0.036)) * k
    const off = this.worn.torso + 0.002
    const at = g.at ?? 0.72
    const path = this.waistPath(at, g.slant ?? 0, off, this.n(36, 14))
    const main = cloth(g.color, of)
    strap(mesh, path, { width: w, thick: (g.sash ? 0.011 : 0.006) * k, paint: main, closed: true, segments: g.sash ? 10 : 8 })
    const front = path[Math.round(path.length / 2)]
    if (g.sash) {
      const knot = path[Math.round(path.length * 0.6)]
      blob(mesh, knot.p.clone().addScaledVector(knot.out, 0.012 * k), [0.026 * k, 0.03 * k, 0.016 * k], facing(knot.out), main, knot.skin)
      for (const d of [0, 1])
        this.ribbon(
          `sash-${d}`,
          knot.p
            .clone()
            .addScaledVector(knot.out, 0.014 * k)
            .add(new Vector3((d - 0.5) * 0.02, -0.01, 0)),
          knot.out,
          knot.skin,
          { length: (d ? 0.34 : 0.42) * k, width: 0.052 * k, paint: main, feel: 'cloth', avoid: ['legs'] },
        )
    } else {
      const b = cloth(g.buckle ?? '#c7a75a', 'gold')
      const f = facing(front.out)
      const c = front.p.clone().addScaledVector(front.out, 0.006 * k)
      for (const [x, y, sx, sy] of [
        [0, 0.5, 0.5, 0.09],
        [0, -0.5, 0.5, 0.09],
        [0.5, 0, 0.09, 0.56],
        [-0.5, 0, 0.09, 0.56],
        [0, 0, 0.06, 0.45],
      ])
        blob(
          mesh,
          c
            .clone()
            .addScaledVector(f.x, x * w * 1.05)
            .addScaledVector(f.y, y * w * 1.1),
          [sx * w * 1.05, sy * w * 1.1, 0.0045 * k],
          f,
          b,
          front.skin,
          { square: 0.5, cols: 8, rows: 6 },
        )
    }
    for (let i = 0; i < (g.pouches ?? 0); i++) {
      const at2 = path[Math.round(path.length * [0.27, 0.36, 0.7, 0.8][i % 4])]
      this.pouch(at2, dark(g.color, 1.15), 0.034 * k)
    }
    this.worn.torso = Math.max(this.worn.torso, off + 0.001)
  }

  private pouch(at: { p: Vector3; out: Vector3; skin: Skin }, color: [number, number, number], r: number) {
    const f = facing(at.out)
    this.pouches.push({
      at: at.p
        .clone()
        .addScaledVector(at.out, r * 0.2)
        .add(new Vector3(0, -r * 0.65, 0)),
      bone: strongest(at.skin)[0][0],
      size: r * 1.15,
    })
    const c = at.p
      .clone()
      .addScaledVector(at.out, r * 0.55)
      .add(new Vector3(0, -r * 0.75, 0))
    const leather = cloth(color, 'leather')
    blob(this.mesh, c, [r, r * 1.05, r * 0.6], f, leather, at.skin, { square: 0.62, cols: 12, rows: 8 })
    blob(
      this.mesh,
      c
        .clone()
        .add(new Vector3(0, r * 0.45, 0))
        .addScaledVector(at.out, r * 0.12),
      [r * 1.04, r * 0.62, r * 0.58],
      f,
      cloth(scaleRgb(color, 0.8), 'leather'),
      at.skin,
      { square: 0.62, cols: 12, rows: 8 },
    )
    blob(
      this.mesh,
      c
        .clone()
        .addScaledVector(at.out, r * 0.7)
        .add(new Vector3(0, r * 0.02, 0)),
      [r * 0.12, r * 0.12, r * 0.08],
      f,
      cloth('#c7a75a', 'gold'),
      at.skin,
      { cols: 6, rows: 4 },
    )
  }

  /** How far something has to stay off the cloth under it where it hangs, folds and all: at `angles` around the body. */
  private folds({ drape: { sheet, levels }, on }: Hung, angles: readonly number[], gap: number) {
    // Of the same type as those of moving cloth. Otherwise the function they share gets slower for all.
    const points = Float64Array.from(sheet.points.flatMap((p) => p.toArray()))
    const p = new Vector3()
    let most = 0
    return levels.map((y) => {
      for (const a of angles) {
        on(a, y, 0, p)
        _spot.set([p.x, p.y, p.z])
        if (offSheet(sheet, points, 0, _spot, _way) && _way[4] < 1) most = Math.max(most, _way[4])
      }
      return most + gap
    })
  }

  /** A free-hanging strip: sash ends, scarf tails, hair ribbons. */
  ribbon(
    name: string,
    top: Vector3,
    out: Vector3,
    anchor: Skin,
    o: {
      length: number
      width: number
      paint: Paint
      feel: FeelName
      avoid?: Sheet['avoid']
      ends?: Paint
      thick?: number
      spread?: number
      curve?: number
      /** Another strip that it lies on. */
      on?: Sheet
    },
  ) {
    const { k } = this.body
    const rows = clamp(Math.round(o.length / 0.09), 2, 6)
    const f = facing(new Vector3(out.x, 0, out.z))
    const gap = (o.thick ?? 0.004) + 0.005 * k
    const over: Sheet['over'] = o.on ? [{ sheet: o.on, lift: Array(o.on.rows + 1).fill(gap) }] : []
    const under = this.hung.findLast((h) => top.y - o.length < h.yRoot)
    if (under) {
      // Strips swing, so also a little to both sides.
      const a = Math.atan2(top.x, top.z)
      const around = [-0.2, -0.1, 0, 0.1, 0.2].map((turn) => a + turn)
      over.push({ sheet: under.drape.sheet, lift: this.folds(under, around, gap) })
    }
    if (this.cape) over.push({ sheet: this.cape.sheet, lift: this.cape.lift.map((l) => l + gap) })
    const q = new Vector3()
    const at = (u: number, d: number, p: Vector3) => {
      p.copy(top)
        .addScaledVector(f.x, (u - 0.5) * o.width * (1 + (o.spread ?? 0.25) * d))
        .addScaledVector(f.z, (o.curve ?? 0.02) * Math.sin(d * 2.6) + Math.sin(u * TAU) * 0.004 * d)
      p.y -= d * o.length
      if (under && p.y < under.yRoot) {
        under.on(Math.atan2(p.x, p.z), Math.max(p.y, under.yHem), o.on ? gap * 2 : gap, q)
        p.addScaledVector(f.z, Math.max(0, q.sub(p).dot(f.z)))
      }
      this.overCape(p, o.on ? gap * 2 : gap)
      return p
    }
    const points: Vector3[] = []
    for (let r = 0; r <= rows; r++) for (let c = 0; c < 2; c++) points.push(at(c, r / rows, new Vector3()))
    const sheet = this.sheets.add({
      name,
      cols: 2,
      rows,
      closed: false,
      points,
      anchor: [anchor, anchor],
      feel: FEEL[o.feel],
      avoid: o.avoid ?? ['torso', 'legs'],
      over,
    })
    const s: Surface = (u, v, lift, p) => {
      const d = 1 - v
      at(u, d, p).addScaledVector(f.z, lift)
      return mixSkin(anchor, sheetSkin(sheet, u, d * rows), smoothstep(0, 0.3, d * rows))
    }
    shell(this.mesh, s, {
      cols: this.n(5),
      rows: this.n(rows * 4, 4),
      paint: o.paint,
      lining: o.paint,
      thickness: o.thick ?? 0.004,
      trims: o.ends
        ? [
            { edge: [0, 0.12], paint: o.ends },
            { edge: [0.2, 0.26], paint: o.ends },
          ]
        : [],
    })
    return sheet
  }

  /** How far a cloak comes around the front, as an angle from the middle of the back, and how far down. */
  private reach(g: Cloak) {
    return { half: lerp(1.25, 2.72, g.wrap ?? 0.35), yHem: this.hem(g.length ?? 'calf') }
  }

  private cloak(g: Cloak) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'wool'
    const fabric = FABRICS[of]
    const main = cloth(g.color, of)
    const lining = cloth(g.lining ? rgb(g.lining) : dark(g.color, 0.5), of === 'fur' ? 'hide' : of)
    const wrap = g.wrap ?? 0.35
    const flare = g.flare ?? 0.22
    const folds = g.folds ?? 9
    const { half, yHem } = this.reach(g)
    const sh = body.joints[B.rightUpperArm]
    const off = this.worn.torso + 0.008
    const neckY = body.torsoTop
    const armR = body.armShape(0.1).deep + this.worn.arms
    const fallY = sh.y - 0.035 * k
    const hug = (a: number, lift: number, p: Vector3) => {
      // The outline the cloth drapes over: the torso behind, the shoulders at the sides.
      const s = Math.sin(a)
      const c = Math.cos(a)
      const w = Math.abs(sh.x) + armR + 0.04 * k + lift
      const back = body.torso(fallY, 0, off + 0.012 * k + lift).z
      const front = -body.torso(body.torsoY(0.72), Math.PI, off + 0.014 * k + lift).z
      const e = 0.82
      p.set(Math.sign(s) * Math.abs(s) ** e * w, fallY, (c > 0 ? back : front) * Math.sign(c) * Math.abs(c) ** e)
      return p
    }
    const top = 0.24
    const len = fallY - yHem
    const rag = g.ragged ?? 0
    const hemNoise = Array.from({ length: 64 }, () => this.rng.float())
    const wave = (a: number) => Math.cos(a * folds + 0.4 + 0.8 * Math.sin(a * 1.7)) * 0.7 + Math.cos(a * folds * 0.5 + 2) * 0.3
    /** How deep its folds are, `d` of the way from the shoulders to the hem. */
    const depthAt = (d: number) => (0.012 + 0.05 * flare + 0.018 * wrap) * k * smoothstep(0, 0.9, d)
    /** Coats and skirts it has to hang over: the outermost, and each one that reaches below those. */
    const beneath: Hung[] = []
    for (const h of [...this.hung].reverse()) if (beneath.every((b) => h.yHem < b.yHem - 0.02 * k)) beneath.push(h)
    const q = new Vector3()
    const at = (u: number, v: number, lift: number, fold: number, p: Vector3): number => {
      const a = lerp(-half, half, u)
      if (v > 1 - top) {
        // Over the shoulders, from the collar to where it starts to fall.
        const t = 1 - (v - (1 - top)) / top
        body.torso(neckY - 0.006 * k, a, off + lift, p)
        p.y += 0.008 * k
        hug(a, lift, q)
        const arc = Math.sin(t * Math.PI * 0.5)
        p.x = lerp(p.x, q.x, arc)
        p.z = lerp(p.z, q.z, arc)
        p.y = lerp(p.y, q.y, 1 - Math.cos(t * Math.PI * 0.5)) + 0.01 * k * Math.sin(t * Math.PI)
        return a
      }
      const d = 1 - v / (1 - top)
      hug(a, lift, p)
      const drop = d * len
      const spread = flare * drop
      p.x += Math.sin(a) * spread
      p.z += Math.cos(a) * spread * 1.05 + 0.012 * k * d
      p.y -= drop
      const depth = depthAt(d)
      for (const h of beneath) {
        if (p.y >= h.yRoot) continue
        h.on(Math.atan2(p.x, p.z), Math.max(p.y, h.yHem), 0.008 * k + depth * 0.8 + lift, q)
        const more = hypot(q.x, q.z) / (hypot(p.x, p.z) || 1)
        if (more > 1) {
          p.x *= more
          p.z *= more
        }
      }
      p.x += Math.sin(a) * wave(a) * depth * fold
      p.z += Math.cos(a) * wave(a) * depth * fold
      if (rag > 0) {
        const i = Math.floor(u * 63)
        p.y += smoothstep(0.55, 1, d) * rag * len * 0.34 * lerp(hemNoise[i], hemNoise[i + 1] ?? 0, u * 63 - i) ** 1.5
      }
      return a
    }
    // An arm fits between columns that are too far apart, and comes through.
    const cols = Math.max(9, Math.round((half * 2) / 0.46) + 1)
    // The first row goes from the collar over the shoulders, where an arm that swings has to push the cloth along.
    const rows = 1 + clamp(Math.round(len / (0.15 * k)), 2, 6)
    const points: Vector3[] = []
    const anchor: Skin[] = []
    const chest: Skin = [[B.upperChest, 1]]
    const around = Array.from({ length: 24 }, (_, i) => lerp(-half, half, i / 23))
    for (let r = 0; r <= rows; r++)
      for (let c = 0; c < cols; c++) {
        const p = new Vector3()
        at(c / (cols - 1), r === 0 ? 1 : (1 - (r - 1) / (rows - 1)) * (1 - top), 0, 0, p)
        points.push(p)
        if (r === 0) anchor.push(chest)
      }
    const sheet = this.sheets.add({
      name: 'cloak',
      cols,
      rows,
      closed: false,
      points,
      anchor,
      feel: FEEL[fabric.feel],
      avoid: ['torso', 'legs', 'arms'],
      lies: 1,
      over: beneath.map((h) => {
        const lift = this.folds(h, around, 0.008 * k)
        return { sheet: h.drape.sheet, lift: lift.map((l, r) => l + depthAt((fallY - h.drape.levels[r]) / len) * 0.8) }
      }),
    })
    this.covered = [...this.pouches]
    // Hair and scarves lie on it, and on its folds, which its points don't have.
    this.cape = {
      sheet,
      lift: Array.from({ length: rows + 1 }, (_, r) => 0.014 * k + depthAt(Math.max(0, r - 1) / (rows - 1)) * 0.7),
      points: Float64Array.from(points.flatMap((p) => p.toArray())),
    }
    const s: Surface = (u, v, lift, p) => {
      at(u, v, lift, 1, p)
      const r = v > 1 - top ? (1 - v) / top : 1 + (1 - v / (1 - top)) * (rows - 1)
      return mixSkin(chest, sheetSkin(sheet, u * (cols - 1), r), smoothstep(0, 0.5, r))
    }
    const tr = g.trim
    const trims: Trim[] = tr
      ? [
          { edge: 'left', width: 0.022, paint: cloth(tr.color, tr.of ?? of) },
          { edge: 'right', width: 0.022, paint: cloth(tr.color, tr.of ?? of) },
          { edge: 'bottom', width: (tr.width ?? 0.03) / (len + 0.2), paint: cloth(tr.color, tr.of ?? of) },
        ]
      : []
    const vs: number[] = []
    const nd = this.n(20, 5)
    const nt = this.n(9, 4)
    for (let i = 0; i <= nd; i++) vs.push(((1 - top) * i) / nd)
    for (let i = 1; i <= nt; i++) vs.push(1 - top + (top * i) / nt)
    const shade = (u: number, v: number) =>
      folded(main, clamp(-wave(lerp(-half, half, u)) * 0.75 + 0.05, 0, 1) * smoothstep(1 - top, 0.2, v))
    shell(mesh, s, {
      cols: this.n(Math.max(54, folds * 5), 14),
      rows: vs.length - 1,
      vs,
      paint: shade,
      lining,
      thickness: 0.006,
      trims: rag > 0 ? [] : trims,
      rims: ['top', 'bottom', 'left', 'right'],
    })

    const collar = g.collar ?? 'none'
    const gap = Math.max(0.25, Math.PI - half)
    const cp = cloth(g.collarColor ?? g.color, collar === 'fur' ? 'fur' : of)
    if (collar === 'fur') this.furRoll(cp, off + 0.006, gap, 0.044)
    if (collar === 'stand') {
      const c: Surface = (u, v, lift, out) => {
        const a = lerp(Math.PI + gap, Math.PI * 3 - gap, u)
        body.torso(neckY, a, off + (0.006 + v * 0.02) * k + lift, out)
        out.y += -0.008 * k + v * 0.07 * k * lerp(1, 0.55, Math.max(0, -Math.cos(a)))
        return [
          [B.neck, 0.4 * v],
          [B.upperChest, 1 - 0.4 * v],
        ]
      }
      shell(mesh, c, { cols: this.n(26, 8), rows: 4, paint: cp, lining, thickness: 0.005 })
    }
    if (g.hoodUp) this.hoodUp(cp, lining, off, tr ? cloth(tr.color, tr.of ?? of) : null)
    else if (collar === 'hood') this.hoodDown(cp, lining, off + 0.012, gap)
    this.outer = 0.03 * k
    if (g.clasp) {
      const c = cloth(g.clasp, 'gold')
      const y = neckY - 0.03 * k
      const reachA = Math.min(1.2, gap + 0.12)
      const path = Array.from({ length: 11 }, (_, i) => {
        const a = Math.PI + lerp(-reachA, reachA, i / 10)
        const p = body.torso(y - 0.014 * k * Math.cos((i / 10 - 0.5) * Math.PI), a, off + 0.012 * k, new Vector3())
        return { p, out: new Vector3(Math.sin(a), 0, Math.cos(a)), skin: [[B.upperChest, 1]] as Skin }
      })
      strap(mesh, path, { width: 0.009 * k, thick: 0.005 * k, paint: c, segments: 6 })
      for (const i of [1, 9])
        blob(
          mesh,
          path[i].p.clone().addScaledVector(path[i].out, 0.006 * k),
          [0.017 * k, 0.017 * k, 0.008 * k],
          facing(path[i].out),
          c,
          path[i].skin,
          { cols: 10, rows: 6 },
        )
    }
  }

  /** A raised hood: an arch of cloth around the face that narrows to a soft point behind. */
  private hoodUp(cp: Paint, lining: Paint, off: number, trim: Paint | null) {
    const { body, mesh } = this
    const s = this.head.scale
    const o = this.head.origin
    const k = body.k
    const neckY = (body.torsoTop - o.y) / s
    this.cover.hood = true
    const rim = 2.28
    const base = new Vector3()
    const srf: Surface = (u, v, lift, p) => {
      const q = (u - 0.5) * 2 * rim
      const l = lift / s
      // Arches from the brow (v = 0) to the back of the head (v = 1).
      const wide = lerp(0.43, 0.3, v ** 2.2) + 0.03 * Math.sin(v * Math.PI) + l
      const tall = lerp(0.53, 0.42, v ** 1.6) + 0.07 * Math.sin(v * 2.4) + l
      const cy = lerp(0.52, 0.5, v)
      const close = Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.55) / 0.45) ** 2.6))
      const z = lerp(-0.36, 0.57, v ** 0.85) + 0.1 * Math.cos(q) * (1 - v) * -1 + l * v
      const side = Math.sin(q)
      p.set(
        side * wide * (Math.abs(q) > Math.PI / 2 ? lerp(1, 0.78, (Math.abs(q) - Math.PI / 2) / 0.8) : 1) * close,
        cy + Math.cos(q) * tall * lerp(0.5, 1, close),
        z,
      )
      // Soft pleats where the cloth gathers at the back. They end before the seam, or its two sides would come apart.
      p.x += 0.012 * Math.sin(v * 17 + side * 3) * side * smoothstep(0.3, 0.8, v) * smoothstep(1, 0.86, v)
      p.multiplyScalar(s).add(o)
      // The lower edge spreads onto the shoulders.
      const down = smoothstep(1.45, rim, Math.abs(q))
      // Both sides meet in the middle of the back.
      const a = Math.atan2(side * 0.9 * close, lerp(-0.75, 1, v))
      body.torso(body.torsoTop, a, off + 0.022 * k + lift, base)
      base.y = (neckY - 0.03) * s + o.y
      p.lerp(base, down * 0.92)
      const w = 1 - down
      return [
        [B.head, w * 0.85 + 0.001],
        [B.neck, 0.15 * w + 0.35 * down],
        [B.upperChest, 0.65 * down],
      ]
    }
    shell(mesh, srf, {
      cols: this.n(40, 14),
      rows: this.n(16, 7),
      paint: cp,
      lining,
      thickness: 0.007,
      rims: ['bottom', 'top', 'left', 'right'],
      trims: trim ? [{ edge: [0, 0.07], paint: trim }] : [],
      flip: true,
    })
  }

  /** A hood resting on the shoulders. */
  private hoodDown(cp: Paint, lining: Paint, off: number, gap: number) {
    const { body } = this
    const k = body.k
    this.around({ size: 0.044 * k, off: off + 0.05 * k, up: 0.008 * k })
    const y = body.torsoTop
    const s: Surface = (u, v, lift, out) => {
      const a = lerp(Math.PI + gap, Math.PI * 3 - gap, u)
      const back = Math.max(0, Math.cos(a))
      // A roll of cloth that sags into a pocket behind the neck.
      const q = v * 2.5
      const big = (0.026 + 0.05 * back ** 1.4) * k
      body.torso(y - 0.006 * k, a, off + big * (0.45 + Math.sin(q) * 0.75) + lift, out)
      out.y += big * (0.25 - Math.cos(q) * 0.72) - back * 0.02 * k * v + 0.005 * Math.sin(u * 40) * back * k
      return [
        [B.upperChest, 0.8],
        [B.neck, 0.2],
      ]
    }
    shell(this.mesh, s, { cols: this.n(34, 10), rows: this.n(9, 5), paint: cp, lining, thickness: 0.006 })
  }

  private scarf(g: Scarf) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'wool'
    const main = cloth(g.color, of)
    const stripe = g.stripes ? cloth(g.stripes, of) : main
    const r = (g.thickness ?? 0.036) * k
    const off = this.worn.torso
    const neckY = body.torsoTop
    const wraps = 2
    for (let w = 0; w < wraps; w++) {
      const start = mesh.count
      const first = mesh.index.length
      const c = new Vector3()
      mesh.grid(
        this.n(32, 12),
        10,
        (u, v) => {
          const a = u * TAU
          const q = v * TAU
          const front = Math.max(0, -Math.cos(a))
          body.torso(neckY, a, off * 0.6 + r * (0.55 + w * 0.2), c)
          const wob = 1 + 0.09 * Math.sin(a * 3 + w * 2) + 0.05 * Math.sin(a * 7 + w)
          const rr = r * wob * (w ? 0.92 : 1)
          const folds = 1 + 0.1 * Math.sin(q * 4 + a * 2)
          const y = neckY + (w * 0.034 - 0.004) * k - front * (0.028 - w * 0.016) * k + 0.006 * k * Math.sin(a * 2 + w * 1.7)
          const p = new Vector3(
            c.x + Math.sin(a) * Math.cos(q) * rr * 0.78 * folds,
            y + Math.sin(q) * rr * 0.86 * folds,
            c.z + Math.cos(a) * Math.cos(q) * rr * 0.78 * folds,
          )
          return mesh.vertex(p, u * 8, v, main, [
            [B.upperChest, 0.45 - w * 0.2],
            [B.neck, 0.55 + w * 0.2],
          ])
        },
        true,
      )
      mesh.outward(start, first)
      mesh.smooth(start, first)
    }
    this.outer = Math.max(this.outer, r * 0.6)
    this.around({ size: r * 1.1, off: off * 0.6 + r * 0.6, up: 0.012 * k })
    const tail = g.tails ?? 0.42
    const a = { left: Math.PI + 0.55, right: Math.PI - 0.55, back: 0.35, front: Math.PI + 0.2 }[g.side ?? 'left']
    // A cloak that goes on later hides its ends, and has no room for them.
    const tucked = Math.PI - Math.abs(a - Math.PI) < this.cloaked.half + 0.1 && neckY - tail * k > this.cloaked.yHem
    if (tail > 0 && !tucked) {
      const p = body.torso(neckY - 0.012 * k, a, off + r * 1.05, new Vector3())
      const out = new Vector3(Math.sin(a), 0, Math.cos(a))
      const skin: Skin = [[B.upperChest, 1]]
      const chest = g.side === 'back' ? 0.02 : 0.045
      const under = this.ribbon('scarf-a', p, out, skin, {
        length: tail * k,
        width: 0.085 * k,
        paint: main,
        ends: g.stripes ? stripe : undefined,
        feel: FABRICS[of].feel === 'silk' ? 'silk' : 'cloth',
        avoid: ['torso', 'legs'],
        thick: 0.007,
        spread: 0.12,
        curve: chest * k,
      })
      const beside = new Vector3(0.028 * k, -0.004, 0).add(p).addScaledVector(out, 0.012 * k)
      this.ribbon('scarf-b', beside, out, skin, {
        length: tail * 0.72 * k,
        width: 0.08 * k,
        paint: main,
        ends: g.stripes ? stripe : undefined,
        feel: FABRICS[of].feel === 'silk' ? 'silk' : 'cloth',
        avoid: ['torso', 'legs'],
        on: under,
        thick: 0.007,
        spread: 0.12,
        curve: (chest + 0.012) * k,
      })
    }
  }

  private armor(g: Armor) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'steel'
    const main = cloth(g.color, of)
    const inside = cloth(dark(g.color, 0.3), 'leather')
    const edge = g.trim ? cloth(g.trim.color, g.trim.of ?? 'gold') : null
    const trims = (w: number): Trim[] =>
      edge
        ? [
            { edge: 'top', width: w, paint: edge },
            { edge: 'bottom', width: w, paint: edge },
          ]
        : []
    if (g.chest ?? true) {
      const off = this.worn.torso + 0.006
      const lo = body.torsoY(0.27)
      const s: Surface = (u, v, lift, out) => {
        const a = u * TAU
        const front = Math.max(0, -Math.cos(a))
        const hi = body.torsoY(0.93) - front * 0.028 * k - Math.abs(Math.sin(a)) ** 3 * 0.045 * k
        const y = lerp(lo + 0.018 * k * front, hi, v)
        // A plate has a keel down the middle and doesn't follow every curve beneath.
        const keel = 0.012 * k * Math.exp(-((Math.sin(a) / 0.35) ** 2)) * front * Math.sin(v * Math.PI)
        body.torso(y, a, off + 0.006 * k * Math.sin(v * Math.PI) + keel + lift, out)
        const f: Skin = body.torsoSkin(y, out.x * 0.5)
        return f
      }
      shell(mesh, s, {
        cols: this.n(36, 12),
        rows: this.n(14, 6),
        paint: main,
        lining: inside,
        thickness: 0.005,
        trims: trims(0.06),
        rims: ['top', 'bottom'],
      })
      this.worn.torso = off + 0.008 * k
    }
    const which = g.shoulders ?? 'both'
    for (const side of SIDES) {
      if (which !== 'none' && (which === 'both' || which === side)) {
        const n = g.plates ?? 3
        for (let i = 0; i < n; i++) {
          const t0 = -0.1 + i * 0.13
          const t1 = t0 + (i === 0 ? 0.36 : 0.24)
          const s: Surface = (u, v, lift, out) => {
            // Covers the outside of the shoulder and leaves the armpit open.
            const a = Math.PI + (u - 0.5) * 4
            const t = lerp(t0, t1, v)
            const dome = i === 0 ? Math.sqrt(Math.max(0, 1 - (1 - v) ** 2)) : 1
            const flare = 0.006 * v * v
            body.arm(side, t, a, (this.worn.arms + (0.02 - i * 0.0045 + flare) * k) * lerp(0.15, 1, dome) + lift, out)
            if (i === 0) out.y += (1 - v) * 0.018 * k
            const w = lerp(0.35, 0.8, i / n)
            return [
              [bone(side, 'Shoulder'), 1 - w],
              [bone(side, 'UpperArm'), w],
            ]
          }
          shell(mesh, s, {
            cols: this.n(16, 6),
            rows: this.n(i === 0 ? 8 : 4, 3),
            paint: main,
            lining: inside,
            thickness: 0.004,
            flip: side === 'left',
            trims: edge ? [{ edge: 'top', width: i === 0 ? 0.12 : 0.2, paint: edge }] : [],
          })
        }
      }
      if (g.arms) {
        const s: Surface = (u, v, lift, out) => {
          const t = lerp(1.2, 1.92, v)
          body.arm(side, t, u * TAU, this.worn.arms + (0.007 + 0.007 * (1 - v) ** 2) * k + lift, out)
          return body.armSkin(side, Math.min(1.85, t))
        }
        shell(mesh, s, {
          cols: this.n(16, 7),
          rows: this.n(7, 3),
          paint: main,
          lining: inside,
          thickness: 0.004,
          flip: side === 'left',
          trims: trims(0.09),
        })
      }
      if (g.legs) {
        const s: Surface = (u, v, lift, out) => {
          const t = lerp(1.0, 1.86, v)
          const a = u * TAU
          const front = Math.max(0, Math.sin(a))
          body.leg(side, t, a, this.worn.legs + (0.01 + 0.01 * front * (1 - v) ** 3) * k + lift, out)
          out.y += front ** 2 * (1 - v) * 0.035 * k
          return [[bone(side, 'LowerLeg'), 1]]
        }
        shell(mesh, s, {
          cols: this.n(16, 7),
          rows: this.n(8, 4),
          paint: main,
          lining: inside,
          thickness: 0.004,
          flip: side === 'left',
          trims: trims(0.08),
        })
      }
      if (g.hips) {
        const x = sideSign(side)
        for (const [ang, wide] of [
          [Math.PI - x * 0.62, 0.42],
          [Math.PI - x * 1.42, 0.4],
        ]) {
          const s: Surface = (u, v, lift, out) => {
            const a = ang + (u - 0.5) * 2 * wide * lerp(1.12, 1, v)
            const y = lerp(body.joints[B.leftUpperLeg].y - 0.1 * k, body.joints[B.leftUpperLeg].y + 0.06 * k, v)
            const round = 0.02 * k * (1 - v) * (1 - (2 * u - 1) ** 2)
            const beneath = this.hung.at(-1)
            if (beneath) {
              // Sewn to the cloth under it, or that would swallow it.
              const skin = beneath.on(a, y, (0.006 + 0.008 * (1 - v)) * k + lift, out)
              out.y -= round
              return skin
            }
            const probe = Math.max(y, body.joints[B.leftUpperLeg].y)
            body.torso(probe, a, this.worn.torso + (0.012 + 0.022 * (1 - v)) * k + lift, out)
            out.y = y - round
            return [
              [B.hips, 0.45 + 0.4 * v],
              [bone(side, 'UpperLeg'), 0.55 - 0.4 * v],
            ]
          }
          shell(mesh, s, { cols: this.n(8, 4), rows: this.n(6, 3), paint: main, lining: inside, thickness: 0.004, trims: trims(0.1) })
        }
      }
    }
    if (which !== 'none') this.worn.arms += 0.002
  }

  /** The outline of head and hair at a height in head lengths, for things that sit on it. */
  private skull(y: number, a: number, off: number, out: Vector3): Vector3 {
    const s = this.head.scale
    const e = (y - 0.645) / 0.36
    const r = Math.sqrt(Math.max(0.0004, 1 - e * e))
    out.set(Math.sin(a) * (0.352 * r + off), y, 0.04 + Math.cos(a) * ((Math.cos(a) > 0 ? 0.408 : 0.392) * r + off))
    return out.multiplyScalar(s).add(this.head.origin)
  }

  private hat(g: Hat) {
    const { mesh } = this
    const s = this.head.scale
    const o = this.head.origin
    const of = g.of ?? 'felt'
    const main = cloth(g.color, of)
    const lining = cloth(dark(g.color, 0.4), of)
    const skin: Skin = [[B.head, 1]]
    const hair = 0.05
    this.cover.hat = g
    const tilt = (g.tilt ?? 0.1) * 0.9
    const lean = new Quaternion().setFromAxisAngle(AXES.x, tilt).multiply(new Quaternion().setFromAxisAngle(AXES.z, -(g.tilt ?? 0) * 0.35))
    const pivot = new Vector3(0, 0.72, 0.04).multiplyScalar(s).add(o)
    const seat = (p: Vector3) => p.sub(pivot).applyQuaternion(lean).add(pivot)
    const ring = (y: number, a: number, off: number, p: Vector3) => {
      this.skull(y, a, off, p)
      return seat(p)
    }
    const turn = (
      profile: [y: number, r: number][],
      base: number,
      col: Paint,
      o2: { bend?: (t: number, a: number, p: Vector3) => void; rows?: number; lining?: Paint } = {},
    ) => {
      // Spin a profile around the head. `r` is a multiple of the head's outline at `base`.
      const c = new Vector3()
      const srf: Surface = (u, v, lift, p) => {
        const a = u * TAU
        const x = v * (profile.length - 1)
        const i = Math.min(profile.length - 2, Math.floor(x))
        const y = lerp(profile[i][0], profile[i + 1][0], x - i)
        const r = lerp(profile[i][1], profile[i + 1][1], x - i)
        this.skull(base, a, hair + lift / s, p)
        c.set(o.x, p.y, o.z + 0.04 * s)
        p.sub(c).multiplyScalar(r).add(c)
        p.y = o.y + y * s
        o2.bend?.(v, a, p)
        seat(p)
        return skin
      }
      shell(mesh, srf, {
        cols: this.n(34, 12),
        rows: o2.rows ?? profile.length - 1,
        paint: col,
        lining: o2.lining,
        thickness: 0.004,
        rims: ['top', 'bottom'],
      })
    }
    const crown = (h: number, r0: number, r1: number, round: number, n = 9): [number, number][] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n
        const edge = Math.max(0, (t - (1 - round)) / round)
        return [
          0.74 + h * (round > 0 ? (t < 1 - round ? t : 1 - round + round * Math.sin(edge * Math.PI * 0.5)) : t),
          lerp(r0, r1, t) * Math.sqrt(Math.max(0, 1 - edge ** 2.2)),
        ]
      })
    const band = g.band ? cloth(g.band, 'leather') : cloth(dark(g.color, 0.5), of)
    const hatBand = () =>
      turn(
        [
          [0.735, 1.0],
          [0.745, 1.035],
          [0.8, 1.03],
          [0.812, 0.99],
        ],
        0.74,
        band,
      )
    const brim = (
      wide: number,
      curl: (a: number, t: number) => number,
      col = main,
      reach: (a: number, t: number) => number = (_a, t) => t,
    ) => {
      const srf: Surface = (u, v, lift, p) => {
        const a = u * TAU
        const t = 1 - v
        this.skull(0.74, a, hair - 0.01 + reach(a, t) * wide, p)
        p.y += curl(a, t) * s + lift
        seat(p)
        return skin
      }
      shell(mesh, srf, { cols: this.n(44, 14), rows: this.n(7, 3), paint: col, lining, thickness: 0.006, rims: ['bottom'] })
    }
    switch (g.style) {
      case 'brim':
      case 'straw': {
        const h = g.tall ?? 0.36
        turn(crown(h, 1.0, 0.86, 0.45), 0.74, main)
        hatBand()
        brim(g.brim ?? 0.3, (a, t) => -0.05 * t * t + 0.045 * t * t * Math.sin(a) ** 2)
        break
      }
      case 'tricorn': {
        turn(crown(g.tall ?? 0.3, 1.0, 0.9, 0.5), 0.74, main)
        const wide = g.brim ?? 0.34
        // Three sides folded up against the crown leave three corners, one of them in front.
        const fold = (a: number) => (0.5 - 0.5 * Math.cos(3 * (a - Math.PI))) ** 0.55 * 1.32
        const bend = (a: number, t: number) => fold(a) * smoothstep(0.04, 0.4, t)
        brim(
          wide,
          (a, t) => wide * t * (0.82 * Math.sin(bend(a, t)) + 0.1 * (1 - Math.sin(fold(a)))),
          main,
          (a, t) => t * Math.max(0.16, Math.cos(bend(a, t))),
        )
        break
      }
      case 'pointed': {
        const h = g.tall ?? 1.05
        const n = 14
        const profile = Array.from({ length: n + 1 }, (_, i): [number, number] => {
          const t = i / n
          return [0.74 + h * t, 1.02 * (1 - t) ** 0.86 + 0.012]
        })
        turn(profile, 0.74, main, {
          bend: (t, _a, p) => {
            // The tip slumps backward, with creases where it folds.
            p.z += s * (0.42 * t ** 2.6)
            p.x += s * 0.12 * t ** 2.4
            p.y -= s * (0.3 * t ** 3.4) + s * 0.012 * Math.sin(t * 26) * smoothstep(0.2, 0.7, t)
          },
        })
        hatBand()
        brim(g.brim ?? 0.4, (a, t) => -0.07 * t * t + 0.028 * t * Math.sin(a * 3 + 0.6))
        break
      }
      case 'beret':
        turn(
          [
            [0.76, 1.0],
            [0.79, 1.05],
            [0.85, 1.3],
            [0.92, 1.36],
            [0.98, 1.24],
            [1.03, 0.9],
            [1.05, 0.4],
            [1.052, 0.001],
          ],
          0.76,
          main,
          {
            bend: (t, _a, p) => {
              p.x += s * 0.09 * smoothstep(0.1, 0.7, t)
              p.y -= Math.max(0, p.x - o.x) * 0.25 * smoothstep(0.1, 0.7, t)
            },
          },
        )
        break
      case 'cap':
      case 'helm':
      case 'fur': {
        const low = g.style === 'helm' ? 0.55 : 0.62
        const puff = g.style === 'fur' ? 0.1 : 0.05
        const srf: Surface = (u, v, lift, p) => {
          const a = u * TAU
          const front = Math.max(0, -Math.cos(a))
          const y0 = low + front * (g.style === 'helm' ? 0.12 : 0.1)
          const y = lerp(y0, 1.004, Math.sin(v * Math.PI * 0.5))
          const off = hair * 0.7 + puff * 0.4
          this.skull(Math.min(y, 1.0045), a, off + lift / s, p)
          // As far above the crown as it is out from the sides, or hair comes through on top.
          p.y += off * 1.15 * s * smoothstep(0.72, 1, y)
          const shut = Math.sqrt(Math.max(0, 1 - smoothstep(0.86, 1.002, y) ** 4))
          p.x = o.x + (p.x - o.x) * shut
          p.z = lerp(o.z + 0.05 * s, p.z, shut)
          return skin
        }
        shell(mesh, srf, { cols: this.n(34, 12), rows: this.n(12, 6), paint: main, lining, thickness: 0.006, rims: ['bottom'] })
        const tr = g.trim ? cloth(g.trim.color, g.trim.of ?? (g.style === 'fur' ? 'fur' : of)) : null
        if (tr || g.style !== 'cap') {
          const rim: Surface = (u, v, lift, p) => {
            const a = u * TAU
            const front = Math.max(0, -Math.cos(a))
            const y = low + front * (g.style === 'helm' ? 0.12 : 0.1) + (v - 0.15) * (g.style === 'fur' ? 0.15 : 0.07)
            const fat = (g.style === 'fur' ? 0.075 : 0.022) * Math.sin(clamp(v, 0.03, 0.97) * Math.PI) ** 0.5
            const tuft = g.style === 'fur' ? 0.012 * Math.sin(u * 71) * Math.sin(v * 11) : 0
            this.skull(y, a, hair * 0.7 + puff * 0.4 + fat + tuft + lift / s, p)
            return skin
          }
          shell(mesh, rim, { cols: this.n(44, 14), rows: 6, paint: tr ?? main })
        }
        if (g.style === 'helm') {
          const f = facing(new Vector3(0, 0, -1))
          blob(mesh, this.skull(0.5, Math.PI, 0.03, new Vector3()), [0.028 * s, 0.15 * s, 0.014 * s], f, tr ?? main, skin, { square: 0.6 })
        }
        break
      }
      case 'headband':
      case 'circlet':
      case 'crown': {
        const wide = g.style === 'headband' ? 0.09 : g.style === 'crown' ? 0.07 : 0.028
        const metal = g.style === 'headband' ? main : cloth(g.color, g.of ?? 'gold')
        const base = 0.66
        const off = 0.03
        const srf: Surface = (u, v, lift, p) => {
          const a = u * TAU
          const front = Math.max(0, -Math.cos(a))
          const dip = g.style === 'circlet' ? 0.035 * Math.exp(-(((a - Math.PI) / 0.22) ** 2)) : 0
          const spikes = g.style === 'crown' ? 0.11 * v * Math.abs(Math.sin(a * 4)) ** 1.6 : 0
          ring(base + front * 0.045 + (v - 0.5) * wide - dip + spikes, a, off + 0.008 * Math.sin(v * Math.PI) + lift / s + spikes * 0.12, p)
          return skin
        }
        shell(mesh, srf, { cols: this.n(64, 18), rows: 4, paint: metal, lining: metal, thickness: 0.003, rims: ['top', 'bottom'] })
        if (g.gem) {
          const p = ring(base + 0.045 - (g.style === 'circlet' ? 0.035 : 0), Math.PI, off + 0.02, new Vector3())
          blob(
            mesh,
            p,
            [0.028 * s, 0.04 * s, 0.018 * s],
            facing(new Vector3(0, 0.1, -1)),
            paint(g.gem, { roughness: 0.08, glow: 0.5 }),
            skin,
            { cols: 8, rows: 6 },
          )
        }
        break
      }
      case 'kerchief': {
        const srf: Surface = (u, v, lift, p) => {
          const a = u * TAU
          const front = Math.max(0, -Math.cos(a))
          const y0 = 0.4 + front * 0.36
          const y = lerp(y0, 1.002, Math.sin(v * Math.PI * 0.5))
          this.skull(Math.min(y, 1.003), a, 0.045 + 0.012 * Math.sin(a * 9) * (1 - v) * (1 - front) + lift / s, p)
          return skin
        }
        shell(mesh, srf, {
          cols: this.n(34, 12),
          rows: this.n(12, 6),
          paint: main,
          lining,
          thickness: 0.004,
          rims: ['bottom'],
          trims: g.trim ? [{ edge: 'bottom', width: 0.08, paint: cloth(g.trim.color, g.trim.of ?? of) }] : [],
        })
        const knot = this.skull(0.42, 0, 0.05, new Vector3())
        blob(mesh, knot, [0.05 * s, 0.045 * s, 0.035 * s], AXES, main, skin)
        for (const d of [-1, 1])
          this.ribbon(`kerchief-${d}`, knot.clone().add(new Vector3(d * 0.03 * s, -0.01, 0.01)), AXES.z, skin, {
            length: 0.42 * s,
            width: 0.13 * s,
            paint: main,
            feel: 'silk',
            avoid: ['torso'],
            spread: 0.5,
          })
        break
      }
    }
  }

  private bag(g: Bag) {
    const { body, mesh } = this
    const k = body.k
    const of = g.of ?? 'leather'
    const main = cloth(g.color, of)
    const off = this.worn.torso + 0.006
    const side = g.side ?? 'left'
    const x = sideSign(side)
    const strapPaint = cloth(g.strap ?? '#5b3d26', 'leather')
    // A strap from one shoulder across to the other hip, front and back.
    const cross = (lift: number) => {
      const sx = -x * 0.52 * Math.abs(body.joints[B.rightUpperArm].x)
      const lo = body.joints[B.leftUpperLeg].y + 0.05 * k
      const zf = -0.036 * k
      const zb = 0.046 * k
      const top = (z: number) => new Vector3(sx, body.shoulderTop(sx, z, lift), z)
      const down = (from: Vector3, front: boolean) => {
        const n = 11
        return Array.from({ length: n }, (_, i) => {
          const t = (i + 1) / n
          const y = lerp(from.y, lo, t)
          const w = body.torso(y, Math.PI / 2, lift).x
          const px = lerp(sx, x * w * 0.985, t ** 1.1)
          const sn = clamp(px / w, -1, 1)
          const q = Math.asin(Math.sign(sn) * Math.abs(sn) ** 1.1)
          return { p: body.torso(y, front ? Math.PI - q : q, lift, new Vector3()), a: front ? Math.PI - q : q }
        })
      }
      const over = [zf, zf * 0.3, zb * 0.35, zb].map((z) => {
        const p = top(z)
        return { p, out: new Vector3(sx * 1.5, 0.9, z * 4).normalize(), skin: body.torsoSkin(p.y - 0.03 * k, p.x) }
      })
      const side2 = (front: boolean) =>
        down(top(front ? zf : zb), front).map(({ p, a }) => ({
          p,
          out: new Vector3(Math.sin(a), 0.05, Math.cos(a)),
          skin: p.y < body.joints[B.spine].y ? this.hipSkin(p) : body.torsoSkin(p.y, p.x * 0.5),
        }))
      const f = side2(true).reverse()
      return [...f, ...over, ...side2(false)]
    }
    if (g.style === 'satchel' || g.style === 'quiver' || g.style === 'scroll')
      strap(mesh, cross(off), { width: 0.026 * k, thick: 0.0045 * k, paint: strapPaint, closed: true, segments: 6 })
    if (g.style === 'satchel') {
      const a = Math.PI / 2 - 0.12
      const p = body.torso(body.joints[B.leftUpperLeg].y + 0.0 * k, a, off + 0.032 * k, new Vector3())
      p.x *= x
      const at = {
        p,
        out: new Vector3(x, 0, 0.1).normalize(),
        skin: [
          [B.hips, 0.8],
          [bone(side, 'UpperLeg'), 0.2],
        ] as Skin,
      }
      this.pouch({ ...at, p: p.clone().add(new Vector3(0, 0.055 * k, 0)) }, rgb(g.color), 0.088 * k)
    }
    if (g.style === 'backpack' || g.style === 'bedroll') {
      const back = body.torso(body.torsoY(0.62), 0, off, new Vector3())
      const skin: Skin = [
        [B.upperChest, 0.6],
        [B.chest, 0.4],
      ]
      if (g.style === 'backpack') {
        const c = back.clone().add(new Vector3(0, -0.02 * k, 0.07 * k))
        blob(mesh, c, [0.125 * k, 0.17 * k, 0.078 * k], AXES, main, skin, { square: 0.6, cols: 18, rows: 12 })
        blob(
          mesh,
          c.clone().add(new Vector3(0, 0.1 * k, 0.006 * k)),
          [0.132 * k, 0.085 * k, 0.084 * k],
          AXES,
          cloth(dark(g.color, 0.75), of),
          skin,
          { square: 0.62, cols: 18, rows: 10 },
        )
        for (const dx of [-0.055, 0.055])
          blob(mesh, c.clone().add(new Vector3(dx * k, 0.0, 0.08 * k)), [0.01 * k, 0.09 * k, 0.006 * k], AXES, strapPaint, skin, {
            square: 0.5,
          })
      }
      const roll = back
        .clone()
        .add(new Vector3(0, g.style === 'backpack' ? 0.2 * k : 0.02 * k, g.style === 'backpack' ? 0.06 * k : 0.055 * k))
      const start = mesh.count
      const first = mesh.index.length
      const rp = cloth(g.style === 'backpack' ? '#8a7a5c' : g.color, 'wool')
      mesh.grid(16, 10, (u, v) => {
        const q = u * TAU
        const t = v * 2 - 1
        const r = 0.052 * k * (Math.abs(t) > 0.98 ? 0.1 : 1) * (1 + 0.05 * Math.sin(q * 2 + t * 3))
        return mesh.vertex(new Vector3(t * 0.17 * k, roll.y + Math.cos(q) * r, roll.z + Math.sin(q) * r), u, v, rp, skin)
      })
      mesh.outward(start, first)
      mesh.smooth(start, first, 60)
      for (const s of SIDES) {
        const sx = sideSign(s)
        const path = Array.from({ length: 12 }, (_, i) => {
          const t = i / 11
          const y = lerp(body.torsoY(0.4), body.torsoTop - 0.004 * k, Math.sin(t * Math.PI) ** 0.6)
          const want = lerp(0.62, 0.55, t) * Math.abs(body.joints[B.leftUpperArm].x) * sx
          const w = Math.abs(body.torso(y, Math.PI / 2, off).x)
          const a0 = Math.asin(clamp(want / w, -1, 1))
          const a = t < 0.5 ? Math.PI - a0 : a0
          const p = body.torso(y, a, off, new Vector3())
          return {
            p,
            out: new Vector3(Math.sin(a) * 0.4, Math.sin(t * Math.PI) ** 6, Math.cos(a)).normalize(),
            skin: body.torsoSkin(Math.min(y, body.torsoTop - 0.06 * k), p.x * 0.5),
          }
        })
        strap(mesh, path, { width: 0.026 * k, thick: 0.006 * k, paint: strapPaint, segments: 6 })
      }
    }
    if (g.style === 'quiver' || g.style === 'scroll') {
      const skin: Skin = [
        [B.upperChest, 0.7],
        [B.chest, 0.3],
      ]
      const c = body.torso(body.torsoY(0.6), 0, off + 0.045 * k, new Vector3())
      const dir = new Vector3(-x * 0.5, 0.86, 0.08).normalize()
      const f = { y: dir, x: new Vector3().crossVectors(dir, AXES.z).normalize(), z: new Vector3() }
      f.z.crossVectors(f.x, f.y)
      const start = mesh.count
      const first = mesh.index.length
      const L = (g.style === 'quiver' ? 0.5 : 0.36) * k
      const prof = g.style === 'quiver' ? [0.02, 0.034, 0.036, 0.04, 0.044, 0.04, 0.0] : [0.0, 0.03, 0.03, 0.03, 0.03, 0.03, 0.0]
      mesh.grid(14, 6, (u, _v, _i, j) => {
        const q = u * TAU
        const t = [0, 0.02, 0.35, 0.7, 1, 1, 0.96][j]
        return mesh.vertex(
          c
            .clone()
            .addScaledVector(f.y, (t - 0.5) * L)
            .addScaledVector(f.x, -Math.cos(q) * prof[j] * k)
            .addScaledVector(f.z, -Math.sin(q) * prof[j] * k),
          u,
          t,
          main,
          skin,
        )
      })
      mesh.outward(start, first)
      mesh.smooth(start, first, 60)
      if (g.style === 'quiver')
        for (let i = 0; i < 6; i++) {
          const q = (i / 6) * TAU
          const at = c
            .clone()
            .addScaledVector(f.y, 0.5 * L + 0.045 * k)
            .addScaledVector(f.x, Math.cos(q) * 0.022 * k)
            .addScaledVector(f.z, Math.sin(q) * 0.022 * k)
          blob(mesh, at, [0.003 * k, 0.06 * k, 0.003 * k], f, paint('#b99a6a'), skin, { cols: 5, rows: 3 })
          blob(
            mesh,
            at.clone().addScaledVector(f.y, 0.035 * k),
            [0.011 * k, 0.028 * k, 0.0015 * k],
            f,
            paint(g.trim?.color ?? '#e8e2d4', { thin: 0.5 }),
            skin,
            { cols: 6, rows: 3, square: 0.7 },
          )
        }
    }
  }

  private jewelry(g: Jewelry) {
    const { body, mesh } = this
    const k = body.k
    const s = this.head.scale
    const o = this.head.origin
    const metal = cloth(g.color ?? '#d9b65c', 'gold')
    const gem = paint(g.gem ?? '#4aa8d8', { roughness: 0.08, glow: 0.35 })
    const head: Skin = [[B.head, 1]]
    if (g.earrings) {
      for (const side of SIDES) {
        const x = sideSign(side)
        const p = new Vector3(x * 0.362, 0.282, 0.035).multiplyScalar(s).add(o)
        if (g.earrings === 'stud') blob(mesh, p, [0.011 * s * 1.6, 0.018 * s * 1.6, 0.018 * s * 1.6], AXES, gem, head)
        else if (g.earrings === 'hoop') {
          const path = Array.from({ length: 14 }, (_, i) => {
            const q = (i / 14) * TAU
            const out = new Vector3(0, Math.cos(q), Math.sin(q))
            return {
              p: p
                .clone()
                .add(new Vector3(x * 0.004, -0.055 * s, 0))
                .addScaledVector(out, 0.05 * s),
              out,
              skin: head,
            }
          })
          strap(mesh, path, { width: 0.012 * s, thick: 0.012 * s, paint: metal, closed: true, segments: 6 })
        } else {
          const long = (g.earrings === 'feather' ? 0.42 : 0.3) * s
          const points = [p.clone(), p.clone().add(new Vector3(x * 0.004, -long * 0.5, 0)), p.clone().add(new Vector3(x * 0.006, -long, 0))]
          const sheet = this.sheets.add({
            name: `earring-${side}`,
            cols: 1,
            rows: 2,
            closed: false,
            points,
            anchor: [head],
            feel: FEEL.strap,
            avoid: [],
          })
          const hang = (t: number): Skin => (t < 0.05 ? head : sheetSkin(sheet, 0, t * 2))
          if (g.earrings === 'feather') {
            for (const [t, w, h, c] of [
              [0.2, 0.012, 0.03, metal],
              [0.62, 0.034, 0.15, paint(g.gem ?? '#e9e4d8', { thin: 0.6 })],
            ] as const)
              blob(mesh, p.clone().add(new Vector3(x * 0.004, -long * t, 0)), [0.006 * s, h * s, w * s * 1.3], AXES, c, hang(t), {
                cols: 8,
                rows: 6,
              })
          } else {
            blob(mesh, p.clone().add(new Vector3(x * 0.003, -long * 0.3, 0)), [0.006 * s, 0.1 * s, 0.006 * s], AXES, metal, hang(0.3), {
              cols: 6,
              rows: 4,
            })
            blob(mesh, p.clone().add(new Vector3(x * 0.004, -long * 0.75, 0)), [0.02 * s, 0.052 * s, 0.02 * s], AXES, gem, hang(0.75), {
              cols: 8,
              rows: 6,
            })
          }
        }
      }
    }
    if (g.necklace) {
      const y = body.torsoTop - 0.008 * k
      const low = (g.necklace === 'choker' ? 0 : g.necklace === 'beads' ? 0.1 : 0.088) * k
      const off = g.necklace === 'choker' ? 0.003 : this.worn.torso + 0.003
      const n = g.necklace === 'beads' ? 34 : 40
      const nape = body.torsoTop + 0.004 * k
      const bare = 0.004 * k
      const reach = body.torso(nape, Math.PI / 2, bare, new Vector3()).x
      /** The chain rests around the neck behind and hangs down the chest in front, always on the surface. */
      const hung = (a: number) => {
        const p = new Vector3()
        const front = Math.max(0, -Math.cos(a))
        // Skin behind and beside the neck, cloth on the chest.
        const out = lerp(bare, off, smoothstep(0.05, 0.45, front))
        if (front <= 0) return body.torso(nape, a, out, p)
        const side = Math.abs(Math.sin(a))
        const x = reach * side ** 0.6 * (1 + 0.6 * side * front)
        const yy = nape - low * front ** 1.1
        // Find the spot on the chest that far to the side.
        let [lo, hi] = [Math.PI / 2, Math.PI]
        for (let j = 0; j < 16; j++) {
          const mid = (lo + hi) / 2
          if (body.torso(yy, mid, out, p).x > x) lo = mid
          else hi = mid
        }
        p.x *= Math.sign(Math.sin(a)) || 1
        return p
      }
      const at = (i: number) => {
        const a = (i / n) * TAU
        const p =
          g.necklace === 'choker'
            ? new Vector3(
                Math.sin(a) * body.neckRadius(0.2) * 1.06,
                y + 0.03 * k,
                body.torso(body.torsoTop, 0).z * 0.05 + Math.cos(a) * body.neckRadius(0.2) * 1.1,
              )
            : hung(a)
        return {
          p,
          out: new Vector3(Math.sin(a), 0, Math.cos(a)),
          skin: [
            [B.upperChest, g.necklace === 'choker' ? 0.3 : 0.9],
            [B.neck, g.necklace === 'choker' ? 0.7 : 0.1],
          ] as Skin,
        }
      }
      const path = Array.from({ length: n }, (_, i) => at(i))
      if (g.necklace === 'beads')
        for (const q of path)
          blob(
            mesh,
            q.p.clone().addScaledVector(q.out, 0.005 * k),
            [0.0085 * k, 0.0085 * k, 0.0085 * k],
            AXES,
            g.gem ? gem : cloth('#e6dcc6', 'bone'),
            q.skin,
            { cols: 6, rows: 4 },
          )
      else {
        strap(mesh, path, {
          width: (g.necklace === 'choker' ? 0.016 : 0.004) * k,
          thick: 0.003 * k,
          paint: metal,
          closed: true,
          segments: 5,
        })
        const front = path[n / 2]
        const f = facing(new Vector3(0, 0, -1))
        blob(mesh, front.p.clone().add(new Vector3(0, -0.012 * k, -0.006 * k)), [0.0115 * k, 0.017 * k, 0.006 * k], f, metal, front.skin)
        blob(mesh, front.p.clone().add(new Vector3(0, -0.012 * k, -0.01 * k)), [0.0075 * k, 0.012 * k, 0.006 * k], f, gem, front.skin)
      }
    }
    if (g.bracelets)
      for (const side of SIDES) {
        const path = Array.from({ length: 14 }, (_, i) => {
          const a = (i / 14) * TAU
          const p = body.arm(side, 1.9, a, this.worn.arms + 0.004, new Vector3())
          const c = body.arm(side, 1.9, a, 0, new Vector3())
          return { p, out: p.clone().sub(c).normalize(), skin: body.armSkin(side, 1.8) }
        })
        if (side === 'left') path.reverse()
        strap(mesh, path, { width: 0.012 * k, thick: 0.004 * k, paint: metal, closed: true, segments: 6 })
      }
  }
}

export { armTube, legTube }
