import type { Element } from '@gf/core'
import type { MapStyle } from '../map/style.ts'
import { contrast } from './ornament.ts'

/** Every color the interface uses, by job rather than by hue. */
export interface ThemeColors {
  /** Behind full-screen menus. */
  backdrop: string
  /** Pages and panels. */
  surface: string
  /** Slots, inputs, and other areas set into a surface. */
  inset: string
  /** Text and icons on a surface. */
  ink: string
  /** Secondary text. Still passes AA on `surface`. */
  inkSoft: string
  line: string
  /** Focus and selection. */
  accent: string
  onAccent: string
  /** Accent as text on a surface. */
  accentInk: string
  /** Gold leaf, carved highlights, signal color. Decoration only, never the sole carrier of meaning. */
  ornament: string
  /** Text and icons drawn over the game world, and the shade behind them. */
  world: string
  worldSoft: string
  worldShade: string
  good: string
  bad: string
  warn: string
  health: string
  healthLost: string
  mana: string
  stamina: string
  shield: string
  experience: string
  stagger: string
  /** Common, uncommon, rare, epic, legendary. */
  rarity: [string, string, string, string, string]
  elements: Record<Element, string>
}

export interface FontRole {
  family: string
  weight: number
  style?: 'normal' | 'italic'
  /** In em. */
  tracking?: number
  case?: 'none' | 'uppercase' | 'lowercase'
  /** Extra CSS: OpenType features, variable axes. */
  features?: string
}

/** Named moments that make a sound. A theme maps each to a sound in the audio package. */
export type UiSound =
  | 'focus'
  | 'select'
  | 'back'
  | 'open'
  | 'close'
  | 'tab'
  | 'toggle'
  | 'slide'
  | 'error'
  | 'confirm'
  | 'hold'
  | 'equip'
  | 'unlock'
  | 'purchase'
  | 'craft'
  | 'toast'
  | 'type'
  | 'page'
  | 'title'
  | 'levelup'
  | 'quest'
  | 'area'

export interface ThemeType {
  /** Sizes in `t` units: pixels on a 1920x1080 screen at normal text size. */
  title: number
  h1: number
  h2: number
  h3: number
  body: number
  label: number
  small: number
  leading: number
}

export interface Theme {
  id: string
  name: string
  color: ThemeColors
  /** Replaces colors when the player asks for high contrast. */
  highContrast: Partial<ThemeColors>
  font: { display: FontRole; heading: FontRole; text: FontRole; label: FontRole; number: FontRole }
  type: ThemeType
  icon: { weight: number; join: 'round' | 'miter'; fill: number }
  motion: {
    /** Seconds. */
    enter: number
    exit: number
    quick: number
    ease: string
  }
  sounds: Partial<Record<UiSound, string>>
  map: MapStyle
  /** Draws frames, dividers, and textures in the theme's colors. Each key becomes the CSS variable `--art-<key>`. */
  art(c: ThemeColors): Record<string, string>
  /** Styles that change structure, not just color. Nested inside `.gf[data-theme=<id>]`. */
  css: string
  /** Loads the font files. Called once, in the browser only. */
  loadFonts(): Promise<unknown>
}

type Deep<T> = {
  [K in keyof T]?: T[K] extends (...a: any[]) => any ? T[K] : T[K] extends any[] ? T[K] : T[K] extends object ? Deep<T[K]> : T[K]
}

/**
 * Make a theme. Start from an existing one and change what differs:
 *
 *   export const frost = defineTheme({ id: 'frost', name: 'Frost', color: { accent: '#7fd6ff' } }, folio)
 */
export function defineTheme(theme: Theme): Theme
export function defineTheme(changes: Deep<Theme> & { id: string; name: string }, base: Theme): Theme
export function defineTheme(changes: any, base?: Theme): Theme {
  return base ? merge(base, changes) : changes
}

function merge<T>(a: T, b: any): T {
  const out: any = Array.isArray(a) ? [...(a as any)] : { ...a }
  for (const [k, v] of Object.entries(b)) {
    const old = (a as any)[k]
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && old && typeof old === 'object' ? merge(old, v) : v
  }
  return out
}

export type ColorVision = 'off' | 'deutan' | 'protan' | 'tritan'

type Meters = Pick<ThemeColors, 'health' | 'stamina' | 'mana'>
type Meanings = Pick<ThemeColors, 'good' | 'bad' | 'warn' | 'rarity'>

/**
 * Colors that carry meaning, replaced with sets that stay apart for each kind
 * of color vision and stay readable on light or dark surfaces. The tests
 * simulate each kind to check both. Shapes and labels always back these up, so
 * color is never the only signal.
 */
const visionColors: Record<Exclude<ColorVision, 'off'>, { meters: Meters; light: Meanings; dark: Meanings }> = {
  deutan: {
    meters: { health: '#e8650c', stamina: '#f0dc3c', mana: '#4aa3df' },
    light: { good: '#0251c2', bad: '#751900', warn: '#7e7120', rarity: ['#3b3935', '#1476b6', '#1235aa', '#a30660', '#a8580d'] },
    dark: { good: '#19affe', bad: '#fe7802', warn: '#f0e200', rarity: ['#d7d4ce', '#52c1fb', '#6f7dff', '#ff68a0', '#fd9836'] },
  },
  protan: {
    meters: { health: '#f07020', stamina: '#f0dc3c', mana: '#4aa3df' },
    light: { good: '#0251c2', bad: '#751900', warn: '#7e7120', rarity: ['#2f2c28', '#327382', '#534ac9', '#a91a71', '#a05000'] },
    dark: { good: '#19affe', bad: '#fc6742', warn: '#e0d416', rarity: ['#cfccc6', '#19affe', '#6d6aeb', '#ff68a0', '#fd9836'] },
  },
  tritan: {
    meters: { health: '#e02b52', stamina: '#f2b6c4', mana: '#12a594' },
    light: { good: '#28604a', bad: '#6c0929', warn: '#b94614', rarity: ['#282622', '#277a55', '#004f5e', '#911e8c', '#b5190b'] },
    dark: { good: '#10d39a', bad: '#fa5f82', warn: '#f5b75b', rarity: ['#b7b4af', '#12c281', '#4eedfd', '#f582ed', '#fa6931'] },
  },
}
const isDark = (color: string) => contrast('#ffffff', color) > contrast('#000000', color)

export interface ThemeOptions {
  highContrast?: boolean
  vision?: ColorVision
}

/** The colors actually in use, after accessibility settings. */
export function resolveColors(t: Theme, o: ThemeOptions = {}): ThemeColors {
  const set = o.vision && o.vision !== 'off' ? visionColors[o.vision] : null
  return {
    ...t.color,
    ...(set ? { ...set.meters, ...(isDark(t.color.surface) ? set.dark : set.light) } : {}),
    ...(o.highContrast ? t.highContrast : {}),
  }
}

const kebab = (s: string) => s.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)

/** A theme as CSS custom properties. */
export function themeVariables(t: Theme, o: ThemeOptions = {}): Record<string, string> {
  const c = resolveColors(t, o)
  const v: Record<string, string> = {}
  for (const [k, value] of Object.entries(c)) {
    if (typeof value === 'string') v[`--${kebab(k)}`] = value
  }
  c.rarity.forEach((x, i) => {
    v[`--rarity-${i}`] = x
  })
  for (const [k, x] of Object.entries(c.elements)) v[`--el-${k}`] = x
  for (const [role, f] of Object.entries(t.font)) {
    v[`--font-${role}`] = f.family
    v[`--weight-${role}`] = String(f.weight)
    v[`--slant-${role}`] = f.style ?? 'normal'
    v[`--track-${role}`] = `${f.tracking ?? 0}em`
    v[`--case-${role}`] = f.case ?? 'none'
    v[`--features-${role}`] = f.features ?? 'normal'
  }
  const { leading, ...sizes } = t.type
  for (const [k, n] of Object.entries(sizes)) {
    v[`--n-${k}`] = String(n)
    // Headings are large already. The larger they are, the more they follow the layout and the less the text size setting.
    const grows = { title: 0, h1: 0.35, h2: 0.7 }[k] ?? 1
    v[`--size-${k}`] =
      grows === 1
        ? `calc(${n} * var(--t))`
        : grows
          ? `calc(${n} * (${1 - grows} * var(--u) + ${grows} * var(--t)))`
          : `calc(${n} * var(--u))`
  }
  v['--leading'] = String(leading)
  v['--icon-weight'] = String(t.icon.weight)
  v['--icon-join'] = t.icon.join
  v['--icon-cap'] = t.icon.join === 'round' ? 'round' : 'butt'
  v['--icon-fill'] = String(t.icon.fill)
  v['--enter'] = `${t.motion.enter}s`
  v['--exit'] = `${t.motion.exit}s`
  v['--quick'] = `${t.motion.quick}s`
  v['--ease'] = t.motion.ease
  for (const [k, art] of Object.entries(t.art(c))) v[`--art-${kebab(k)}`] = art
  return v
}

/** Put a theme on an element. */
export function applyTheme(el: HTMLElement, t: Theme, o: ThemeOptions = {}) {
  for (const [k, v] of Object.entries(themeVariables(t, o))) el.style.setProperty(k, v)
  el.dataset.theme = t.id
  el.dataset.contrast = o.highContrast ? 'high' : 'normal'
}

/** Text and background pairs that must be readable, with the ratio each needs. Used by tests and `pnpm doctor`. */
export function contrastReport(t: Theme, o: ThemeOptions = {}): { pair: string; ratio: number; needs: number }[] {
  const c = resolveColors(t, o)
  const check = (pair: string, a: string, b: string, needs: number) => ({ pair, ratio: contrast(a, b), needs })
  return [
    check('ink on surface', c.ink, c.surface, 7),
    check('ink on inset', c.ink, c.inset, 4.5),
    check('inkSoft on surface', c.inkSoft, c.surface, 4.5),
    check('inkSoft on inset', c.inkSoft, c.inset, 4.5),
    check('accentInk on surface', c.accentInk, c.surface, 4.5),
    check('onAccent on accent', c.onAccent, c.accent, 4.5),
    check('good on surface', c.good, c.surface, 4.5),
    check('bad on surface', c.bad, c.surface, 4.5),
    check('warn on surface', c.warn, c.surface, 3),
    check('world on worldShade', c.world, c.worldShade, 7),
    check('worldSoft on worldShade', c.worldSoft, c.worldShade, 4.5),
    ...c.rarity.map((r, i) => check(`rarity ${i} on surface`, r, c.surface, 3)),
  ]
}
