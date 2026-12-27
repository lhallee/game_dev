import type { Strings, StringTable } from '@gf/core'
import { signal } from '@preact/signals'
import { english } from './strings/en.ts'

const RTL = new Set(['ar', 'fa', 'he', 'ur', 'ps', 'sd', 'yi', 'dv', 'ckb'])

/** A made-up language for finding text that skips localization and layouts that break when words get longer. */
export const PSEUDO = 'pseudo'
const ACCENTS: Record<string, string> = {
  a: 'á',
  b: 'ƀ',
  c: 'ç',
  d: 'ð',
  e: 'é',
  f: 'ƒ',
  g: 'ĝ',
  h: 'ĥ',
  i: 'î',
  j: 'ĵ',
  k: 'ķ',
  l: 'ļ',
  m: 'ɱ',
  n: 'ñ',
  o: 'ö',
  p: 'þ',
  q: 'ǫ',
  r: 'ŕ',
  s: 'š',
  t: 'ţ',
  u: 'û',
  v: 'ṽ',
  w: 'ŵ',
  x: 'ẋ',
  y: 'ý',
  z: 'ž',
  A: 'Å',
  B: 'Ɓ',
  C: 'Ç',
  D: 'Ð',
  E: 'É',
  F: 'Ƒ',
  G: 'Ĝ',
  H: 'Ĥ',
  I: 'Î',
  J: 'Ĵ',
  K: 'Ķ',
  L: 'Ļ',
  M: 'Ṁ',
  N: 'Ñ',
  O: 'Ö',
  P: 'Þ',
  Q: 'Ǫ',
  R: 'Ŕ',
  S: 'Š',
  T: 'Ţ',
  U: 'Û',
  V: 'Ṽ',
  W: 'Ŵ',
  X: 'Ẋ',
  Y: 'Ý',
  Z: 'Ž',
}
export function pseudo(text: string): string {
  const swapped = text.replace(/\{\w+\}|[a-zA-Z]/g, (m) => (m.length > 1 ? m : (ACCENTS[m] ?? m)))
  // German and Finnish run about a third longer than English.
  return `[${swapped}${'·'.repeat(Math.ceil(text.length * 0.3))}]`
}

/** `game.strings`, made live: changing the language redraws every screen that shows text. */
export class Locale {
  /** Changes whenever text may have changed. Reading any text subscribes to it. */
  readonly version = signal(0)
  private readonly strings: Strings

  constructor(strings: Strings) {
    this.strings = strings
    // The game's own wording wins over ours, whichever was added first.
    const missing: StringTable = {}
    for (const [k, v] of Object.entries(english)) if (strings.t(k) === k) missing[k] = v
    strings.add('en', missing)
  }

  get language() {
    this.version.value
    return this.strings.language
  }
  set language(code: string) {
    if (code === this.strings.language) return
    this.strings.language = code
    this.version.value++
  }
  get languages() {
    return this.strings.languages
  }
  get rtl() {
    return RTL.has(this.language.split('-')[0])
  }
  /** Add translations while the game runs. */
  add(language: string, table: StringTable) {
    this.strings.add(language, table)
    this.version.value++
  }

  /**
   * Player-facing text by key. With `count`, picks a plural form: `items_one`,
   * `items_few`, `items_other`, by the rules of the current language.
   */
  t = (key: string, vars?: Record<string, string | number>): string => {
    this.version.value
    const real = this.strings.language === PSEUDO ? 'en' : this.strings.language
    let k = key
    if (vars && typeof vars.count === 'number') {
      const form = `${key}_${this.plurals(real).select(vars.count)}`
      if (this.strings.t(form) !== form) k = form
      else if (this.strings.t(`${key}_other`) !== `${key}_other`) k = `${key}_other`
    }
    if (this.strings.language !== PSEUDO) return this.strings.t(k, vars)
    const text = pseudo(this.strings.t(k))
    return vars ? text.replace(/\{(\w+)\}/g, (all, name) => String(vars[name] ?? all)) : text
  }
  has(key: string) {
    return this.strings.t(key) !== key
  }

  number(n: number, digits = 0) {
    return this.format(`n${digits}`, { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n)
  }
  percent(n: number) {
    return this.format('p', { style: 'percent', maximumFractionDigits: 0 }).format(n)
  }
  signed(n: number, digits = 0) {
    return this.format(`s${digits}`, { signDisplay: 'exceptZero', maximumFractionDigits: digits }).format(n)
  }
  /** Play time and cooldowns: 3:07, 1:04:09. */
  duration(seconds: number) {
    const s = Math.max(0, Math.floor(seconds))
    const h = Math.floor(s / 3600)
    const m = Math.floor((s % 3600) / 60)
    const ss = String(s % 60).padStart(2, '0')
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
  }
  date(ms: number) {
    this.version.value
    const code = this.strings.language === PSEUDO ? 'en' : this.strings.language
    const text = new Intl.DateTimeFormat(code, { dateStyle: 'medium', timeStyle: 'short' }).format(ms)
    return this.strings.language === PSEUDO ? `[${text}]` : text
  }
  distance(meters: number) {
    return meters < 1000
      ? this.t('unit.meters', { n: this.number(Math.round(meters)) })
      : this.t('unit.kilometers', { n: this.number(meters / 1000, 1) })
  }

  private readonly cache = new Map<string, Intl.NumberFormat>()
  private format(id: string, o: Intl.NumberFormatOptions) {
    this.version.value
    const code = this.strings.language === PSEUDO ? 'en' : this.strings.language
    const k = `${code}:${id}`
    let f = this.cache.get(k)
    if (!f) this.cache.set(k, (f = new Intl.NumberFormat(code, o)))
    return f
  }
  private readonly rules = new Map<string, Intl.PluralRules>()
  private plurals(code: string) {
    let r = this.rules.get(code)
    if (!r) this.rules.set(code, (r = new Intl.PluralRules(code)))
    return r
  }
}
