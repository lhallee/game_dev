import { clamp, Rng, smoothstep } from '@gf/core'
import {
  applyExpression,
  EXPRESSIONS,
  type Expression,
  type ExpressionName,
  type FaceData,
  neutral,
  VISEMES,
  type Viseme,
} from '../model/face.ts'
import { toward } from '../rig/smooth.ts'

const KEYS = Object.keys(neutral()) as (keyof Expression)[]

/** Mouth shape for each letter, near enough for any language written with these letters. */
const LETTERS: Record<string, Viseme> = {
  a: 'a',
  e: 'e',
  i: 'i',
  o: 'o',
  u: 'u',
  y: 'i',
  w: 'u',
  m: 'm',
  b: 'm',
  p: 'm',
  f: 'm',
  v: 'm',
  s: 'i',
  z: 'i',
  c: 'i',
  t: 'e',
  d: 'e',
  n: 'e',
  l: 'a',
  r: 'o',
  g: 'e',
  k: 'e',
  h: 'a',
  j: 'u',
  q: 'u',
  x: 'i',
}

/**
 * Brings a face to life: expressions that ease in and out, blinks at natural
 * intervals, small eye movements, and a mouth that follows speech.
 */
export class FaceDriver {
  readonly now: Expression = neutral()
  /** Where to look, right and up, -1..1. Set by whatever controls the head. */
  readonly look = { x: 0, y: 0 }
  /** Extra glow in the eyes, for magic. */
  glow = 0
  private readonly mood: Expression = neutral()
  private name: ExpressionName = 'neutral'
  private amount = 1
  private left = Infinity
  /** What the body's motion asks for, unless someone set an expression. */
  private bodyFace: ExpressionName | null = null
  /** Worn when neither has anything to say. */
  temper: ExpressionName = 'neutral'
  private readonly rng: Rng
  private blinkIn: number
  private blink = -1
  private dartIn: number
  private dartX = 0
  private dartY = 0
  private line: { shapes: Viseme[]; rate: number; at: number } | null = null
  private mouth = 0

  constructor(seed: number | string = 1) {
    this.rng = new Rng(seed).fork('face')
    this.blinkIn = this.rng.range(0.4, 3.5)
    this.dartIn = this.rng.range(0.5, 2)
  }

  /** Wear an expression for `seconds`, or until the next one. */
  express(name: ExpressionName, amount = 1, seconds = Infinity) {
    if (!EXPRESSIONS[name]) throw new Error(`No expression "${name}". Known: ${Object.keys(EXPRESSIONS).join(', ')}`)
    this.name = name
    this.amount = amount
    this.left = seconds
  }
  /** What the clip being played wants the face to do. */
  body(name: ExpressionName | null | undefined) {
    this.bodyFace = name ?? null
  }

  /** Move the mouth along with a line of text. `seconds` is how long saying it takes; default is a normal pace. */
  say(text: string, seconds?: number) {
    const shapes: Viseme[] = []
    for (const c of text.toLowerCase()) {
      if (LETTERS[c]) shapes.push(LETTERS[c])
      else if (/[\s,.;:!?…]/.test(c)) shapes.push(...(/[,.;:!?…]/.test(c) ? (['rest', 'rest', 'rest'] as const) : (['m'] as const)))
    }
    if (shapes.length === 0) return
    this.line = { shapes, rate: seconds ? shapes.length / seconds : 14, at: 0 }
  }
  hush() {
    this.line = null
  }
  get talking() {
    return this.line !== null
  }

  update(dt: number, face: FaceData | null) {
    const { rng, mood, now } = this
    this.left -= dt
    if (this.left <= 0) {
      this.name = 'neutral'
      this.amount = 1
      this.left = Infinity
    }
    const name = this.name !== 'neutral' ? this.name : (this.bodyFace ?? this.temper)
    const want = EXPRESSIONS[name] as Partial<Expression>
    const amount = this.name !== 'neutral' ? this.amount : 1
    for (const k of KEYS) mood[k] = toward(mood[k], (want[k] ?? 0) * amount, k.startsWith('blink') ? 0.035 : 0.05, dt)
    Object.assign(now, mood)

    // Lids drop fast and open slower. Sometimes twice.
    this.blinkIn -= dt
    if (this.blinkIn <= 0) {
      this.blink = 0
      this.blinkIn = rng.chance(0.16) ? 0.24 : rng.range(1.8, 5.2)
    }
    if (this.blink >= 0) {
      this.blink += dt
      const t = this.blink
      const shut = t < 0.055 ? t / 0.055 : t < 0.09 ? 1 : 1 - smoothstep(0.09, 0.21, t)
      now.blinkL = Math.max(now.blinkL, shut)
      now.blinkR = Math.max(now.blinkR, shut)
      if (t > 0.21) this.blink = -1
    }

    // Eyes never hold perfectly still.
    this.dartIn -= dt
    if (this.dartIn <= 0) {
      this.dartIn = rng.range(0.35, 2.4)
      this.dartX = rng.range(-0.13, 0.13)
      this.dartY = rng.range(-0.07, 0.07)
    }
    now.lookX = clamp(now.lookX + this.look.x + this.dartX, -1, 1)
    now.lookY = clamp(now.lookY + this.look.y + this.dartY, -1, 1)
    now.glow += this.glow

    // --- speech ---
    if (this.line) {
      const l = this.line
      l.at += dt * l.rate
      if (l.at >= l.shapes.length) this.line = null
    }
    this.mouth = toward(this.mouth, this.line ? 1 : 0, 0.03, dt)
    if (this.line) {
      const i = Math.floor(this.line.at)
      const f = smoothstep(0.2, 0.9, this.line.at - i)
      const a = VISEMES[this.line.shapes[i]] as Partial<Expression>
      const b = VISEMES[this.line.shapes[Math.min(this.line.shapes.length - 1, i + 1)]] as Partial<Expression>
      for (const k of ['open', 'spread', 'teeth'] as const) {
        const v = (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * f
        // Words are spoken through the mood: a smile stays wide, a shout stays open.
        now[k] = now[k] * 0.3 + v * 0.85
      }
    }
    if (face) applyExpression(face, now)
  }
}
