import { fbm2, hash01, Rng } from '@gf/core'
import { box, brush, diamond, dot, mixColor, type Pt, ragged, rough, span, svgUrl, taper, textureUrl, tiled } from './ornament.ts'
import { defineTheme, type ThemeColors } from './theme.ts'

/** Every mark here is cut, not drawn: edges wander, cuts start blunt and end thin. */
const cut = (a: Pt, b: Pt, width: number, seed: number, wobble = 0.8) => rough(span(a, b, 26), () => width, seed, wobble)
const gouge = (a: Pt, b: Pt, width: number, seed: number) =>
  rough(span(a, b, 7), (t) => width * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.14)) ** 0.7, seed, 0.35)

/** The border of a printed block: a thick rule, a thin one, and a wheat ear in each corner. */
function frame(c: ThemeColors) {
  const S = 360
  const corner = (seed: number) => {
    let d = cut([8, 14], [200, 14], 7.5, seed) + cut([14, 8], [14, 200], 7.5, seed + 1)
    d += cut([64, 28], [200, 28], 2.2, seed + 2, 0.5) + cut([28, 64], [28, 200], 2.2, seed + 3, 0.5)
    // An ear of wheat along the diagonal, bent to fit the corner.
    const stem: Pt[] = [
      [30, 30],
      [46, 45],
      [62, 61],
      [78, 78],
    ]
    d += rough(stem, () => 2.4, seed + 4, 0.4)
    for (let i = 0; i < 5; i++) {
      const t = 36 + i * 9.2
      const reach = 15 - i * 1.6
      d += gouge([t, t], [t + reach * 1.25, t - reach * 0.32], 6.6, seed + 10 + i)
      d += gouge([t, t], [t - reach * 0.32, t + reach * 1.25], 6.6, seed + 20 + i)
    }
    d += gouge([79, 79], [94, 94], 7.6, seed + 30)
    return `<path fill="${c.line}" d="${d}"/>`
  }
  const at = [
    `<g>${corner(3)}</g>`,
    `<g transform="translate(${S} 0) scale(-1 1)">${corner(40)}</g>`,
    `<g transform="translate(0 ${S}) scale(1 -1)">${corner(80)}</g>`,
    `<g transform="translate(${S} ${S}) scale(-1 -1)">${corner(120)}</g>`,
  ]
  return svgUrl(at.join(''), S, S)
}

/** A plank painted solid: the highlight behind whatever is chosen. */
function plank(color: string, seed: number, knots = true) {
  const W = 720
  const H = 84
  const edge = ragged(box(8, 6, W - 16, H - 12, 15), seed, 2.4)
  const r = new Rng(seed)
  let grain = ''
  if (knots)
    for (let i = 0; i < 26; i++) {
      // Only along the edges: a grain line through the middle would strike out the words.
      const y = i % 2 ? r.range(8, 13) : r.range(H - 13, H - 8)
      const x = r.range(-20, W - 60)
      const len = r.range(50, 190)
      grain += rough(span([x, y], [x + len, y + r.range(-2, 2)], 9), (t) => 1.5 * Math.sin(Math.PI * t), seed + i, 0.35)
    }
  return svgUrl(
    `<mask id="m"><rect width="${W}" height="${H}" fill="#fff"/><path fill="#000" d="${grain}"/></mask><path fill="${color}" mask="url(#m)" d="${edge}"/>`,
    W,
    H,
    'preserveAspectRatio="none"',
  )
}

function rule(c: ThemeColors) {
  const W = 460
  const m = W / 2
  let d = cut([10, 12], [m - 36, 12], 3.4, 5) + cut([m + 36, 12], [W - 10, 12], 3.4, 6)
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++)
      d +=
        gouge([m + s * (12 + i * 8), 12], [m + s * (20 + i * 8), 4 + i], 4.4, 9 + i) +
        gouge([m + s * (12 + i * 8), 12], [m + s * (20 + i * 8), 20 - i], 4.4, 19 + i)
  return svgUrl(
    `<path fill="${c.line}" d="${d}"/><path fill="${c.ornament}" d="${ragged(
      [
        [m, 3],
        [m + 9, 12],
        [m, 21],
        [m - 9, 12],
      ],
      4,
      0.7,
    )}"/>`,
    W,
    24,
  )
}

/** A carved well for an item: a rough square with its corners nicked. */
function well(face: string, edge: string, seed: number) {
  const outer = ragged(
    [
      [14, 4],
      [64, 3],
      [114, 4],
      [124, 14],
      [125, 64],
      [124, 114],
      [114, 124],
      [64, 125],
      [14, 124],
      [4, 114],
      [3, 64],
      [4, 14],
    ] as Pt[],
    seed,
    1.3,
  )
  const inner = ragged(box(10, 10, 108, 108, 13), seed + 5, 1.5)
  return svgUrl(`<path fill="${edge}" d="${outer}"/><path fill="${face}" d="${inner}"/>`, 128, 128)
}

/** A round block with rays cut into its rim. */
function sun(face: string, edge: string, c: ThemeColors, seed: number) {
  const at = (a: number, r: number): Pt => [100 + Math.cos(a) * r, 100 + Math.sin(a) * r]
  const ring = (r: number, s: number, w: number) =>
    ragged(
      Array.from({ length: 44 }, (_, i) => at((i / 44) * Math.PI * 2, r)),
      s,
      w,
    )
  let rays = ''
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + 0.05
    rays += gouge(at(a, 80), at(a, i % 2 ? 91 : 95), i % 2 ? 5 : 7, seed + i)
  }
  return svgUrl(
    `<path fill="${edge}" d="${ring(98, seed, 1.4)}"/><path fill="${c.backdrop}" d="${rays}"/><path fill="${c.backdrop}" d="${ring(76, seed + 1, 1.2)}"/><path fill="${face}" d="${ring(71, seed + 2, 1.3)}"/>`,
    200,
    200,
  )
}

/** A ragged strip, for bars and thin lines. */
const strip = (color: string, seed: number, h = 24) =>
  svgUrl(`<path fill="${color}" d="${ragged(box(3, 3, 634, h - 6, 11), seed, 1.5)}"/>`, 640, h, 'preserveAspectRatio="none"')

/** A torn slip of paper. */
const slip = (color: string, seed: number) =>
  svgUrl(`<path fill="${color}" d="${ragged(box(6, 6, 468, 108, 9), seed, 2.6)}"/>`, 480, 120, 'preserveAspectRatio="none"')

/**
 * For folk tales told by firelight. Black ink, cream paper, and two colors
 * printed slightly out of line, as if every page came off a carved block.
 */
export const broadside = defineTheme({
  id: 'broadside',
  name: 'Broadside',
  color: {
    backdrop: '#17130f',
    surface: '#1c1712',
    inset: '#2c241b',
    ink: '#eee4cc',
    inkSoft: '#c0b192',
    line: '#87775c',
    accent: '#eee4cc',
    onAccent: '#17130f',
    accentInk: '#ee7c62',
    ornament: '#dba443',
    world: '#f4ead2',
    worldSoft: '#ddd0b2',
    worldShade: '#120d08',
    good: '#a3c170',
    bad: '#ee7c62',
    warn: '#dba443',
    health: '#c8371f',
    healthLost: '#ecd49a',
    mana: '#6ba3b2',
    stamina: '#dba443',
    shield: '#c9c3b2',
    experience: '#dba443',
    stagger: '#eee4cc',
    rarity: ['#c0b192', '#a3c170', '#7fb6c6', '#c99bc4', '#eab04c'],
    elements: {
      physical: '#cfc3a8',
      fire: '#ee7c62',
      frost: '#9cc9d2',
      lightning: '#ecc75c',
      wind: '#a9c9ae',
      water: '#7fb6c6',
      earth: '#c89a68',
      nature: '#a3c170',
      light: '#f2dc9c',
      void: '#bf9fcf',
    },
  },
  highContrast: {
    surface: '#000000',
    backdrop: '#000000',
    inset: '#1d1d1d',
    ink: '#ffffff',
    inkSoft: '#ffffff',
    line: '#e6dcc4',
    accent: '#ffffff',
    onAccent: '#000000',
    worldShade: '#000000',
    world: '#ffffff',
    worldSoft: '#ffffff',
    accentInk: '#ff9d86',
  },
  font: {
    display: { family: "'Grenze Gotisch Variable', 'Grenze', Georgia, serif", weight: 640, tracking: -0.006 },
    heading: { family: "'Grenze Gotisch Variable', 'Grenze', Georgia, serif", weight: 600, tracking: 0.002 },
    text: { family: "'IM Fell DW Pica', Georgia, serif", weight: 400, features: "'liga', 'dlig'" },
    label: { family: "'Grenze', Georgia, serif", weight: 500, tracking: 0.014 },
    number: { family: "'Grenze', Georgia, serif", weight: 600 },
  },
  type: { title: 218, h1: 92, h2: 50, h3: 33, body: 25, label: 23.5, small: 21.5, leading: 1.36 },
  icon: { weight: 2.1, join: 'miter', fill: 0.5 },
  motion: { enter: 0.3, exit: 0.14, quick: 0.12, ease: 'steps(4, end)' },
  sounds: {},
  map: {
    hand: 'carved',
    land: '#eee4cc',
    high: '#dbc9a0',
    water: '#1c1712',
    deep: '#120e0a',
    ink: '#1a140e',
    forest: '#4e5a35',
    road: '#a8482f',
    fog: '#17130f',
    route: '#c8371f',
    label: '#17130f',
  },
  art: (c) => ({
    frame: frame(c),
    rule: rule(c),
    ruleLight: rule({ ...c, line: c.world }),
    plank: plank(c.accent, 7),
    plankDim: plank(mixColor(c.surface, c.ink, 0.17), 9),
    plankRed: plank(mixColor(c.health, c.backdrop, 0.12), 12),
    well: well(c.inset, mixColor(c.line, c.surface, 0.25), 3),
    wellOn: well(mixColor(c.inset, c.ink, 0.22), c.ink, 3),
    wellFocus: well(c.accent, c.accent, 3),
    sun: sun(mixColor(c.inset, c.backdrop, 0.3), mixColor(c.line, c.ink, 0.28), c, 21),
    sunOn: sun(mixColor(c.health, c.backdrop, 0.2), c.ink, c, 21),
    strip: strip('#000', 5),
    slip: slip(c.ink, 6),
    slipDark: slip(mixColor(c.surface, c.backdrop, 0.4), 16),
    tear: svgUrl(
      `<path fill="#000" d="${brush(span([2, 12], [318, 12], 40), (t) => 17 * taper(1, 0.2)(t) ** 0.3)}"/>`,
      320,
      24,
      'preserveAspectRatio="none"',
    ),
    nick: svgUrl(`<path fill="${c.ornament}" d="${diamond(12, 12, 9)}${dot(12, 12, 2)}"/>`, 24, 24),
    // End grain and long pores, like the back of an inked block.
    wood: textureUrl(384, mixColor(c.ink, c.ornament, 0.35), (x, y) => {
      const wave = tiled(x, y, 384, (a, b) => fbm2(a / 210, b / 26, { octaves: 3, seed: 8 }))
      const rings = Math.abs(((wave * 5.2 + y / 24) % 1) - 0.5) * 2
      const pores = tiled(x, y, 384, (a, b) => fbm2(a / 60, b / 1.6, { octaves: 2, seed: 3 }))
      return Math.max(0, 0.012 + (1 - rings) ** 3 * 0.05 + (pores > 0.24 ? 0.05 : 0) + hash01(x, y) * 0.018)
    }),
  }),
  css: `
  --sheet: var(--art-wood), linear-gradient(var(--surface), var(--surface));
  --map-label: #17130f;
  --map-you: #b5301f;
  --map-halo: #eee4cc;
  --misprint: 0.028em 0.03em 0 #b5301f;

  /* --- a carved board across the whole screen --- */
  .page { grid-template-rows: 138u minmax(0, 1fr) auto; gap: 0; padding: 0 112u max(46u, env(safe-area-inset-bottom)); }
  .page-ground { background: var(--art-wood), var(--backdrop); }
  .page-ground::after { content: ''; position: absolute; inset: 14u; border: 96u solid transparent; border-image: var(--art-frame) 130 / 96u stretch; pointer-events: none; }
  .page-head { padding-block-start: 30u; }
  .page-title { line-height: 1; text-shadow: var(--misprint); }
  .page-foot { padding-inline: 14u; min-height: 40u; color: var(--ink-soft); }
  .page-body { margin-block: 4u 10u; }
  .leaf { padding-block: 26u; padding-inline: 14u 46u; }
  .leaf-b { padding-block: 26u; padding-inline: 56u 14u; }
  .leaf-b::before { content: ''; position: absolute; inset-block: 14u; inset-inline-start: 6u; width: 11u; background: var(--line); clip-path: polygon(0 0, 62% 1%, 100% 6%, 80% 31%, 100% 58%, 70% 80%, 92% 98%, 40% 100%, 22% 82%, 0 61%, 26% 40%, 6% 18%); }
  .screen:not([data-switched]) .page { animation: gf-press-in 0.26s steps(4, end) both; }
  .screen[data-switched] .leaf > * { animation: gf-enter 0.16s steps(3, end) both; }
  @keyframes gf-press-in { from { opacity: 0; transform: translateY(10u) scale(1.012); } }

  .section-head { color: var(--ornament); font: 600 calc(29 * var(--t))/1.1 var(--font-label); font-family: 'Grenze Gotisch Variable', 'Grenze', serif; letter-spacing: 0.01em; }
  .section-head::after { height: 5u; background: var(--line); mask: var(--art-strip) center / 100% 100%; opacity: 0.6; }

  /* --- tabs --- */
  .page-tabs { margin-inline-start: auto; }
  .page-tabs .tabs { gap: 0; }
  .page-tabs .tab { height: 70u; padding: 0 20u; gap: 9u; font: 600 calc(29 * var(--t))/1 'Grenze Gotisch Variable', 'Grenze', serif; letter-spacing: 0; }
  .page-tabs .tab .icon { display: none; }
  .page-tabs .tab::before { inset: 4u -6u; background: none; }
  .page-tabs .tab[aria-selected="true"], .page-tabs .tab:focus { color: var(--on-accent); }
  .page-tabs .tab[aria-selected="true"]::before, .page-tabs .tab:focus::before { background: var(--art-plank) center / 100% 100% no-repeat; }
  .page-tabs .tab:focus::before { filter: drop-shadow(0 5u 0 #b5301f); }
  .tab-badge { width: 20u; height: 20u; border-radius: 0; background: var(--art-nick) center / contain no-repeat !important; box-shadow: none; inset-block-start: 6u; inset-inline-end: -2u; }
  .leaf .tab { padding: 9u 18u; }
  .leaf .tab[aria-selected="true"]::before { background: var(--art-plank-dim) center / 100% 100% no-repeat; }
  .leaf .tab:focus::before { background: var(--art-plank) center / 100% 100% no-repeat; }
  &[data-tight] .leaf .tab { padding-inline: 13u; }
  &[data-tight] .leaf .tabs-wrap > .glyph { display: none; }
  .settings-nav .tab { font: 600 calc(38 * var(--t))/1 'Grenze Gotisch Variable', 'Grenze', serif; min-height: 64u; }

  /* --- what's chosen: a plank inked solid --- */
  .row::before, .field::before, .attribute::before, .side-item::before, .save::before, .difficulty-row::before { inset-inline: -8u; background: var(--art-plank) center / 100% 100% no-repeat; }
  .row[aria-current="true"]::before, .save[aria-current="true"]::before, .difficulty-row[aria-checked="true"]::before { opacity: 1; background-image: var(--art-plank-dim); }
  .row:focus::before, .field:focus::before, .attribute:focus::before, .side-item:focus::before, .save:focus::before, .difficulty-row:focus::before { background-image: var(--art-plank); }
  .row, .field, .bind { background: linear-gradient(90deg, var(--line) 0 5u, transparent 5u 14u) 14u 100% / 14u 1.5u repeat-x; }
  .row:focus, .field:focus { background: none; }
  /* Text keeps clear of the grain along a plank's edges. */
  .row { padding-block: 13u; line-height: 1.25; }
  .save { padding-block: 16u 17u; padding-inline: 9u 20u; line-height: 1.25; }
  .side-item { font-size: calc(60 * var(--t)); line-height: 1; padding: 11u 46u; }
  .side-menu { margin-inline-start: -46u !important; }
  .side-item::before { inset-block: 2u; }
  .side-item small { font-size: var(--size-body); }
  .fresh { width: 20u; height: 20u; border-radius: 0; background: var(--art-nick) center / contain no-repeat; }
  .row:focus .fresh { background: var(--art-nick) center / contain no-repeat; }
  .save-image { outline: 3u solid var(--line); outline-offset: -3u; filter: sepia(0.4) contrast(1.08); }

  .btn { min-height: 62u; padding-inline: 40u; font: 600 calc(29 * var(--t))/1 'Grenze Gotisch Variable', 'Grenze', serif; letter-spacing: 0.005em; }
  .btn::before { background: var(--art-plank-dim) center / 100% 100% no-repeat; }
  .btn[data-primary]::before { background-image: var(--art-plank-red); }
  .btn[data-primary] { color: #fff4dc; }
  .btn:focus, .btn[data-primary]:focus { color: var(--on-accent); }
  .btn:focus::before, .btn[data-primary]:focus::before { background: var(--art-plank) center / 100% 100% no-repeat; filter: drop-shadow(0 5u 0 #b5301f); }
  .btn-hold { mask: var(--art-strip) center / 100% 100%; }
  .stepper::before { background: var(--art-plank-dim) center / 100% 100% no-repeat; }
  .stepper:focus::before { background: var(--art-plank) center / 100% 100% no-repeat; }

  .slot { color: var(--rarity, var(--ink)); }
  .slot::before { background: var(--art-well) center / 100% 100% no-repeat; }
  .slot[aria-current="true"]::before, .slot[data-over]::before { background-image: var(--art-well-on); }
  .slot:focus { color: var(--on-accent); z-index: 2; transform: rotate(-2.5deg) scale(1.08); }
  .slot:focus::before { background-image: var(--art-well-focus); filter: drop-shadow(0 5u 0 #b5301f); }
  .slot[data-empty] { opacity: 0.4; }
  .slot-count { color: var(--ink); inset-block-end: 12u; inset-inline-end: 14u; }
  .slot:focus .slot-count { color: var(--on-accent); }
  .slot-mark { inset-block-start: 12u; inset-inline-start: 11u; }
  .slot-fresh { width: 20u; height: 20u; border-radius: 0; background: var(--art-nick) center / contain no-repeat; inset-block-start: 9u; inset-inline-end: 9u; }

  .medallion { width: 150u; height: 150u; }
  .medallion::before { background: var(--art-well-on) center / 100% 100% no-repeat; }
  .medallion .icon { width: 98u; height: 98u; }
  .level-badge { width: 164u; height: 164u; font: 640 calc(74 * var(--t))/1 var(--font-display); }
  .level-badge::before { background: var(--art-sun) center / contain no-repeat; }
  .h2 { text-shadow: var(--misprint); }
  .row .h2, .side-item, .btn, .save .h3 { text-shadow: none; }

  .slider-track { height: 12u; background: none; }
  .slider-track::before { content: ''; position: absolute; inset: 0; background: color-mix(in srgb, currentColor 30%, transparent); mask: var(--art-strip) center / 100% 100%; }
  .slider-fill { mask: var(--art-strip) center / 100% 100%; }
  .slider-knob { width: 22u; height: 22u; margin: -11u; rotate: 45deg; border: 3u solid var(--surface); }
  .field:focus .slider-knob { border-color: var(--accent); }
  .toggle { border-width: 3u; }
  .toggle::after { rotate: 45deg; width: 16u; inset-block: 4u; inset-inline-start: 5u; }
  [aria-checked="true"] > .field-value > .toggle::after { background: var(--ornament); }
  .field:focus .toggle::after { background: currentColor; }
  .choice-pips { height: 6u; }
  .choice-pips i { height: 5u; }
  .text-field input { background: var(--art-plank-dim) center / 100% 100% no-repeat; border: 0; }
  .text-field input:focus { box-shadow: 0 5u 0 -1u var(--accent-ink); }
  .meter { height: 16u; mask: var(--art-strip) center / 100% 100%; }
  .meter i { mask: none; }
  .effects li::before { background: var(--art-nick) center / contain no-repeat; rotate: none; width: 18u; height: 18u; margin-block-start: 0.32em; }

  /* --- skills --- */
  .node::before { border: 0; border-radius: 0; background: var(--art-well) center / 100% 100% no-repeat; }
  .node[data-major]::before { background: var(--art-sun) center / contain no-repeat; inset: -8u; }
  .node[data-state="available"]::before { background-image: var(--art-well-on); }
  .node[data-major][data-state="available"]::before { background-image: var(--art-sun); }
  .node[data-state="owned"] { color: #fff4dc; }
  .node[data-state="owned"]::before { background: var(--art-well-on) center / 100% 100% no-repeat; }
  .node[data-state="owned"] { color: var(--ornament); }
  .node[data-major][data-state="owned"]::before { background: var(--art-sun-on) center / contain no-repeat; }
  .node[data-major][data-state="owned"] { color: #fff4dc; }
  .node:focus::before { box-shadow: none; filter: drop-shadow(0 0 0 var(--ink)) drop-shadow(3u 0 0 var(--ink)) drop-shadow(-3u 0 0 var(--ink)) drop-shadow(0 3u 0 var(--ink)) drop-shadow(0 -3u 0 var(--ink)); }
  .node-rank { border: 0; background: var(--ink); color: var(--on-accent); font-weight: 600; }
  .tree-lines { stroke-width: 5; stroke-linejoin: miter; stroke: #4d4231; }
  .tree-lines path[data-on] { stroke-width: 8; stroke: #b5301f; }
  .leaf-tree { --tree-ground: var(--backdrop); }
  .tree-tabs { inset-inline-start: 14u; inset-block-start: 26u; }
  .tree-points { inset-inline-start: 14u; }
  .tree-points b { font: 640 calc(96 * var(--t))/0.9 var(--font-display); text-shadow: var(--misprint); }
  .loadout-slot > button { width: 112u; height: 112u; }
  .loadout-slot > button::before { background: var(--art-sun) center / contain no-repeat; border-radius: 0; }
  .loadout-slot > button:focus::before { background-image: var(--art-sun-on); box-shadow: none; }
  .loadout-slot > button .icon { width: 50u; height: 50u; }
  .spell-seal { stroke-width: 1.6; opacity: 0.3; }
  .codex-plate .sigil { stroke-width: 1.7; }
  .keeper blockquote { font: italic 400 calc(33 * var(--t))/1.25 var(--font-text); }

  .dialog { padding: 78u 88u 66u; }
  .dialog::before { background: var(--sheet); box-shadow: 0 0 0 5u var(--backdrop), 0 26u 80u rgb(0 0 0 / 0.6); }
  .dialog::after { content: ''; position: absolute; inset: 8u; z-index: -1; border: 84u solid transparent; border-image: var(--art-frame) 130 / 84u stretch; pointer-events: none; }
  .tip::before { background: var(--art-slip) center / 100% 100% no-repeat; box-shadow: none; }
  .tip { padding: 20u 26u; --ink: #17130f; --ink-soft: #55483a; --good: #3f5a1c; --bad: #9c2a18; color: var(--ink); }

  /* --- map --- */
  .leaf.leaf-map { margin-block: 14u 16u; }
  .map-rose { --rose-ink: #17130f; --rose-paper: #eee4cc; --rose-accent: #b5301f; }
  .pin-face::before { border-radius: 0; background: var(--art-well) center / 100% 100% no-repeat; border: 0; }
  .pin-name { font-weight: 600; }
  .minimap::after { inset: -19u; border: 0; box-shadow: none; background: var(--art-sun) center / contain no-repeat; mask: radial-gradient(circle, transparent 62%, #000 63%); }
  .minimap { --map-paper: #17130f; }

  /* --- in play --- */
  .level-medal { width: 116u; height: 116u; margin-inline-end: -10u; }
  .level-medal::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--art-sun) center / contain no-repeat; filter: drop-shadow(0 3u 5u rgb(0 0 0 / 0.5)); }
  .level-medal b { font: 640 calc(46 * var(--t))/1 var(--font-display); }
  .level-medal i { inset: 14u; }
  .bar { height: 15u; background: #17130f; mask: var(--art-strip) center / 100% 100%; border: 3.5u solid #17130f; }
  .vitals .bar-health, .boss .bar-health { height: 32u; border-width: 5u; }
  .plate .bar { height: 11u; border-width: 2.5u; }
  .bar-fill { background: linear-gradient(rgb(255 255 255 / 0.13) 34%, transparent 34%), var(--tone); }
  .vitals .bar-num { font-size: calc(30 * var(--t)); }
  .bar:has(.bar-num) { mask: none; }
  .bar-health:has(.bar-num) { clip-path: none; background: none; border-color: transparent; }
  .bar-health:has(.bar-num)::before { content: ''; position: absolute; inset: -5u; background: #17130f; mask: var(--art-strip) center / 100% 100%; }
  .status::before { border-radius: 0; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); padding: 5u; }
  .status::after { border-radius: 0; }
  .status[data-kind="debuff"]::before, .status[data-kind="debuff"]::after { border-radius: 0; rotate: 45deg; scale: 0.8; }
  .status b { border-radius: 0; background: #eee4cc; color: #17130f; }
  .ability-face::before { inset: -9u; border-radius: 0; opacity: 1; background: var(--art-sun) center / contain no-repeat; }
  .ability[data-active] .ability-face::before, .ability[data-selected] .ability-face::before { background-image: var(--art-sun-on); }
  .abilities { gap: 24u; }
  .wheel .radial-item::before { inset: -9u; background: var(--art-sun) center / contain no-repeat; }
  .wheel .radial-item[data-on]::before { background-image: var(--art-sun-on); }
  .combo-rank { font: 640 calc(210 * var(--t))/0.8 var(--font-display); text-shadow: 0.03em 0.032em 0 #b5301f; filter: drop-shadow(0 2u 8u rgb(18 13 8 / 0.6)); }
  .toast { color: #17130f; text-shadow: none; padding-block: 14u; padding-inline: 22u 40u; --ink: #17130f; }
  .toast::before { background: var(--art-slip) center / 100% 100% no-repeat; box-shadow: none; filter: drop-shadow(0 4u 8u rgb(18 13 8 / 0.5)); }
  .toast .icon { color: #17130f; filter: none; }
  .toast small { color: #55483a; }
  .toast[data-tone="quest"] .icon, .toast[data-tone="level"] .icon { color: #a52a18; }
  .prompt { background: none; isolation: isolate; }
  .prompt::before { content: ''; position: absolute; inset: -4u 0; z-index: -1; background: var(--art-slip-dark) center / 100% 100% no-repeat; opacity: 0.86; }
  .hint { padding: 56u 58u 50u; --hint: 560u; }
  .hint::before { background: var(--sheet); box-shadow: 0 0 0 4u var(--backdrop); }
  .hint::after { content: ''; position: absolute; inset: 7u; z-index: -1; border: 62u solid transparent; border-image: var(--art-frame) 130 / 62u stretch; pointer-events: none; }
  .objective h3 { font-size: calc(33 * var(--t)); }
  .objective::before { width: 20u; height: 20u; rotate: none; background: var(--art-nick) center / contain no-repeat; }
  .boss-name { font-size: calc(66 * var(--t)); line-height: 1; text-shadow: 0.03em 0.032em 0 #b5301f, 0 2u 14u rgb(18 13 8 / 0.8); }
  .area .display { text-shadow: 0.026em 0.028em 0 #b5301f, 0 3u 26u rgb(18 13 8 / 0.75); }
  .area-line { width: 460u; height: 24u; background: var(--art-rule-light) center / contain no-repeat; }

  .talk-shade { background: linear-gradient(0deg, rgb(18 13 8 / 0.94) 52%, transparent); }
  .talk-name b { color: var(--world); font-size: calc(48 * var(--t)); line-height: 1; text-shadow: 0.03em 0.032em 0 #b5301f; }
  .talk-choice::before { background: var(--art-slip-dark) center / 100% 100% no-repeat; }
  .talk-choice { padding: 14u 30u; }
  .talk-choice:focus::before { background: var(--art-plank) center / 100% 100% no-repeat; inset: -4u -14u; }

  /* --- title and big moments --- */
  .title-shade { background: linear-gradient(90deg, rgb(18 13 8 / 0.9), rgb(18 13 8 / 0.55) 36%, transparent 66%); }
  .title-name { line-height: 0.82; text-shadow: 0.024em 0.026em 0 #b5301f, 0 4u 34u rgb(18 13 8 / 0.6); }
  .title-seal { width: 660u; height: 660u; inset-block-end: -190u; inset-inline-start: -210u; color: var(--ornament); opacity: 0.34; stroke-width: 1.7; }
  .title-tagline { font-size: calc(33 * var(--t)); font-style: italic; text-shadow: 0 1u 12u rgb(18 13 8 / 0.9); }
  /* Text stops shrinking before the layout does, so in a low window the menu would crowd out the name above it. */
  @media (max-height: 640px) { &:not([data-size="compact"]) .title .side-item { font-size: calc(48 * var(--t)); padding-block: 8u; } }
  .loading { background: var(--art-wood), var(--backdrop); }
  .loading-seal { stroke-width: 1.3; color: var(--ornament); opacity: 0.5; }
  .loading .display, .fall .display, .card .display, .victory .display { text-shadow: 0.024em 0.026em 0 #b5301f; line-height: 0.88; }
  .fall .display, .victory .display { line-height: 1.04; }
  .loading-bar { height: 15u; mask: var(--art-strip) center / 100% 100%; }
  .card-line { height: 24u; width: 460u; background: var(--art-rule-light) left center / contain no-repeat; animation: gf-enter 0.5s 0.4s steps(4, end) both; }
  .victory-seal { stroke-width: 1.5; }
  .prose > p:first-child::first-letter { float: left; font: 640 calc(88 * var(--t))/0.74 var(--font-display); color: var(--accent-ink); margin-block: 7u 0; margin-inline-end: 10u; }
  .dialog .prose > p:first-child::first-letter, .settings-help .prose > p:first-child::first-letter { float: none; font: inherit; color: inherit; margin: 0; }

  &[data-size="compact"] .page { grid-template-rows: auto minmax(0, 1fr) auto; padding-inline: max(34u, env(safe-area-inset-left)); }
  &[data-size="compact"] .page-ground::after { inset: 5u; border-width: 56u; border-image-width: 56u; }
  &[data-size="compact"] .page-head { min-height: 92u; padding-block-start: 16u; gap: 4u 22u; }
  &[data-size="compact"] .page-title { font-size: calc(60 * var(--t)); }
  .page-tabs[data-short] .tab { height: 58u; padding-inline: 15u; }
  .page-tabs[data-short] .tab .icon { display: block; width: 30u; height: 30u; }
  .page-tabs[data-short] .tab span:not(.tab-badge) { display: none; }
  &[data-size="compact"] .leaf { padding-block: 12u 10u; padding-inline: 4u 22u; }
  &[data-size="compact"] .leaf-b { padding-block: 12u 10u; padding-inline: 30u 4u; }
  &[data-size="compact"][data-orient="portrait"] .leaf { padding: 12u 4u; }
  &[data-size="compact"][data-orient="portrait"] .leaf-b { padding-block-start: 24u; }
  &[data-size="compact"][data-orient="portrait"] .leaf-b::before { inset: 4u 0 auto; width: auto; height: 7u; clip-path: none; mask: var(--art-strip) center / 100% 100%; }
  &[data-size="compact"] .side-item { font-size: calc(44 * var(--t)); }
  &[data-size="compact"] .settings-nav .tab { font-size: calc(29 * var(--t)); min-height: 50u; }
  &[data-size="compact"] .medallion { width: 96u; height: 96u; }
  &[data-size="compact"] .medallion .icon { width: 62u; height: 62u; }
  &[data-size="compact"] .level-badge { width: 104u; height: 104u; font-size: calc(48 * var(--t)); }
  &[data-size="compact"] .loadout-slot > button { width: 78u; height: 78u; }
  &[data-size="compact"] .loadout-slot > button .icon { width: 36u; height: 36u; }
  &[data-tight]:not([data-size="compact"]) .hud:has(.minimap) .combo-rank { font-size: calc(165 * var(--t)); }
  &[data-size="compact"] .combo-rank { font-size: calc(120 * var(--t)); }
  &[data-size="compact"] .dialog { padding: 54u 56u 46u; }
  &[data-size="compact"] .title-seal { width: 400u; height: 400u; inset-block-end: -90u; inset-inline-start: -120u; }
  &[data-contrast="high"] { --sheet: linear-gradient(var(--surface), var(--surface)); --misprint: 0 0 0 transparent; }
`,
  loadFonts: () =>
    Promise.all([
      import('@fontsource-variable/grenze-gotisch'),
      import('@fontsource/im-fell-dw-pica/400.css'),
      import('@fontsource/im-fell-dw-pica/400-italic.css'),
      import('@fontsource/grenze/500.css'),
      import('@fontsource/grenze/600.css'),
      import('@fontsource/grenze/500-italic.css'),
    ]),
})
