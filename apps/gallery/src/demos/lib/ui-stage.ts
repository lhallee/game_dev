import { defineColorScript, ParallaxScene, type RenderService } from '@gf/render'
import { broadside, builtInScreens, folio, meridian, type ScreenDef, strike, type Theme, type UiService, uiModule } from '@gf/ui'
import { fillSample } from '@gf/ui/sample'
import type { DemoContext } from '../../demo.ts'

const themes: Record<string, Theme> = { folio, strike, broadside, meridian }
type ThemeName = string

const query = new URLSearchParams(location.search)
const shooting = query.has('shot')
const known = (name: string | null): name is ThemeName => !!name && name in themes

/** What a screen needs to know when it opens, for the ones that need anything. */
const props: Record<string, object> = {
  chapter: { number: 'two', title: 'The Drowned Bell', detail: 'Harrow Reach, late autumn' },
  'boss-intro': { name: 'The Bellman', title: 'Keeper of the drowned hour' },
  confirm: { title: 'Overwrite this save?', text: 'The Drowned Bell, Harrow Reach. 11 hours played.', confirm: 'Overwrite', danger: true },
}

/** Open a screen, with sample content where it takes any. `&section=`, `&entry=`, and `&focus=` reach the screens that use them. */
export function show(ui: UiService, id: string) {
  ui.screens.closeAll()
  ui.screens.open(id, {
    section: query.get('section') ?? undefined,
    entry: query.get('entry') ?? undefined,
    focus: query.get('focus') ?? undefined,
    ...props[id],
  })
}

/**
 * The interface, filled with a made-up game. From the address:
 * `&theme=folio|strike|broadside|meridian`, `&lang=pseudo|he|…`, `&text=1.4`,
 * `&contrast=1`, `&device=keyboard|gamepad|touch`, `&pad=playstation`. Themes
 * and screens from a game's own files join these: `&with=games/x/src/menus.tsx`.
 */
export async function uiStage({ game, brought }: DemoContext, o: { screens?: boolean } = {}): Promise<UiService> {
  const things = Object.values(brought)
  const mine = things.filter(isScreen)
  for (const t of things.filter(isTheme)) themes[t.id] = t
  const wanted = query.get('theme')
  const theme = known(wanted) ? wanted : 'folio'
  game.attachInput(document.getElementById('view') as HTMLCanvasElement)
  await game.use(uiModule({ theme: themes[theme], root: document.getElementById('ui'), instant: shooting, devTools: !shooting }))
  const ui = game.service('ui')
  for (const s of mine) ui.screens.define(s)
  fillSample(ui)
  if (query.get('text')) ui.settings.set('accessibility.textSize', Number(query.get('text')))
  if (query.get('contrast')) ui.settings.set('accessibility.highContrast', true)
  if (query.get('lang')) ui.locale.language = query.get('lang') as string
  if (query.get('pad') === 'playstation') ui.pad.value = 'playstation'
  const device = query.get('device')
  if (device === 'gamepad' || device === 'touch' || device === 'keyboard') game.input.device = device
  if (!shooting) picker(ui, theme, o.screens ? [...mine, ...builtInScreens].map((s) => s.id) : [])
  await document.fonts.ready
  return ui
}

const isObject = (x: unknown): x is object => typeof x === 'object' && x !== null
const isScreen = (x: unknown): x is ScreenDef => isObject(x) && 'id' in x && 'view' in x
const isTheme = (x: unknown): x is Theme => isObject(x) && 'id' in x && 'color' in x && 'type' in x

/** Menus for whoever is browsing: which theme, and which screen. */
function picker(ui: UiService, theme: ThemeName, screens: string[]) {
  const bar = document.createElement('div')
  bar.style.cssText = 'position:absolute;left:50%;top:6px;translate:-50% 0;display:flex;gap:6px;opacity:.55'
  const select = (label: string, options: string[], now: string, pick: (v: string) => void) => {
    const s = document.createElement('select')
    s.ariaLabel = label
    s.style.cssText = 'font:12px/1.4 system-ui;color:#e9ecf5;background:#0d0f16;border:1px solid #ffffff40;padding:3px 6px'
    for (const v of options) s.add(new Option(v, v, false, v === now))
    s.addEventListener('change', () => {
      pick(s.value)
      s.blur()
    })
    bar.append(s)
  }
  select('Theme', Object.keys(themes), theme, (v) => ui.setTheme(themes[v as ThemeName]))
  if (screens.length)
    select(
      'Screen',
      screens.filter((id) => id !== 'cutscene'),
      query.get('screen') ?? 'inventory',
      (v) => show(ui, v),
    )
  document.getElementById('ui')?.append(bar)
}

/** One coast in four kinds of light, to suit each theme. */
const lights = defineColorScript({
  folio: {
    sun: { bearing: 11.5, height: 3.1 },
    clouds: { cover: 0.34, density: 1.3, cirrus: 1 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 5 },
    exposure: -0.55,
    grade: { saturation: 1.14, contrast: 1.12, shadows: '#2b3a78', highlights: '#ffd9a8', splitTone: 0.24, vignette: 0.26 },
  },
  strike: {
    sun: { bearing: 9, height: 1.4 },
    clouds: { cover: 0.52, density: 1.5, cirrus: 1 },
    fog: { density: 0.000014, height: 900, dust: 0, shafts: 0.6 },
    weather: { wind: 9 },
    exposure: -0.35,
    grade: { saturation: 1.25, contrast: 1.2, shadows: '#1a1d33', highlights: '#ff9a68', splitTone: 0.34, vignette: 0.3 },
  },
  broadside: {
    sun: { bearing: 180, height: -40 },
    moon: { bearing: 9.5, height: 7.6 },
    clouds: { cover: 0.28, density: 1, cirrus: 0.9 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 4 },
    exposure: 0.2,
    grade: { saturation: 0.9, shadows: '#1c2a56', highlights: '#e6e2cf', splitTone: 0.22, vignette: 0.3 },
  },
  meridian: {
    sun: { bearing: -70, height: 46 },
    clouds: { cover: 0.4, density: 1.1, cirrus: 0.6 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 6 },
    grade: { saturation: 1.05, vibrance: 0.2 },
  },
})

/** A drowned harbor in flat layers. The left third stays quiet, because that is where titles and menus go. */
export function coast(render: RenderService, ui: UiService) {
  const colors = render.playColorScript(lights)
  const follow = () => colors.goTo((ui.theme.value.id in lights ? ui.theme.value.id : 'folio') as keyof typeof lights)
  new ParallaxScene(render, {
    fov: 32,
    layers: [
      {
        kind: 'ridge',
        depth: 9000,
        base: 0.45, // even its lowest dip stays above the horizon
        height: 0.2,
        peaks: 5,
        roughness: 0.6,
        snow: 0.4,
        haze: 0.68,
        mist: 0.9,
        color: '#4a5870',
        seed: 14,
      },
      { kind: 'mist', depth: 8000, base: 0.4, height: 0.09, amount: 0.85, drift: 0.12 },
      { kind: 'ridge', depth: 5200, base: 0.35, height: 0.14, peaks: 7, roughness: 0.5, haze: 0.5, mist: 0.9, color: '#3d4f5e', seed: 33 },
      { kind: 'castle', depth: 3000, base: 0.3, height: 0.42, x: 0.24, towers: 6, haze: 0.3, mist: 0.85, color: '#3a4048', seed: 8 },
      { kind: 'mist', depth: 2700, base: 0.32, height: 0.12, amount: 1, drift: 0.3 },
      { kind: 'birds', depth: 2400, base: 0.7, height: 0.1, x: 0.1, count: 11, haze: 0.25, mist: 0, drift: 1.6, color: '#1b2028' },
      { kind: 'ridge', depth: 1500, base: 0.2, height: 0.1, peaks: 4, roughness: 0.25, haze: 0.22, mist: 0.8, color: '#2f4246', seed: 5 },
      { kind: 'mist', depth: 900, base: 0.2, height: 0.12, amount: 0.9, drift: 0.7 },
      {
        kind: 'forest',
        depth: 320,
        base: 0.02,
        height: 0.07,
        tree: 0.26,
        count: 26,
        clearing: 0.75,
        haze: 0.05,
        mist: 0.4,
        color: '#17292d',
        seed: 9,
      },
      {
        kind: 'ridge',
        depth: 62,
        base: -0.05,
        height: 0.19,
        peaks: 1,
        roughness: 0.08,
        x: 0.3,
        haze: 0,
        mist: 0,
        grass: 1,
        color: '#0d191c',
        seed: 4,
      },
      { kind: 'figure', depth: 61, base: 0.13, height: 0.2, x: 0.27, facing: -1, haze: 0, mist: 0, color: '#3a1c1e' },
    ],
  })
  return follow
}
