import { clamp, lerp, smoothstep } from '@gf/core'
import { Vector4 } from 'three'
import type { Body } from './body.ts'
import type { HeadShape } from './head.ts'
import { mixRgb, rgb, scaleRgb } from './mesh.ts'

/** Skin tones by name. Any CSS hex color works too. */
export const SKIN = {
  porcelain: '#fae3d8',
  fair: '#f5d3c0',
  light: '#eec3a8',
  warm: '#e3b08d',
  olive: '#d3a47c',
  tan: '#bd875e',
  bronze: '#a06a46',
  brown: '#7e4f35',
  umber: '#613b2a',
  deep: '#472b20',
} as const
export type SkinTone = keyof typeof SKIN | (string & {})
export const skinColor = (t: SkinTone) => (SKIN as Record<string, string>)[t] ?? t

export type EyeShape = 'round' | 'almond' | 'gentle' | 'sharp' | 'droopy' | 'narrow'

export interface FaceDef {
  shape?: HeadShape
  eyes?: {
    color?: string
    /** Color of the lower half of the iris. Defaults to a lighter version. */
    glint?: string
    /** Color of the other eye, if it differs. */
    left?: string
    shape?: EyeShape
    /** 1 is normal for the age and figure. */
    size?: number
    /** Raises the outer corner, -1..1. */
    tilt?: number
    spacing?: number
    /** Lash weight, 0..1. */
    lashes?: number
    pupil?: 'round' | 'slit' | 'wide' | 'none'
    /** Light coming from the eyes, for magic and monsters. */
    glow?: number
  }
  brows?: { color?: string; thick?: number /** Positive slants down toward the nose. */; angle?: number; arch?: number; long?: number }
  mouth?: { width?: number /** Lip fullness, 0..1. */; lips?: number; color?: string /** Resting curve, -1..1. */; curve?: number }
  blush?: number
  freckles?: number
  stubble?: number
  /** Lines of age, 0..1. Defaults from age. */
  lines?: number
  makeup?: { shadow?: string; amount?: number }
  /** Up to six painted marks: scars, war paint, tattoos, beauty spots. */
  marks?: FaceMark[]
}

/** A stroke on the face. Positions are in head lengths: x right from the middle, y up from the chin. Eyes are near y 0.45. */
export interface FaceMark {
  from: [x: number, y: number]
  to: [x: number, y: number]
  width: number
  color: string
  /** Narrows toward `to`. */
  taper?: boolean
  /** Draw it on both sides. */
  mirror?: boolean
}
export const MAX_MARKS = 6

const SHAPES: Record<EyeShape, { open: number; tilt: number; round: number; skew: number; low: number; lash: number }> = {
  round: { open: 1, tilt: 0.02, round: 0.5, skew: -0.02, low: 0.4, lash: 1 },
  almond: { open: 0.82, tilt: 0.1, round: 0.64, skew: 0.02, low: 0.36, lash: 1 },
  gentle: { open: 0.86, tilt: -0.02, round: 0.56, skew: -0.06, low: 0.3, lash: 0.9 },
  sharp: { open: 0.66, tilt: 0.17, round: 0.74, skew: 0.12, low: 0.3, lash: 1.05 },
  droopy: { open: 0.84, tilt: -0.13, round: 0.56, skew: -0.14, low: 0.36, lash: 0.95 },
  narrow: { open: 0.5, tilt: 0.09, round: 0.7, skew: 0.06, low: 0.24, lash: 1 },
}

/** What a face is doing right now. All values rest at 0. */
export interface Expression {
  /** 0 open, 1 closed. */
  blinkL: number
  blinkR: number
  /** -1..1, right and up from the character's point of view. */
  lookX: number
  lookY: number
  /** Widens the eyes when positive, narrows them when negative. */
  wide: number
  /** Lower lids pushed up by a smile. Fully closed eyes become arcs. */
  smile: number
  browUp: number
  /** Positive is angry, negative is worried. */
  browAngle: number
  /** Mouth opening, 0..1. */
  open: number
  /** Mouth width: -1 is pursed, 1 is wide. */
  spread: number
  /** Corners of the mouth: -1 down, 1 up. */
  curve: number
  teeth: number
  /** Extra color in the cheeks, 0..1. */
  flush: number
  /** Loss of color, 0..1. */
  pale: number
  /** Extra glow in the eyes. */
  glow: number
}
export const neutral = (): Expression => ({
  blinkL: 0,
  blinkR: 0,
  lookX: 0,
  lookY: 0,
  wide: 0,
  smile: 0,
  browUp: 0,
  browAngle: 0,
  open: 0,
  spread: 0,
  curve: 0,
  teeth: 0,
  flush: 0,
  pale: 0,
  glow: 0,
})

/** Expressions by name. */
export const EXPRESSIONS = {
  neutral: {},
  happy: { smile: 0.55, curve: 0.9, browUp: 0.25, spread: 0.25, flush: 0.2 },
  joy: { blinkL: 1, blinkR: 1, smile: 1, curve: 1, open: 0.55, spread: 0.4, browUp: 0.5, flush: 0.35, teeth: 0.7 },
  gentle: { smile: 0.25, curve: 0.45, blinkL: 0.12, blinkR: 0.12, browUp: 0.12 },
  sad: { browAngle: -0.85, browUp: 0.1, curve: -0.6, blinkL: 0.22, blinkR: 0.22, lookY: -0.25 },
  crying: { browAngle: -1, blinkL: 0.9, blinkR: 0.9, curve: -0.9, open: 0.3, spread: 0.2, flush: 0.5 },
  angry: { browAngle: 0.9, browUp: -0.35, curve: -0.45, wide: -0.12, teeth: 0.2 },
  furious: { browAngle: 1.2, browUp: -0.4, curve: -0.5, open: 0.4, spread: 0.55, teeth: 1, wide: 0.1 },
  shout: { browAngle: 0.8, browUp: -0.1, open: 0.85, spread: 0.2, teeth: 0.8, wide: 0.12 },
  surprised: { wide: 0.45, browUp: 0.9, open: 0.35, spread: -0.4 },
  wonder: { wide: 0.25, browUp: 0.7, smile: 0.12, curve: 0.7, open: 0.24, spread: -0.05, flush: 0.3, teeth: 0.3 },
  afraid: { wide: 0.35, browUp: 0.55, browAngle: -0.9, open: 0.2, spread: 0.3, pale: 0.5, curve: -0.4 },
  pained: { blinkL: 0.75, blinkR: 0.9, browAngle: 0.75, browUp: -0.2, open: 0.3, spread: 0.55, teeth: 1, curve: -0.3 },
  focused: { browAngle: 0.45, browUp: -0.15, wide: -0.1, curve: -0.12 },
  smug: { blinkL: 0.35, blinkR: 0.35, curve: 0.55, browUp: 0.2, browAngle: 0.25 },
  sleepy: { blinkL: 0.55, blinkR: 0.55, browUp: 0.1 },
  asleep: { blinkL: 1, blinkR: 1 },
  dead: { blinkL: 0.65, blinkR: 0.7, pale: 0.8, open: 0.12 },
  // Quieter moods, for conversations. Each differs from its neighbors in at least two places.
  warm: { smile: 0.35, curve: 0.6, browUp: 0.2, blinkL: 0.08, blinkR: 0.08, flush: 0.12 },
  amused: { smile: 0.6, curve: 0.7, spread: 0.3, blinkL: 0.18, blinkR: 0.18, browUp: 0.35, lookX: 0.12 },
  wry: { curve: 0.35, blinkL: 0.12, blinkR: 0.4, browUp: 0.3, browAngle: 0.15, lookX: -0.25 },
  tired: { blinkL: 0.42, blinkR: 0.42, browAngle: -0.3, curve: -0.2, lookY: -0.2, pale: 0.15 },
  grim: { browAngle: 0.4, browUp: -0.35, blinkL: 0.15, blinkR: 0.15, curve: -0.45, spread: -0.1, lookY: -0.1 },
  bitter: { browAngle: 0.5, curve: -0.55, blinkL: 0.25, blinkR: 0.25, lookX: 0.3, lookY: -0.15, spread: 0.1 },
  cold: { blinkL: 0.24, blinkR: 0.24, browAngle: 0.12, browUp: -0.05, curve: -0.15, spread: -0.12, pale: 0.1 },
  wary: { browAngle: 0.2, browUp: 0.2, wide: -0.08, blinkL: 0.1, blinkR: 0.22, curve: -0.25, lookX: 0.18 },
  thoughtful: { lookX: 0.35, lookY: 0.32, browUp: 0.3, browAngle: -0.15, curve: -0.05, spread: -0.2 },
  proud: { curve: 0.5, browUp: 0.35, browAngle: 0.15, blinkL: 0.16, blinkR: 0.16, lookY: 0.05, spread: 0.12 },
  ashamed: { browAngle: -0.7, blinkL: 0.35, blinkR: 0.35, lookX: -0.25, lookY: -0.5, curve: -0.35, flush: 0.5, spread: -0.15 },
  determined: { browAngle: 0.75, browUp: -0.2, wide: 0.1, curve: -0.2, spread: 0.1 },
} satisfies Record<string, Partial<Expression>>
export type ExpressionName = keyof typeof EXPRESSIONS

/** Mouth shapes for speech, by the vowel heard. */
export const VISEMES = {
  rest: { open: 0, spread: 0 },
  a: { open: 0.72, spread: 0.1, teeth: 0.4 },
  i: { open: 0.24, spread: 0.55, teeth: 0.8 },
  u: { open: 0.26, spread: -0.75, teeth: 0 },
  e: { open: 0.42, spread: 0.36, teeth: 0.6 },
  o: { open: 0.55, spread: -0.45, teeth: 0.1 },
  m: { open: 0, spread: -0.12 },
} satisfies Record<string, Partial<Expression>>
export type Viseme = keyof typeof VISEMES

/**
 * Everything the face shader needs, as vectors. The first group is fixed when
 * the character is made; the last four change as the face moves.
 */
export interface FaceData {
  /** x and y of the eye, half its width, and its opening. */
  eye: Vector4
  /** tilt, roundness, skew, depth of the lower lid */
  lid: Vector4
  /** upper iris rgb, iris radius */
  iris: Vector4
  irisLeft: Vector4
  /** lower iris rgb, pupil radius */
  glint: Vector4
  glintLeft: Vector4
  /** brow height, length, thickness, slant */
  brow: Vector4
  /** brow rgb, arch */
  browInk: Vector4
  /** lash rgb, lash weight */
  lash: Vector4
  /** mouth height, half width, lip fullness, lip color strength */
  mouth: Vector4
  /** lip rgb, pupil shape */
  lip: Vector4
  /** blush rgb, amount */
  blush: Vector4
  /** lines, freckles, stubble, eye glow */
  age: Vector4
  /** eyeshadow rgb, amount */
  shadow: Vector4
  /** nose height, nose shading, nostrils, resting mouth curve */
  nose: Vector4
  markA: Vector4[]
  markB: Vector4[]
  /** blink left, blink right, gaze x, gaze y */
  look: Vector4
  /** brow raise, brow slant, lid widening, smile */
  mood: Vector4
  /** mouth open, spread, curve, teeth */
  talk: Vector4
  /** flush, pale, glow, unused */
  tone: Vector4
}

export function faceData(body: Body, def: FaceDef, skin: string, hair: string): FaceData {
  const e = def.eyes ?? {}
  const fig = body.figure
  const grown = smoothstep(7, 19, body.age)
  const old = smoothstep(46, 82, body.age)
  const base = rgb(skin)
  const s = SHAPES[e.shape ?? (fig > 0.5 ? 'almond' : 'sharp')]
  const size = e.size ?? 1
  const long = def.shape?.long ?? 0

  const halfW = lerp(0.088, lerp(0.074, 0.0855, fig), grown) * lerp(1, 0.92, old) * size ** 0.6
  // Children have the largest eyes for their face.
  const open = lerp(0.136, lerp(0.085, 0.12, fig), grown) * s.open * lerp(1, 0.8, old) * size
  const x = lerp(0.158, lerp(0.15, 0.153, fig), grown) * (1 + (e.spacing ?? 0) * 0.12)
  const y = lerp(0.392, lerp(0.443, 0.424, fig), grown) + long * 0.004
  const lashes = e.lashes ?? lerp(0.62, lerp(0.34, 0.92, fig), grown) * lerp(1, 0.6, old)
  const lash = mixRgb(scaleRgb(rgb(hair), 0.16), [0.012, 0.009, 0.013], 0.62)

  const iris = (hex: string, glintHex?: string) => {
    const c = rgb(hex)
    const g = glintHex ? rgb(glintHex) : mixRgb(scaleRgb(c, 1.7), [0.75, 0.75, 0.75], 0.2)
    return { c, g: g.map((v) => Math.min(1, v)) as [number, number, number] }
  }
  const right = iris(e.color ?? '#5b7fae', e.glint)
  const left = e.left ? iris(e.left) : right
  const irisR = lerp(0.76, lerp(0.585, 0.715, fig), grown) * lerp(1, 1.08, s.open - 0.7) * (e.shape === 'narrow' ? 0.86 : 1)
  const pupil = { round: 0.36, slit: 0.4, wide: 0.6, none: 0 }[e.pupil ?? 'round']

  const b = def.brows ?? {}
  const browColor = b.color ? rgb(b.color) : mixRgb(scaleRgb(rgb(hair), 0.62), [0.05, 0.03, 0.03], 0.22)
  const m = def.mouth ?? {}
  const lipTone = m.color ? rgb(m.color) : mixRgb(base, [base[0] * 0.86, base[1] * 0.42, base[2] * 0.42], 0.75)
  const lipAmount = m.color ? 0.85 : lerp(0.2, lerp(0.16, 0.5, fig), grown)
  // Blood under the skin shows pink on light skin and deeper red on dark skin.
  const lum = base[0] * 0.3 + base[1] * 0.6 + base[2] * 0.1
  const blush: [number, number, number] = [
    Math.min(1, base[0] * 1.04),
    base[1] * lerp(0.42, 0.6, smoothstep(0, 0.6, lum)),
    base[2] * lerp(0.4, 0.62, smoothstep(0, 0.6, lum)),
  ]
  const v = (c: readonly number[], w: number) => new Vector4(c[0], c[1], c[2], w)
  const marks = def.marks ?? []
  if (marks.length > MAX_MARKS) throw new Error(`A face can have ${MAX_MARKS} marks, got ${marks.length}. Combine some, or mirror them.`)

  return {
    eye: new Vector4(x, y, halfW, open),
    lid: new Vector4(s.tilt + (e.tilt ?? 0) * 0.16 - old * 0.05, s.round, s.skew, s.low),
    iris: v(right.c, irisR),
    irisLeft: v(left.c, irisR),
    glint: v(right.g, pupil),
    glintLeft: v(left.g, pupil),
    brow: new Vector4(
      y + open + lerp(0.052, lerp(0.034, 0.058, fig), grown),
      lerp(0.12, 0.158, grown) * (b.long ?? 1),
      lerp(0.0092, lerp(0.0165, 0.0105, fig), grown) * (b.thick ?? 1),
      (b.angle ?? lerp(0, lerp(0.32, 0.08, fig), grown)) * 0.05,
    ),
    browInk: v(browColor, (b.arch ?? lerp(0.5, lerp(0.45, 0.8, fig), grown)) * 0.02),
    lash: v(lash, lashes * s.lash),
    mouth: new Vector4(
      lerp(0.156, 0.16, grown) + long * 0.003,
      lerp(0.041, lerp(0.056, 0.049, fig), grown) * (m.width ?? 1),
      m.lips ?? lerp(0.3, lerp(0.35, 0.65, fig), grown),
      lipAmount * lerp(1, 0.6, old),
    ),
    lip: v(lipTone, e.pupil === 'slit' ? 0.3 : 1),
    blush: v(blush, def.blush ?? lerp(0.62, lerp(0.16, 0.42, fig), grown) * lerp(1, 0.6, old)),
    age: new Vector4(def.lines ?? old, def.freckles ?? 0, def.stubble ?? 0, e.glow ?? 0),
    shadow: v(def.makeup?.shadow ? rgb(def.makeup.shadow) : blush, def.makeup ? (def.makeup.amount ?? 0.6) : lerp(0.1, 0.2, fig)),
    nose: new Vector4(
      0.272 - (long + lerp(-0.45, lerp(0.35, -0.05, fig), grown)) * 0.012,
      lerp(0.5, 0.9, grown),
      grown * lerp(0.55, 0.18, fig),
      m.curve ?? 0.12,
    ),
    markA: Array.from({ length: MAX_MARKS }, (_, i) => {
      const k = marks[i]
      // Mirrored marks are flagged by shifting x far to the side.
      return k ? new Vector4(k.from[0] + (k.mirror ? 10 : 0), k.from[1], k.to[0], k.to[1]) : new Vector4(0, -5, 0, -5)
    }),
    markB: Array.from({ length: MAX_MARKS }, (_, i) => {
      const k = marks[i]
      return k ? v(rgb(k.color), k.width * (k.taper ? -0.5 : 0.5)) : new Vector4(0, 0, 0, 0)
    }),
    look: new Vector4(),
    mood: new Vector4(),
    talk: new Vector4(),
    tone: new Vector4(),
  }
}

/** Copy an expression into the shader's vectors. */
export function applyExpression(f: FaceData, e: Expression) {
  f.look.set(clamp(e.blinkL, 0, 1), clamp(e.blinkR, 0, 1), clamp(e.lookX, -1, 1), clamp(e.lookY, -1, 1))
  f.mood.set(e.browUp, e.browAngle, e.wide, clamp(e.smile, 0, 1))
  f.talk.set(clamp(e.open, 0, 1), clamp(e.spread, -1, 1), clamp(e.curve, -1.2, 1.2), clamp(e.teeth, 0, 1))
  f.tone.set(clamp(e.flush, 0, 1), clamp(e.pale, 0, 1), Math.max(0, e.glow), 0)
}
