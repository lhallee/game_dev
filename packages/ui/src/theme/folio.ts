import { fbm2, hash01, Rng } from '@gf/core'
import {
  alpha,
  brush,
  diamond,
  dot,
  leaf,
  mixColor,
  type Pt,
  rough,
  smooth,
  span,
  spiral,
  star,
  svgUrl,
  taper,
  textureUrl,
  tiled,
} from './ornament.ts'
import { defineTheme, type ThemeColors } from './theme.ts'

/** Mirror a corner drawn at the top left into all four. */
const fourCorners = (inner: string, w: number, h: number) =>
  `<g>${inner}</g><g transform="translate(${w} 0) scale(-1 1)">${inner}</g><g transform="translate(0 ${h}) scale(1 -1)">${inner}</g><g transform="translate(${w} ${h}) scale(-1 -1)">${inner}</g>`

/** A double rule that curls into leaves at each corner, with a point of gold where the curls meet. */
function frame(c: ThemeColors) {
  const S = 320
  const curl = (flip: boolean) => {
    const f = (p: Pt): Pt => (flip ? [p[1], p[0]] : p)
    const run = smooth(
      [
        [122, 22],
        [88, 22],
        [62, 26],
        [44, 38],
      ] as Pt[],
      6,
    )
    const wind = spiral(48, 50, 13, -Math.PI * 0.62, -1.15, 0.14, 26)
    // It leaves the rule at the rule's own width, swells through the turn, and ends in a hairline.
    const width = (t: number) => (t < 0.4 ? 1.1 + (t / 0.4) * 1.5 : 2.6 - ((t - 0.4) / 0.6) * 1.9)
    return [
      `<path fill="${c.ink}" d="${brush([...run, ...wind].map(f), width)}"/>`,
      `<path fill="${c.ink}" d="${brush(
        smooth(
          [
            [96, 22],
            [84, 32],
            [82, 42],
            [88, 47],
          ] as Pt[],
          6,
        ).map(f),
        taper(1.7, 0.6),
      )}"/>`,
      `<path fill="${c.ink}" d="${leaf(f([80, 23]), flip ? Math.PI * 0.32 : Math.PI * 0.18, 17, 7.5, flip ? -0.2 : 0.2)}"/>`,
    ].join('')
  }
  const corner = [
    // The outer line steps inward at the corner, which leaves room for the gold.
    `<path fill="none" stroke="${c.ink}" stroke-width="2.4" stroke-linejoin="round" d="M130 10H34Q34 34 10 34V130"/>`,
    `<path fill="none" stroke="${c.ink}" stroke-width=".9" d="M130 15.5H39.5Q38 38 15.5 39.5V130"/>`,
    curl(false),
    curl(true),
    `<path fill="${c.ornament}" d="${diamond(20, 20, 7.5, 7.5)}"/><path fill="none" stroke="${c.ink}" stroke-width="1" d="${diamond(20, 20, 7.5, 7.5)}"/>`,
    `<path fill="${c.ornament}" d="${dot(64, 64, 2.6)}"/>`,
    `<path fill="${c.ink}" d="${leaf([57, 57], Math.PI * 0.25, 19, 8, 0)}"/>`,
  ].join('')
  const sides = `<path fill="none" stroke="${c.ink}" stroke-width="2.4" d="M130 10H190M130 310H190M10 130V190M310 130V190"/><path fill="none" stroke="${c.ink}" stroke-width=".9" d="M130 15.5H190M130 304.5H190M15.5 130V190M304.5 130V190"/><path fill="none" stroke="${c.ink}" stroke-width="1.1" d="M122 22H198M122 298H198M22 122V198M298 122V198"/>`
  return svgUrl(fourCorners(corner, S, S) + sides, S, S)
}

/** The highlight under a chosen line: one pass of a loaded brush, dry at the end. */
function wash(color: string, seed: number) {
  const W = 640
  const H = 80
  const body = rough(
    span([30, 40], [592, 40], 150),
    (t) => 58 + Math.sin(t * 9) * 3 + Math.sin(t * 41) * 0.8 - (t < 0.02 ? 9 : 0) - (t > 0.98 ? 8 : 0),
    seed,
    0.55,
  )
  const r = new Rng(seed)
  let hairs = ''
  // Bristles: many fine ones, a few that carry further.
  for (let i = 0; i < 34; i++) {
    const y = 11.5 + i * 1.72
    const long = r.chance(0.3)
    const reach = 600 + r.range(2, long ? 38 : 20)
    hairs += rough(span([566, y], [reach, y + r.range(-0.7, 0.7)], 8), (t) => 2.1 * (1 - t * 0.7), seed + i, 0.25)
    const start = 28 - r.range(1, r.chance(0.3) ? 22 : 10)
    hairs += rough(span([start, y], [58, y], 6), (t) => 0.9 + t * 1.5, seed + 90 + i, 0.2)
  }
  return svgUrl(`<path fill="${color}" d="${body}${hairs}"/>`, W, H, 'preserveAspectRatio="none"')
}

function rule(c: ThemeColors) {
  const W = 420
  const m = W / 2
  const half = (s: 1 | -1) =>
    `<path fill="currentColor" d="${brush(span([m + s * 26, 10], [m + s * 206, 10], 24), taper(2.2, 0.4))}"/><path fill="currentColor" d="${leaf([m + s * 12, 10], s > 0 ? -0.34 : Math.PI + 0.34, 20, 6, s * 0.3)}"/><path fill="currentColor" d="${leaf([m + s * 12, 10], s > 0 ? 0.34 : Math.PI - 0.34, 20, 6, s * -0.3)}"/>`
  return svgUrl(
    (half(1) + half(-1)).replaceAll('currentColor', c.ink) +
      `<path fill="${c.ornament}" stroke="${c.ink}" stroke-width=".8" d="${diamond(m, 10, 6.5, 6.5)}"/>`,
    W,
    20,
  )
}

/** A thin gilded frame for things held in the hand or drawn over the world. */
function gilt() {
  const S = 120
  const gold = `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="120"><stop stop-color="#f6e2a4"/><stop offset=".45" stop-color="#b9852f"/><stop offset=".6" stop-color="#f1d68c"/><stop offset="1" stop-color="#8a5f1e"/></linearGradient></defs>`
  const corner = `<path fill="none" stroke="url(#g)" stroke-width="2.6" d="M50 4H15Q15 15 4 15V50"/><path fill="url(#g)" d="${star(9, 9, 6, 4, 0.34)}"/>`
  return svgUrl(
    `${gold}${fourCorners(corner, S, S)}<path fill="none" stroke="url(#g)" stroke-width="2.6" d="M50 4H70M50 116H70M4 50V70M116 50V70"/>`,
    S,
    S,
  )
}

/** The rim around spells and items in play: two rings with beads between them. */
function medal(c: ThemeColors, active: boolean) {
  const a = active ? '#fff1bd' : '#f1d68c'
  let beads = ''
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2
    beads += dot(60 + Math.cos(t) * 52.5, 60 + Math.sin(t) * 52.5, i % 6 ? 1 : 2.7)
  }
  return svgUrl(
    `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".5" stop-color="${active ? '#e0a93f' : '#a9782a'}"/><stop offset="1" stop-color="#6d4917"/></linearGradient></defs><circle cx="60" cy="60" r="57" fill="none" stroke="url(#g)" stroke-width="3"/><circle cx="60" cy="60" r="48.5" fill="none" stroke="url(#g)" stroke-width="1.5"/><path fill="url(#g)" d="${beads}"/><circle cx="60" cy="60" r="59" fill="none" stroke="${c.worldShade}" stroke-opacity=".6"/>`,
    120,
    120,
  )
}

/** The frame of the small map: a flat ring marked like a compass. */
function bezel(c: ThemeColors) {
  let marks = ''
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2
    if (i % 9)
      marks += `M${(140 + Math.cos(t) * 128).toFixed(1)} ${(140 + Math.sin(t) * 128).toFixed(1)}L${(140 + Math.cos(t) * 132).toFixed(1)} ${(140 + Math.sin(t) * 132).toFixed(1)}`
  }
  let studs = ''
  for (let i = 0; i < 8; i++)
    studs += dot(140 + Math.cos((i * Math.PI) / 4) * 130, 140 + Math.sin((i * Math.PI) / 4) * 130, i % 2 ? 2 : 3.2)
  return svgUrl(
    `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#f6dfa0"/><stop offset=".5" stop-color="#b98a38"/><stop offset="1" stop-color="#6d4917"/></linearGradient></defs><circle cx="140" cy="140" r="130" fill="none" stroke="#1d140c" stroke-width="15"/><circle cx="140" cy="140" r="137" fill="none" stroke="url(#g)" stroke-width="3"/><circle cx="140" cy="140" r="123.5" fill="none" stroke="url(#g)" stroke-width="2"/><path stroke="${c.ornament}" stroke-width="1.2" d="${marks}"/><path fill="url(#g)" d="${studs}"/>`,
    280,
    280,
  )
}

/** An inked roundel for portraits of items, creatures, and levels. */
function cartouche(c: ThemeColors) {
  let rays = ''
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2
    const far = i % 6 ? 88.5 : 91
    rays += `M${(100 + Math.cos(t) * 84).toFixed(1)} ${(100 + Math.sin(t) * 84).toFixed(1)}L${(100 + Math.cos(t) * far).toFixed(1)} ${(100 + Math.sin(t) * far).toFixed(1)}`
  }
  let buds = ''
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * Math.PI * 2 + Math.PI / 4
    const [x, y] = [100 + Math.cos(t) * 92, 100 + Math.sin(t) * 92]
    buds += `<path fill="${c.ink}" d="${leaf([x, y], t + Math.PI / 2, 17, 6.5, -0.25)}${leaf([x, y], t - Math.PI / 2, 17, 6.5, 0.25)}"/><path fill="${c.ornament}" stroke="${c.ink}" stroke-width="1" d="${dot(x, y, 4)}"/>`
  }
  return svgUrl(
    `<circle cx="100" cy="100" r="92" fill="${c.surface}"/><circle cx="100" cy="100" r="92" fill="none" stroke="${c.ink}" stroke-width="2.4"/><circle cx="100" cy="100" r="81" fill="${mixColor(c.surface, c.inset, 0.7)}" stroke="${c.ink}" stroke-width="1"/><path stroke="${c.ink}" stroke-width="1.1" d="${rays}"/>${buds}`,
    200,
    200,
  )
}

/** The end pieces of a health bar: a gold bud with two leaves. */
function finial() {
  return svgUrl(
    `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#f6e2a4"/><stop offset=".5" stop-color="#b9852f"/><stop offset="1" stop-color="#7a5319"/></linearGradient></defs><g fill="url(#g)"><path d="${leaf([30, 20], Math.PI, 27, 11, 0)}"/><path d="${leaf([31, 17], Math.PI * 1.25, 17, 7, 0.2)}"/><path d="${leaf([31, 23], Math.PI * 0.75, 17, 7, -0.2)}"/><path d="${star(31, 20, 8, 4, 0.42)}"/></g>`,
    40,
    40,
  )
}

/**
 * A storybook laid open: laid paper, iron-gall ink, a red that has aged well,
 * and gold leaf used sparingly. The world stays visible around the book.
 */
export const folio = defineTheme({
  id: 'folio',
  name: 'Folio',
  color: {
    backdrop: '#17120d',
    surface: '#f0e6cf',
    inset: '#e4d6b7',
    ink: '#2a2118',
    inkSoft: '#66543f',
    line: '#b59d74',
    accent: '#9c3421',
    onAccent: '#fff6e2',
    accentInk: '#8f2d1b',
    ornament: '#c28f35',
    world: '#fff6e0',
    worldSoft: '#ead9b4',
    worldShade: '#140e08',
    good: '#3b6432',
    bad: '#a02d1d',
    warn: '#8f600f',
    health: '#b8341f',
    healthLost: '#f0c27c',
    mana: '#3a6fb0',
    stamina: '#8aa045',
    shield: '#a9c0cf',
    experience: '#c28f35',
    stagger: '#e2ad4a',
    rarity: ['#66543f', '#3b6432', '#274b73', '#6b3576', '#9a5a0c'],
    elements: {
      physical: '#66543f',
      fire: '#b03d1a',
      frost: '#2f7391',
      lightning: '#8d6a08',
      wind: '#3f7258',
      water: '#235d90',
      earth: '#7a5630',
      nature: '#44702a',
      light: '#92690c',
      void: '#553474',
    },
  },
  highContrast: {
    surface: '#fffaf0',
    inset: '#f2e8d2',
    ink: '#0d0a06',
    inkSoft: '#3a2e20',
    line: '#5b4a34',
    accent: '#7a1f0f',
    accentInk: '#7a1f0f',
    worldShade: '#000000',
    world: '#ffffff',
    worldSoft: '#ffffff',
  },
  font: {
    display: { family: "'Goudy Bookletter 1911', 'Alegreya Variable', Georgia, serif", weight: 400, tracking: -0.012 },
    heading: { family: "'Goudy Bookletter 1911', 'Alegreya Variable', Georgia, serif", weight: 400, tracking: 0 },
    text: { family: "'Alegreya Variable', Georgia, serif", weight: 430 },
    label: { family: "'Alegreya Sans', 'Alegreya Variable', system-ui, sans-serif", weight: 500, tracking: 0.02 },
    number: { family: "'Alegreya Sans', system-ui, sans-serif", weight: 500 },
  },
  type: { title: 196, h1: 68, h2: 42, h3: 29, body: 24, label: 22, small: 20.5, leading: 1.4 },
  icon: { weight: 1.45, join: 'round', fill: 0.2 },
  motion: { enter: 0.42, exit: 0.2, quick: 0.14, ease: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
  // Moving between tabs turns the page.
  sounds: { tab: 'ui/page' },
  map: {
    hand: 'engraved',
    land: '#fffaf0',
    high: '#ecd9b2',
    water: '#d5dfd6',
    deep: '#b9cdc9',
    ink: '#2f2418',
    forest: '#5d6b3c',
    road: '#8f4a2a',
    fog: '#ffffff',
    route: '#9c3421',
    label: '#2a2118',
  },
  art: (c) => ({
    frame: frame(c),
    rule: rule(c),
    ruleLight: rule({ ...c, ink: c.world, ornament: '#f1d68c' }),
    wash: wash(c.accent, 3),
    washInk: wash(alpha(c.ink, 1), 8),
    gilt: gilt(),
    medal: medal(c, false),
    medalOn: medal(c, true),
    bezel: bezel(c),
    finial: finial(),
    cartouche: cartouche(c),
    cartoucheFaint: cartouche({
      ...c,
      ink: mixColor(c.ink, c.surface, 0.62),
      ornament: mixColor(c.ornament, c.surface, 0.6),
      inset: c.surface,
    }),
    // Laid paper: faint chain lines, cloudy pulp, and a few fibers.
    paper: textureUrl(384, mixColor(c.ink, c.ornament, 0.35), (x, y) => {
      const pulp = tiled(x, y, 384, (a, b) => fbm2(a / 70, b / 70, { octaves: 4, seed: 5 })) * 0.05
      const lines = Math.cos((y / 384) * Math.PI * 2 * 96) * 0.007 + (Math.cos((x / 384) * Math.PI * 2 * 5) > 0.99 ? 0.016 : 0)
      return 0.014 + pulp + lines + hash01(x, y) * 0.035
    }),
  }),
  css: `
  --gold: linear-gradient(178deg, #f8e7b0, #c08c34 46%, #f3da94 58%, #8d611f);
  --sheet: var(--art-paper), radial-gradient(120% 110% at 50% 45%, transparent 55%, rgb(120 80 30 / 0.16)), linear-gradient(var(--surface), var(--surface));

  /* --- the open book --- */
  .page { grid-template-rows: 116u minmax(0, 1fr) auto; gap: 0; padding-block-start: 0; padding-inline: 104u; }
  .page-ground { background: radial-gradient(90% 80% at 50% 46%, rgb(23 18 13 / 0.62), rgb(23 18 13 / 0.93)); }
  .page-head { align-items: flex-end; color: var(--world); padding-block-end: 14u; }
  .page-title { text-shadow: 0 2u 14u rgb(0 0 0 / 0.6); }
  .page-foot { color: var(--world-soft); padding-block-start: 14u; }
  .page-body { margin-block-end: 10u; }
  .page-body::before { content: ''; position: absolute; inset: 7u -13u -11u; border-radius: 3u 3u 12u 12u; background: repeating-linear-gradient(90deg, #b8a274 0 1.5u, #e9dcb9 1.5u 3.4u); box-shadow: 0 36u 90u rgb(0 0 0 / 0.62), 0 6u 18u rgb(0 0 0 / 0.5); }
  .page-body::after { content: ''; position: absolute; inset: 7u 40% -11u; background: linear-gradient(90deg, transparent, rgb(30 18 6 / 0.5), transparent); pointer-events: none; }
  /* A page without leaves of its own is one large sheet. */
  .page-body:not(:has(.leaf)) { padding: 62u 66u 60u; }
  .page-body:not(:has(.leaf))::after { inset: 0; background: var(--sheet); }
  .page-body:not(:has(.leaf)) > * { position: relative; z-index: 1; }
  .spread { z-index: 1; }
  .leaf { isolation: isolate; padding: 62u 66u 60u; background: var(--sheet); }
  .leaf::before { content: ''; position: absolute; inset: 20u; border: 74u solid transparent; border-image: var(--art-frame) 118 / 74u; pointer-events: none; opacity: 0.85; }
  .leaf::after { content: ''; position: absolute; inset-block: 0; width: 120u; pointer-events: none; }
  .leaf-a::after { inset-inline-end: 0; background: linear-gradient(90deg, transparent, rgb(74 46 16 / 0.12) 55%, rgb(58 34 10 / 0.42)); }
  .leaf-b::after { inset-inline-start: 0; background: linear-gradient(270deg, transparent, rgb(74 46 16 / 0.1) 55%, rgb(58 34 10 / 0.36)); }
  &[dir="rtl"] .leaf-a::after { background: linear-gradient(270deg, transparent, rgb(74 46 16 / 0.12) 55%, rgb(58 34 10 / 0.42)); }
  &[dir="rtl"] .leaf-b::after { background: linear-gradient(90deg, transparent, rgb(74 46 16 / 0.1) 55%, rgb(58 34 10 / 0.36)); }
  .leaf::before, .leaf::after { z-index: -1; }
  .screen:not([data-switched]) .page { animation: gf-rise var(--enter) var(--ease) both; }
  .screen[data-switched] .leaf > * { animation: gf-enter calc(var(--enter) * 0.7) both; }

  .section-head { color: var(--accent-ink); font: 400 var(--size-h3)/1.1 var(--font-heading); letter-spacing: 0; }
  .section-head::after { height: 1.5u; background: linear-gradient(90deg, var(--line), transparent); }
  &[dir="rtl"] .section-head::after { background: linear-gradient(270deg, var(--line), transparent); }

  /* --- ribbons --- */
  .page-tabs { align-self: flex-start; margin-inline-start: auto; }
  .page-tabs .tabs { gap: 10u; align-items: flex-start; }
  .page-tabs .tab { flex-direction: column; justify-content: flex-end; gap: 2u; width: 118u; height: 88u; padding: 6u 4u 18u; color: #f4e5c2; font-size: calc(19 * var(--t)); }
  .page-tabs .tab::before { background: linear-gradient(90deg, rgb(0 0 0 / 0.28), transparent 18% 82%, rgb(0 0 0 / 0.28)), #57402b; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 13u), 0 100%); }
  .page-tabs .tab[aria-selected="true"] { height: 112u; color: #fff6e0; }
  .page-tabs .tab[aria-selected="true"]::before { background: linear-gradient(90deg, rgb(0 0 0 / 0.25), transparent 18% 82%, rgb(0 0 0 / 0.25)), var(--accent); }
  .page-tabs .tab:focus::before { filter: brightness(1.35); }
  .page-tabs .tab .icon { width: 34u; height: 34u; }
  .page-tabs .tabs-wrap > .glyph { margin-block-start: 26u; align-self: flex-start; }

  .tab:focus { color: var(--on-accent); }
  .leaf .tab { padding: 8u 22u; color: var(--ink-soft); }
  &[data-tight] .leaf .tabs { gap: 2u; }
  &[data-tight] .leaf .tab { padding-inline: 13u; }
  &[data-tight] .leaf .tabs-wrap > .glyph { display: none; }
  .leaf .tab::before { inset: -2u -8u; border: 0 solid transparent; opacity: 0; }
  .leaf .tab[aria-selected="true"] { color: var(--accent-ink); }
  .leaf .tab[aria-selected="true"]::before { opacity: 1; inset: auto 12u 0; height: 7u; background: var(--art-wash) center / 100% 100% no-repeat; }
  .leaf .tab:focus { color: var(--on-accent); }
  .leaf .tab:focus::before { opacity: 1; inset: -2u -8u; height: auto; background: none; border-width: 0 44u; border-image: var(--art-wash) 0 70 fill / 0 44u; }
  .settings-nav .tab { font: 400 var(--size-h3)/1.1 var(--font-heading); letter-spacing: 0; }
  .settings-nav .tab[aria-selected="true"]::before { opacity: 0.16; inset: -2u -8u; height: auto; background: none; border-width: 0 44u; border-image: var(--art-wash) 0 70 fill / 0 44u; }
  .settings-nav .tab:focus::before { opacity: 1; }

  /* --- chosen lines --- */
  .row::before, .field::before, .attribute::before, .side-item::before, .save::before, .difficulty-row::before { inset: -1u -10u; background: none; border: 0 solid transparent; border-width: 0 60u; border-image: var(--art-wash) 0 70 fill / 0 60u; transform-origin: left; }
  &[data-motion="full"] .row:focus::before, &[data-motion="full"] .field:focus::before, &[data-motion="full"] .side-item:focus::before, &[data-motion="full"] .save:focus::before { animation: gf-brush 0.2s var(--ease); }
  @keyframes gf-brush { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
  .row::before, .field::before, .attribute::before { inset-inline: -14u -32u; }
  .save::before, .difficulty-row::before { inset: -9u -14u; }
  .save::before { inset-inline-end: -22u; }
  .save-image { box-shadow: 0 0 0 2u var(--surface), 0 0 0 3.5u var(--line); }
  .side-item { padding-inline-end: 62u; }
  .row, .field, .bind { border-block-end: 1u solid color-mix(in srgb, var(--line) 45%, transparent); }
  .row:focus, .field:focus { border-color: transparent; }

  .side-item { font-size: calc(46 * var(--t)); }
  .side-item::before { inset: 2u -6u -2u; }
  .title .side-item, .pause .side-item { text-shadow: 0 1u 10u rgb(0 0 0 / 0.55); }

  .btn { min-height: 60u; padding-inline: 36u; }
  .btn::before { inset: 3u; background: var(--inset); box-shadow: 0 5u 14u rgb(60 36 10 / 0.28); }
  .btn::after { content: ''; position: absolute; inset: 0; border: 28u solid transparent; border-image: var(--art-gilt) 40 / 28u; pointer-events: none; }
  .btn[data-primary] { color: var(--on-accent); }
  .btn[data-primary]::before { background: var(--accent); }
  .btn:focus::before { background: var(--accent); box-shadow: 0 0 0 5u rgb(240 198 110 / 0.75), 0 6u 22u rgb(120 50 14 / 0.5); }
  .btn[data-primary]:focus::before { background: #b5402a; }

  .slot::before { background: linear-gradient(rgb(255 250 235 / 0.35), rgb(120 84 36 / 0.1)), var(--inset); border: 1.5u solid var(--line); box-shadow: inset 0 0 0 3u var(--surface), inset 0 0 0 4u color-mix(in srgb, var(--rarity, var(--line)) 75%, transparent); }
  .slot { color: var(--rarity, var(--ink)); }
  .slot[data-rarity="0"] { color: var(--ink); }
  .slot-count { color: var(--ink); }
  .slot[aria-current="true"]::before { border-color: var(--ink); box-shadow: inset 0 0 0 3u var(--surface), inset 0 0 0 5u var(--ornament); }
  .slot:focus::before { background: var(--accent); border-color: var(--accent); box-shadow: inset 0 0 0 3u var(--accent), inset 0 0 0 4.5u #f1d68c, 0 4u 18u rgb(80 30 10 / 0.45); }
  .slot:focus { color: var(--on-accent); transform: scale(1.06); z-index: 2; }
  .slot:focus .slot-count { color: var(--on-accent); }

  .medallion::before, .level-badge::before { background: var(--art-cartouche) center / contain no-repeat; }
  .medallion { width: 142u; height: 142u; }
  .medallion .icon { width: 47%; height: 47%; }
  .node::before { background: var(--art-cartouche) center / contain no-repeat; border: 0; }
  .node[data-state="locked"]::before { background: var(--art-cartouche-faint) center / contain no-repeat; }
  .node[data-state="owned"]::before { background: radial-gradient(circle, var(--accent) 62%, transparent 63%), var(--art-cartouche) center / contain no-repeat; }
  .node:focus::before { box-shadow: 0 0 0 4u var(--surface), 0 0 0 8u var(--accent), 0 8u 26u rgb(80 40 10 / 0.4); border-radius: 50%; }
  .tree { inset: 26u; }
  .tree-tabs { inset-block-start: 56u; inset-inline-start: 70u; }
  .tree-points { inset-block-end: 54u; inset-inline-start: 76u; }
  .leaf-map::before, .leaf-map::after { z-index: 2; }
  .map { inset: 26u; }
  .map canvas { mix-blend-mode: multiply; }
  .map-rose { inset-block-end: 58u; inset-inline-end: 64u; --rose-paper: #fbf3df; }
  .map-scale { inset-block-end: 62u; inset-inline-start: 72u; }
  .pin-name { font-style: italic; }
  .pin[data-rank="2"] .pin-name { font-style: normal; }
  .loadout-slot > button { width: 108u; height: 108u; }
  .loadout-slot > button::before { background: var(--art-cartouche) center / contain no-repeat; }
  .loadout-slot > button .icon { width: 50u; height: 50u; }
  .keeper blockquote { font: italic 430 var(--size-h3)/1.3 var(--font-text); }
  .page-tabs .tab-badge { inset-block-start: 8u; inset-inline-end: 10u; background: #f6d98d; box-shadow: 0 0 0 2u rgb(40 20 8 / 0.5); }

  .slider-track { height: 3u; }
  .slider-knob { width: 20u; height: 20u; margin: -10u; rotate: 45deg; border: 2u solid var(--surface); }
  .toggle { border-width: 1.5u; border-radius: 20u; }
  .toggle::after { border-radius: 50%; inset-block: 3u; inset-inline-start: 4u; }

  .dialog::before { background: var(--sheet); box-shadow: 0 30u 90u rgb(0 0 0 / 0.6); }
  .dialog::after { content: ''; position: absolute; inset: 14u; z-index: -1; border: 70u solid transparent; border-image: var(--art-frame) 118 / 70u; pointer-events: none; opacity: 0.85; }
  .dialog { padding: 74u 78u 66u; }
  .tip::before { background: var(--sheet); border: 1.5u solid var(--ink); outline: 1u solid var(--ink); outline-offset: -5u; }

  /* --- in play: gold set in the dark, and paper for what is written down --- */
  .level-medal { width: 108u; height: 108u; margin-inline-end: -14u; }
  .level-medal::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: var(--art-medal) center / contain no-repeat, radial-gradient(circle, #33271a, #1a130b 68%, transparent 69%); filter: drop-shadow(0 3u 6u rgb(0 0 0 / 0.5)); }
  .level-medal i { inset: 13u; }
  .bars { padding-block-start: 6u; }
  .bar { box-shadow: 0 0 0 1.5u #b98a38, 0 0 0 3u rgb(20 14 8 / 0.8); }
  .bar > .bar-fill { background: linear-gradient(rgb(255 255 255 / 0.3), transparent 42%, rgb(0 0 0 / 0.26)), var(--tone); }
  .vitals .bar { margin-inline-start: 12u; }
  .vitals .bar-health { margin-inline-start: 0; box-shadow: 0 0 0 2.5u #d3a64e, 0 0 0 4.5u rgb(20 14 8 / 0.85); }
  .vitals .bar-health::after, .boss .bar-health::after, .boss .bar-health::before { content: ''; position: absolute; inset-inline-start: calc(100% - 1u); top: 50%; width: 46u; height: 46u; translate: 0 -50%; scale: -1 1; background: var(--art-finial) center / contain no-repeat; filter: drop-shadow(0 1u 2u rgb(0 0 0 / 0.8)); }
  .boss .bar-health::before { inset-inline: auto calc(100% - 1u); scale: 1 1; }
  .vitals .bar-health:dir(rtl)::after, .boss .bar-health:dir(rtl)::after { scale: 1 1; }
  .boss .bar-health:dir(rtl)::before { scale: -1 1; }
  .bar-num { inset-inline-start: calc(100% + 54u); }
  .ability-face::before { inset: -8u; opacity: 1; background: var(--art-medal) center / contain no-repeat, radial-gradient(circle, color-mix(in srgb, var(--el, #3a2d1f) 46%, #1a130b) 30%, #1a130b 66%, transparent 67%); }
  .ability[data-active] .ability-face::before, .ability[data-selected] .ability-face::before { background: var(--art-medal-on) center / contain no-repeat, radial-gradient(circle, color-mix(in srgb, var(--el, #3a2d1f) 70%, #2a1d10) 30%, #1a130b 66%, transparent 67%); }
  .abilities { gap: 26u; }
  .wheel .radial-item::before { inset: -8u; background: var(--art-medal) center / contain no-repeat, radial-gradient(circle, #2f2417, #1a130b 66%, transparent 67%); }
  .wheel .radial-item[data-on]::before { background: var(--art-medal-on) center / contain no-repeat, radial-gradient(circle, var(--accent), #5c1c10 66%, transparent 67%); }

  .toast { color: var(--ink); text-shadow: none; padding-block: 9u; padding-inline: 18u 62u; }
  &[data-size="compact"][data-orient="portrait"] .toast { padding-inline-end: 46u; }
  .toast::before { background: var(--sheet); clip-path: polygon(0 0, 100% 0, calc(100% - 22u) 50%, 100% 100%, 0 100%); box-shadow: none; }
  .toast:dir(rtl)::before { background: var(--sheet); clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%, 22u 50%); }
  .toast { filter: drop-shadow(0 4u 9u rgb(20 12 4 / 0.45)); }
  .toast .icon { color: var(--tone, var(--ink)); filter: none; }
  .toast[data-tone="quest"] .icon, .toast[data-tone="level"] .icon { color: var(--accent-ink); }
  .toast small { color: var(--ink-soft); }
  .hint { padding: 40u 46u 38u; --hint: 540u; }
  .hint::before { background: var(--sheet); }
  .hint::after { content: ''; position: absolute; inset: 9u; z-index: -1; border: 50u solid transparent; border-image: var(--art-frame) 118 / 50u; opacity: 0.85; pointer-events: none; }
  .minimap { --map-paper: #efe4cb; }
  .minimap-land { isolation: isolate; box-shadow: 0 5u 14u rgb(0 0 0 / 0.5); }
  .minimap-land canvas { mix-blend-mode: multiply; }
  .minimap::after { inset: -16u; border: 0; box-shadow: none; background: var(--art-bezel) center / contain no-repeat; }
  .talk-name b { color: #f3d993; }
  .talk-name::after { content: ''; flex: 1; align-self: center; height: 1.5u; background: linear-gradient(90deg, #d3a64e, transparent); }
  &[dir="rtl"] .talk-name::after { background: linear-gradient(270deg, #d3a64e, transparent); }
  .talk-choice { padding-inline-start: 38u; }
  .talk-choice::before { background: linear-gradient(90deg, rgb(24 16 9 / 0.86), rgb(24 16 9 / 0.66)); clip-path: polygon(0 50%, 16u 0, 100% 0, 100% 100%, 16u 100%); }
  &[dir="rtl"] .talk-choice::before { clip-path: polygon(100% 50%, calc(100% - 16u) 0, 0 0, 0 100%, calc(100% - 16u) 100%); }
  .talk-choice:focus::before { inset: -5u -16u; clip-path: none; background: none; border: 0 solid transparent; border-width: 0 60u; border-image: var(--art-wash) 0 70 fill / 0 60u; }
  &[data-motion="full"] .talk-choice:focus::before { animation: gf-brush 0.2s var(--ease); }
  .area-line { width: 460u; height: 22u; background: var(--art-rule-light) center / contain no-repeat; }
  .card-line { width: 460u; height: 22u; background: var(--art-rule-light) left center / contain no-repeat; animation-name: gf-enter; }
  &[dir="rtl"] .card-line { background-position: right center; }

  /* --- title --- */
  .title-name { line-height: 0.86; text-shadow: 0 3u 0 rgb(20 14 8 / 0.35), 0 6u 34u rgb(20 14 8 / 0.65); }
  .title-seal { width: 620u; height: 620u; inset-block-end: -170u; inset-inline-start: -190u; color: #f1d68c; opacity: 0.34; stroke-width: 0.7; }
  .title-tagline { font-style: italic; text-shadow: 0 1u 12u rgb(20 14 8 / 0.8); }
  .prose > p:first-child::first-letter, .prose[data-drop]::first-letter { float: left; font: 400 calc(76 * var(--t))/0.76 var(--font-display); color: var(--accent-ink); margin-block: 6u 0; margin-inline-end: 9u; }
  .dialog .prose::first-letter, .settings-help .prose::first-letter { float: none; font: inherit; color: inherit; margin: 0; }

  &[data-size="compact"] .page { grid-template-rows: auto minmax(0, 1fr) auto; padding-inline: max(22u, env(safe-area-inset-left)); gap: 6u; }
  &[data-size="compact"] .page-head { min-height: 84u; padding-block-end: 8u; }
  &[data-size="compact"] .leaf { padding: 30u 30u 26u; }
  &[data-size="compact"] .leaf::before { inset: 8u; border-width: 44u; border-image-width: 44u; opacity: 0.7; }
  &[data-size="compact"] .leaf::after { display: none; }
  &[data-size="compact"] .medallion { width: 92u; height: 92u; }
  &[data-size="compact"] .loadout-slot > button { width: 74u; height: 74u; }
  &[data-size="compact"] .loadout-slot > button .icon { width: 36u; height: 36u; }
  &[data-size="compact"] .page-body::after { display: none; }
  .page-tabs[data-short] .tab { width: 74u; height: 66u; padding-block-end: 14u; }
  .page-tabs[data-short] .tab[aria-selected="true"] { height: 80u; }
  .page-tabs[data-short] .tab span { display: none; }
  &[data-size="compact"] .title-seal { width: 380u; height: 380u; inset-block-end: -90u; inset-inline-start: -110u; }

  &[data-contrast="high"] { --sheet: linear-gradient(var(--surface), var(--surface)); }
  &[data-contrast="high"] .leaf::after, &[data-contrast="high"] .page-body::after { display: none; }
`,
  loadFonts: () =>
    Promise.all([
      import('@fontsource/goudy-bookletter-1911'),
      import('@fontsource-variable/alegreya'),
      import('@fontsource-variable/alegreya/wght-italic.css'),
      import('@fontsource/alegreya-sans/400.css'),
      import('@fontsource/alegreya-sans/500.css'),
      import('@fontsource/alegreya-sans/700.css'),
    ]),
})
