import { defaultBindings, Strings, tune } from '@gf/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { whenFontsLoad } from '../src/components/atoms.tsx'
import { addDevCommands, brief, complete, rangeFor, runCommand, words } from '../src/dev/commands.ts'
import {
  broadside,
  type ColorVision,
  contrastReport,
  defineTheme,
  folio,
  iconNames,
  Locale,
  meridian,
  PSEUDO,
  pseudo,
  resolveColors,
  strike,
  themeVariables,
} from '../src/index.ts'
import { codeForAction, controlName, glyphFor, padFamily } from '../src/input/glyphs.ts'
import { type Box, pickNext, pickWrap, Repeater } from '../src/input/nav.ts'
import { fan, stickPush } from '../src/input/touch-layout.ts'
import { contours, Grid, shoreDistance, soften } from '../src/map/field.ts'
import { gridStep } from '../src/map/overlay.ts'
import { timeText } from '../src/screens/talk.tsx'
import { fade, layoutUnit, scaleUnits, sizeClass } from '../src/sheet.ts'
import { boot } from './boot.ts'

/** How a color looks to someone with this kind of color vision, as OKLab. Matrices from Machado and others, 2009. */
function seenBy(kind: 'deutan' | 'protan' | 'tritan', hex: string): number[] {
  const m = {
    protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  }[kind]
  const rgb = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  const [r, g, b] = [0, 1, 2].map((i) => Math.min(1, Math.max(0, m[i * 3] * rgb[0] + m[i * 3 + 1] * rgb[1] + m[i * 3 + 2] * rgb[2])))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const n = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * n - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * n + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * n - 0.808675766 * s,
  ]
}
const distance = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

const box = (x: number, y: number, w = 100, h = 40): Box => ({ x, y, w, h })

describe('moving focus', () => {
  // Two columns: a short menu on the left, taller rows on the right.
  const menu = [box(0, 0), box(0, 50), box(0, 100)]
  const rows = [box(300, 0, 400, 60), box(300, 70, 400, 60), box(300, 140, 400, 60)]

  it('goes to the nearest thing that way', () => {
    expect(pickNext(menu[0], menu.slice(1), 'down')).toBe(0)
    expect(pickNext(menu[2], menu.slice(0, 2), 'up')).toBe(1)
  })
  it('crosses to whatever is level with it', () => {
    expect(pickNext(menu[1], rows, 'right')).toBe(1)
    expect(pickNext(rows[2], menu, 'left')).toBe(2)
  })
  it('prefers what is in line over what is closer but off to the side', () => {
    expect(pickNext(box(0, 0), [box(110, 90), box(260, 0)], 'right')).toBe(1)
  })
  it('stays put when nothing lies that way', () => {
    expect(pickNext(menu[0], menu.slice(1), 'up')).toBe(-1)
    expect(pickNext(menu[0], menu.slice(1), 'left')).toBe(-1)
  })
  it('does not mistake a wider neighbor in the same column for one further along', () => {
    expect(pickNext(box(0, 0, 100), [box(0, 50, 300)], 'right')).toBe(-1)
  })
  it('wraps to the far end of the same column', () => {
    expect(pickWrap(menu[2], [menu[0], menu[1], rows[0]], 'down')).toBe(0)
    expect(pickWrap(menu[0], [menu[1], menu[2], rows[2]], 'up')).toBe(1)
  })
  it('steps once, waits, then repeats', () => {
    const r = new Repeater(0.3, 0.1)
    const steps = Array.from({ length: 60 }, () => r.update('down', 1 / 60)).filter(Boolean).length
    // One at once, then one every tenth of a second after the first 0.3.
    expect(steps).toBeGreaterThanOrEqual(7)
    expect(steps).toBeLessThanOrEqual(9)
    expect(r.update('up', 1 / 60)).toBe('up')
    expect(r.update(null, 1 / 60)).toBeNull()
  })
})

describe('themes', () => {
  const themes = [folio, strike, broadside, meridian]
  const visions: ColorVision[] = ['off', 'deutan', 'protan', 'tritan']

  for (const theme of themes) {
    it(`${theme.name} is readable in every contrast and color setting`, () => {
      const bad = [false, true].flatMap((highContrast) =>
        visions.flatMap((vision) =>
          contrastReport(theme, { highContrast, vision })
            .filter((r) => r.ratio < r.needs)
            .map((r) => `${r.pair}: ${r.ratio.toFixed(2)} < ${r.needs} (${vision}${highContrast ? ', high contrast' : ''})`),
        ),
      )
      expect(bad).toEqual([])
    })
    it(`${theme.name} gives high contrast more contrast`, () => {
      const lowest = (highContrast: boolean) =>
        Math.min(
          ...contrastReport(theme, { highContrast })
            .slice(0, 3)
            .map((r) => r.ratio),
        )
      expect(lowest(true)).toBeGreaterThanOrEqual(7)
      expect(lowest(true)).toBeGreaterThan(lowest(false))
    })
  }

  it('can be changed in part without touching the original', () => {
    const before = structuredClone(folio.color)
    const frost = defineTheme({ id: 'frost', name: 'Frost', color: { accent: '#7fd6ff' }, type: { body: 25 } }, folio)
    expect(frost.color.accent).toBe('#7fd6ff')
    expect(frost.color.ink).toBe(folio.color.ink)
    expect(folio.color).toEqual(before)
    expect(themeVariables(frost)['--size-body']).toContain('25')
  })
  it('have the same set of variables, so a screen never meets one that is missing', () => {
    // Artwork belongs to each theme’s own CSS, and no screen refers to it.
    const names = (t: typeof folio) =>
      Object.keys(themeVariables(t))
        .filter((k) => !k.startsWith('--art-'))
        .sort()
    for (const t of themes) expect(names(t)).toEqual(names(folio))
  })
  it('keep colors with a meaning apart for every kind of color vision', () => {
    const close = themes.flatMap((theme) =>
      (['deutan', 'protan', 'tritan'] as const).flatMap((vision) => {
        const c = resolveColors(theme, { vision })
        const sets = { state: [c.good, c.bad, c.warn], meters: [c.health, c.stamina, c.mana], rarity: c.rarity }
        return Object.entries(sets).flatMap(([name, colors]) =>
          colors.flatMap((a, i) =>
            colors.slice(0, i).map((b) => ({
              pair: `${theme.id} ${vision} ${name}: ${b} and ${a}`,
              apart: distance(seenBy(vision, a), seenBy(vision, b)),
            })),
          ),
        )
      }),
    )
    // Colors 0.1 apart in OKLab can be told apart at a glance.
    expect(close.filter((p) => p.apart < 0.1)).toEqual([])
  })
})

describe('text', () => {
  const make = () => new Locale(new Strings())

  it('falls back to English, and to the key only when there is nothing at all', () => {
    const l = make()
    l.add('en', { greet: 'Hello, {name}', only: 'Only here' })
    l.add('fr', { greet: 'Bonjour, {name}' })
    l.language = 'fr'
    expect(l.t('greet', { name: 'Ana' })).toBe('Bonjour, Ana')
    expect(l.t('only')).toBe('Only here')
    expect(l.t('no.such.key')).toBe('no.such.key')
    expect(l.has('no.such.key')).toBe(false)
  })
  it('keeps the wording a game chose for itself', () => {
    const strings = new Strings()
    strings.add('en', { 'pause.title': 'Take a breath' })
    expect(new Locale(strings).t('pause.title')).toBe('Take a breath')
  })
  it('uses each language’s own plurals', () => {
    const l = make()
    l.add('en', { fish_one: '{count} fish hook', fish_other: '{count} fish hooks' })
    l.add('pl', { fish_one: '{count} haczyk', fish_few: '{count} haczyki', fish_many: '{count} haczyków', fish_other: '{count} haczyka' })
    expect([1, 2].map((count) => l.t('fish', { count }))).toEqual(['1 fish hook', '2 fish hooks'])
    l.language = 'pl'
    expect([1, 3, 5, 22].map((count) => l.t('fish', { count }))).toEqual(['1 haczyk', '3 haczyki', '5 haczyków', '22 haczyki'])
  })
  it('knows which languages read from right to left', () => {
    const l = make()
    for (const [code, rtl] of [
      ['en', false],
      ['he', true],
      ['ar-EG', true],
      ['ja', false],
    ] as const) {
      l.language = code
      expect(l.rtl).toBe(rtl)
    }
  })
  it('writes numbers the local way', () => {
    const l = make()
    l.language = 'de'
    expect(l.number(12345.5, 1)).toBe('12.345,5')
    expect(l.signed(3)).toBe('+3')
    expect(l.signed(0)).toBe('0')
    expect([59, 187, 3849].map((s) => l.duration(s))).toEqual(['0:59', '3:07', '1:04:09'])
  })
  it('stretches and marks pretend text without breaking its slots', () => {
    const l = make()
    l.add('en', { hp: 'Restores {n} health' })
    l.language = PSEUDO
    const t = l.t('hp', { n: 40 })
    expect(t).toMatch(/^\[.*40.*\]$/)
    expect(t).not.toMatch(/[a-zA-Z{]/)
    expect(t.length).toBeGreaterThan('Restores 40 health'.length * 1.25)
    expect(pseudo('{n}')).toContain('{n}')
  })
})

describe('typewriter', () => {
  it('rests after a sentence but not inside a number or an ellipsis', () => {
    const { at } = timeText('No. 3.5 km... yes', 50)
    const gap = (i: number) => at[i + 1] - at[i]
    expect(gap(2)).toBeGreaterThan(0.25)
    expect(gap(5)).toBeLessThan(0.05)
    expect(gap(10)).toBeLessThan(0.05)
    expect(gap(12)).toBeGreaterThan(0.25)
  })
  it('finds stressed words and counts letters, not code units', () => {
    const { parts, at } = timeText('Not *that* one 🜂', 30)
    expect(parts.map((p) => [p.text, p.strong])).toEqual([
      ['Not ', false],
      ['that', true],
      [' one 🜂', false],
    ])
    expect(at).toHaveLength(14)
  })
  it('shows everything at once when the player wants no typing', () => {
    expect(Math.max(...timeText('All of it. Now.', 0).at)).toBe(0)
  })
})

describe('control pictures', () => {
  it('follow the device and the make of the controller', () => {
    expect(controlName(codeForAction(defaultBindings, 'jump', 'keyboard'))).toBe('Space')
    const pad = codeForAction(defaultBindings, 'jump', 'gamepad')
    expect(pad?.startsWith('Pad:')).toBe(true)
    expect(controlName('Pad:A', 'playstation')).toBe('Cross')
    // The same place on the pad has another letter.
    expect(controlName('Pad:A', 'nintendo')).toBe('B')
    expect(glyphFor(undefined)).toEqual({ kind: 'none' })
  })
  it('recognize a controller by what the browser calls it', () => {
    expect(padFamily('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')).toBe('playstation')
    expect(padFamily('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox')
    expect(padFamily('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo')
  })
  it('come from a set of icons that is large enough to build a game with', () => {
    expect(iconNames.length).toBeGreaterThanOrEqual(80)
    expect(new Set(iconNames).size).toBe(iconNames.length)
  })
})

describe('touch', () => {
  it('ignores a resting thumb and reaches full push before the edge', () => {
    expect(stickPush(3, 2, 60)).toMatchObject({ x: 0, y: 0 })
    const { x, y } = stickPush(0, -58, 60)
    expect(x).toBeCloseTo(0)
    expect(y).toBeCloseTo(1)
    const far = stickPush(300, 300, 60)
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1)
    expect(far.far).toBeGreaterThan(5)
  })
  it('spreads buttons evenly along their arc', () => {
    expect(fan(3, 0, 90)).toEqual([0, 45, 90])
    expect(fan(1, 0, 90)).toEqual([45])
    expect(fan(0, 0, 90)).toEqual([])
  })
})

describe('layout', () => {
  it('turns units into lengths and leaves other words alone', () => {
    expect(scaleUnits('padding: 24u 1.5t; color: #12u3; --menu: 2')).toBe(
      'padding: calc(24 * var(--u)) calc(1.5 * var(--t)); color: #12u3; --menu: 2',
    )
  })
  it('sorts screens by the room they really have', () => {
    const at = (w: number, h: number) => sizeClass(w, h, layoutUnit(w, h))
    expect(at(1920, 1080)).toEqual({ size: 'wide', portrait: false })
    expect(at(3840, 2160)).toEqual({ size: 'wide', portrait: false })
    expect(at(844, 390).size).toBe('compact')
    expect(at(390, 844)).toEqual({ size: 'compact', portrait: true })
    // An upright tablet stacks its pages, and one on its side has room for both.
    expect(at(1024, 1366)).toEqual({ size: 'compact', portrait: true })
    expect(at(1366, 1024).size).not.toBe('compact')
  })
  it('measures again each time fonts arrive, until it is told to stop', () => {
    const fonts = Object.assign(new EventTarget(), { ready: new Promise(() => {}) })
    vi.stubGlobal('document', { fonts })
    let times = 0
    const stop = whenFontsLoad(() => times++)
    fonts.dispatchEvent(new Event('loadingdone'))
    fonts.dispatchEvent(new Event('loadingdone'))
    expect(times).toBe(2)
    stop()
    fonts.dispatchEvent(new Event('loadingdone'))
    expect(times).toBe(2)
    vi.unstubAllGlobals()
  })
  it('keeps shrinking what is over play on phones too small for the menus to follow', async () => {
    const { ui } = await boot()
    const at = (width: number, height: number) => {
      const unit = layoutUnit(width, height)
      ui.size.value = { ...sizeClass(width, height, unit), unit }
      ui.page.value = { width, height }
      return { menus: unit, play: ui.playUnit.value }
    }
    for (const [w, h] of [
      [3840, 2160],
      [1920, 1080],
      [960, 540],
      [1024, 1366],
      [844, 390],
      [390, 844],
    ] as const) {
      const size = at(w, h)
      expect(size.play, `${w}x${h}`).toBeCloseTo(size.menus, 2)
    }
    const small = at(667, 375)
    expect(small.play).toBeLessThan(small.menus * 0.85)
    // Turning the phone changes the layout, not the size of its buttons.
    expect(at(375, 667).play).toBeCloseTo(small.play)
  })
  it('fades from one strength to the other without a step', () => {
    const strengths = [...fade(80, 0, 0, 60).matchAll(/ ([\d.]+)%, transparent/g)].map((m) => Number(m[1]))
    expect(strengths[0]).toBe(80)
    expect(strengths.at(-1)).toBe(0)
    for (let i = 1; i < strengths.length; i++) expect(strengths[i]).toBeLessThanOrEqual(strengths[i - 1])
  })
})

describe('map drawing', () => {
  // An island: a cone whose edge is 10 steps from the middle.
  const n = 41
  const island = new Grid(n)
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) island.v[j * n + i] = 10 - Math.hypot(i - 20, j - 20)

  it('draws a coast as one closed line in the right place', () => {
    const lines = contours(island, 0)
    expect(lines).toHaveLength(1)
    const [coast] = lines
    expect(coast[0]).toEqual(coast.at(-1))
    for (const [x, y] of coast) expect(Math.hypot(x - 20, y - 20)).toBeCloseTo(10, 0)
    expect(soften(coast)[0]).toEqual(soften(coast).at(-1))
  })
  it('keeps lines that leave the map open', () => {
    const slope = new Grid(9)
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) slope.v[j * 9 + i] = i - 3.5
    const [line] = contours(slope, 0)
    expect(line.map((p) => p[0]).every((x) => Math.abs(x - 3.5) < 1e-6)).toBe(true)
    expect(Math.abs(line[0][1] - (line.at(-1)?.[1] ?? 0))).toBe(8)
  })
  it('knows how far the water is from land', () => {
    const d = shoreDistance(island)
    expect(d.at(20, 38)).toBeCloseTo(8, 0)
    expect(d.at(20, 20)).toBeLessThan(-9)
  })
  it('keeps grid lines at round distances', () => {
    for (const scale of [3, 0.4, 0.02]) {
      const step = gridStep(scale, 150)
      expect([1, 2, 5]).toContain(Number((step / 10 ** Math.floor(Math.log10(step))).toFixed(3)))
      expect(step * scale).toBeGreaterThan(55)
      expect(step * scale).toBeLessThanOrEqual(150)
    }
  })
})

describe('console', () => {
  const feel = tune('ui.test.feel', { speed: 5, floaty: false })
  afterEach(() => Object.assign(feel, { speed: 5, floaty: false }))

  it('reads a line the way it was meant', () => {
    expect(words('open craft {"tab": "two words"} "and more" x')).toEqual(['open', 'craft', '{"tab": "two words"}', 'and more', 'x'])
  })
  it('changes tunables, and explains what it can’t do', async () => {
    const { ui } = await boot()
    addDevCommands(ui)
    expect(await runCommand(ui, 'set ui.test.feel.speed 7.5')).toMatchObject({ ok: true })
    expect(feel.speed).toBe(7.5)
    expect(await runCommand(ui, 'set ui.test.feel.speed fast')).toMatchObject({ ok: false })
    expect((await runCommand(ui, 'flibber')).text).toMatch(/Try: help/)
    expect((await runCommand(ui, 'open cellar')).text).toMatch(/Try: screens/)
  })
  it('completes what was started', async () => {
    const { ui } = await boot()
    addDevCommands(ui)
    expect(complete(ui, 'op')).toContain('open')
    expect(complete(ui, 'open inv')).toEqual(['inventory'])
    expect(complete(ui, 'set test.feel.sp')).toEqual(['ui.test.feel.speed'])
  })
  it('runs a game’s own commands', async () => {
    const { ui } = await boot()
    addDevCommands(ui)
    ui.command('coins', 'coins <n>', ([n]) => `Now ${n}`)
    expect(await runCommand(ui, 'coins 40')).toEqual({ ok: true, text: 'Now 40' })
  })
  it('picks slider ranges with room on both sides of a default', () => {
    for (const v of [0, 0.05, 1, 5.6, 120, -30]) {
      const r = rangeFor(v)
      expect(r.min).toBeLessThanOrEqual(v)
      expect(r.max).toBeGreaterThan(v)
      expect(r.step).toBeLessThanOrEqual((r.max - r.min) / 40)
    }
    // A value someone already pushed further must still be on the slider.
    expect(rangeFor(1, 9).max).toBe(9)
  })
  it('prints things briefly', () => {
    expect(brief({ x: 1.23456789, y: 2, z: 3 })).toBe('1.2346, 2, 3')
    expect(brief(new Map([[1, 2]]))).toBe('Map of 1')
    expect(brief(Array.from({ length: 40 }))).toBe('40 items')
  })
})
