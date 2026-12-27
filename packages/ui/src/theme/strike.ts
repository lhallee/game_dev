import { line, type Pt, svgUrl } from './ornament.ts'
import { defineTheme, type ThemeColors } from './theme.ts'

/** Three slashes that open every section, then a hairline. */
const slashes = (color: string) => {
  let d = ''
  for (let i = 0; i < 3; i++)
    d += line(
      [
        [8 + i * 13, 0],
        [15 + i * 13, 0],
        [9 + i * 13, 20],
        [2 + i * 13, 20],
      ] as Pt[],
      true,
    )
  return svgUrl(`<path fill="${color}" d="${d}"/>`, 46, 20)
}

function rule(c: ThemeColors) {
  let d = ''
  for (let i = 0; i < 9; i++)
    d += line(
      [
        [8 + i * 14, 4],
        [16 + i * 14, 4],
        [11.5 + i * 14, 20],
        [3.5 + i * 14, 20],
      ] as Pt[],
      true,
    )
  return svgUrl(`<path fill="${c.accent}" d="${d}"/><path fill="${c.line}" d="M136 11H640V13H135Z"/>`, 640, 24)
}

/** Fine diagonal stripes, for whatever can't be used yet. */
const hatch = (color: string, gap = 14, width = 3) =>
  svgUrl(
    `<path stroke="${color}" stroke-width="${width}" d="M${-gap} ${gap}L${gap} ${-gap}M0 ${gap * 2}L${gap * 2} 0M${gap} ${gap * 3}L${gap * 3} ${gap}"/>`,
    gap * 2,
    gap * 2,
  )

/**
 * For fast games. Black, white, and one hot color, on slabs that all lean the
 * same way. The type does the shouting, so there are no frames or textures.
 */
export const strike = defineTheme({
  id: 'strike',
  name: 'Strike',
  color: {
    backdrop: '#0c0d0f',
    surface: '#15171b',
    inset: '#24282f',
    ink: '#ffffff',
    inkSoft: '#b0b7c1',
    line: '#444b56',
    accent: '#ff4a2b',
    onAccent: '#120402',
    accentInk: '#ff7355',
    ornament: '#ff4a2b',
    world: '#ffffff',
    worldSoft: '#dfe3e8',
    worldShade: '#050607',
    good: '#4fd08b',
    bad: '#ff7a6b',
    warn: '#ffb020',
    health: '#ffffff',
    healthLost: '#ff4a2b',
    mana: '#39b7ff',
    stamina: '#ffd23a',
    shield: '#8fb0ff',
    experience: '#ffd23a',
    stagger: '#ffb020',
    rarity: ['#c3c8d0', '#4fd08b', '#58b0ff', '#c98cff', '#ffb020'],
    elements: {
      physical: '#d5dae1',
      fire: '#ff6a3c',
      frost: '#7fdcff',
      lightning: '#ffe04a',
      wind: '#79e6b4',
      water: '#4aa8ff',
      earth: '#d99a5b',
      nature: '#83d652',
      light: '#fff0a8',
      void: '#b98cff',
    },
  },
  highContrast: {
    surface: '#000000',
    backdrop: '#000000',
    inset: '#1c1c1c',
    inkSoft: '#ffffff',
    line: '#ffffff',
    worldShade: '#000000',
    worldSoft: '#ffffff',
    accent: '#ffd400',
    onAccent: '#000000',
    accentInk: '#ffd400',
  },
  font: {
    display: {
      family: "'Sofia Sans Extra Condensed Variable', Impact, sans-serif",
      weight: 900,
      style: 'italic',
      tracking: -0.018,
      case: 'uppercase',
    },
    heading: {
      family: "'Sofia Sans Extra Condensed Variable', Impact, sans-serif",
      weight: 850,
      style: 'italic',
      tracking: -0.004,
      case: 'uppercase',
    },
    text: { family: "'Sofia Sans Condensed Variable', 'Arial Narrow', sans-serif", weight: 430, tracking: 0.004 },
    label: { family: "'Sofia Sans Condensed Variable', 'Arial Narrow', sans-serif", weight: 650, tracking: 0.03, case: 'uppercase' },
    number: { family: "'Sofia Sans Condensed Variable', 'Arial Narrow', sans-serif", weight: 700 },
  },
  type: { title: 270, h1: 112, h2: 58, h3: 35, body: 24.5, label: 21, small: 20, leading: 1.34 },
  icon: { weight: 2, join: 'miter', fill: 0.24 },
  motion: { enter: 0.2, exit: 0.1, quick: 0.09, ease: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  sounds: {},
  map: {
    hand: 'flat',
    land: '#2b3038',
    high: '#59626f',
    water: '#14171c',
    deep: '#101216',
    ink: '#0c0d0f',
    forest: '#3b454f',
    road: '#aab2bd',
    fog: '#0c0d0f',
    route: '#ff4a2b',
    label: '#ffffff',
  },
  art: (c) => ({
    rule: rule(c),
    slash: slashes(c.accent),
    hatch: hatch(c.line),
    hatchFaint: hatch('#ffffff', 22, 4),
  }),
  css: `
  --lean: skewX(-12deg);
  --map-halo: #0c0d0f;

  /* --- pages: a big word, a slab, and the edge between them --- */
  .page { grid-template-rows: 156u minmax(0, 1fr) auto; gap: 0; padding: 0 96u max(24u, env(safe-area-inset-bottom)); }
  .page-ground { background: linear-gradient(97deg, var(--backdrop) 56%, #121418 56%); }
  .rule { background-position: left center; }
  &[dir="rtl"] .rule { scale: -1 1; }
  .page-head { align-items: center; gap: 60u; }
  .page-title { position: relative; font-size: var(--size-h1); line-height: 0.9; }
  .page-title::before { content: attr(data-text); content: attr(data-text) / ''; position: absolute; inset-block-start: -0.36em; inset-inline-start: -0.12em; font-size: 4.7em; line-height: 0.8; white-space: nowrap; color: transparent; -webkit-text-stroke: 1.6u rgb(255 255 255 / 0.075); pointer-events: none; }
  .page-body { margin-block: 0 14u; }
  .page-foot { color: var(--ink-soft); }
  .leaf { padding-block: 34u 24u; padding-inline: 0 70u; }
  .leaf-b { isolation: isolate; margin-inline-end: -96u; padding-block: 44u 30u; padding-inline: 120u 96u; }
  .leaf-b::before { content: ''; position: absolute; inset: 0; z-index: -1; background: #1b1e23; clip-path: polygon(104u 0, 100% 0, 100% 100%, 0 100%); }
  .leaf-b::after { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--accent); clip-path: polygon(104u 0, 112u 0, 8u 100%, 0 100%); }
  &[dir="rtl"] .leaf-b::before, &[dir="rtl"] .leaf-b::after { scale: -1 1; }
  .spread[data-ratio="index"] .leaf-b { padding-inline-start: 130u; }
  .screen:not([data-switched]) .leaf-b::before { animation: gf-slab 0.32s var(--ease) both; }
  .screen:not([data-switched]) .page-title { animation: gf-slam 0.26s var(--ease) both; }
  .screen[data-switched] .leaf > * { animation: gf-slide-in 0.2s var(--ease) both; }
  @keyframes gf-slab { from { transform: translateX(16%); opacity: 0; } }
  @keyframes gf-slam { from { transform: translateX(-60u); opacity: 0; } }
  @keyframes gf-slide-in { from { transform: translateX(26u); opacity: 0; } }

  .section-head { color: var(--ink); gap: 14u; }
  .section-head::before { content: ''; flex: none; width: 37u; height: 16u; background: var(--art-slash) left center / contain no-repeat; }
  .section-head::after { height: 2u; background: #2f343c; }

  /* --- tabs --- */
  .page-tabs { margin-inline-start: auto; }
  .page-tabs .tabs { gap: 6u; }
  .page-tabs .tab { height: 66u; padding: 0 22u; gap: 10u; }
  .page-tabs .tab::before { background: #1e2126; transform: var(--lean); }
  .page-tabs .tab .icon { display: none; }
  .tab[aria-selected="true"] { color: var(--ink); }
  .page-tabs .tab[aria-selected="true"] { color: #0c0d0f; }
  .page-tabs .tab[aria-selected="true"]::before { background: #fff; }
  .tab:focus, .page-tabs .tab:focus { color: var(--on-accent); }
  .page-tabs .tab:focus::before { background: var(--accent); }
  .tab-badge { width: 12u; height: 12u; border-radius: 0; transform: var(--lean); inset-block-start: -4u; inset-inline-end: 6u; }
  .leaf .tab { padding: 8u 20u; }
  .leaf .tab::before { transform: var(--lean); }
  .leaf .tab[aria-selected="true"]::before { background: linear-gradient(var(--accent), var(--accent)) 0 100% / 100% 6u no-repeat; }
  .leaf .tab:focus::before { background: var(--accent); }
  &[data-tight] .leaf .tab { padding-inline: 13u; }
  &[data-tight] .leaf .tabs-wrap > .glyph { display: none; }
  .settings-nav .tab { font: var(--slant-heading) var(--weight-heading) calc(40 * var(--t))/1 var(--font-heading); letter-spacing: 0; min-height: 62u; }
  .leaf .settings-nav .tab[aria-selected="true"]::before { background: #2a2f37; }
  .leaf .settings-nav .tab:focus::before { background: var(--accent); }

  /* --- what's chosen: a slab that shoots in from the left --- */
  .row::before, .field::before, .attribute::before, .side-item::before, .save::before, .difficulty-row::before { opacity: 1; transform: var(--lean) scaleX(0); transform-origin: left; transition: transform var(--quick) var(--ease); }
  &[dir="rtl"] :is(.row, .field, .attribute, .side-item, .save, .difficulty-row)::before { transform-origin: right; }
  .row[aria-current="true"]::before, .save[aria-current="true"]::before, .difficulty-row[aria-checked="true"]::before { opacity: 1; background: #2a2f37; transform: var(--lean) scaleX(1); }
  .row:focus::before, .field:focus::before, .attribute:focus::before, .side-item:focus::before, .save:focus::before, .difficulty-row:focus::before { background: var(--accent); transform: var(--lean) scaleX(1); }
  .row, .field, .bind { border-block-end: 1.5u solid #272b32; }
  .row:focus, .field:focus { border-color: transparent; }
  .row { transition: color var(--quick), padding var(--quick) var(--ease); }
  .row:focus { padding-inline-start: 32u; }
  .side-item { font-size: calc(66 * var(--t)); line-height: 1; padding-inline: 30u 60u; }
  .side-item:focus { padding-inline-start: 56u; }
  .save-image { clip-path: polygon(14u 0, 100% 0, calc(100% - 14u) 100%, 0 100%); }
  .save-big { clip-path: polygon(0 0, 100% 0, calc(100% - 60u) 100%, 0 100%); }
  .save { padding-inline-start: 24u; }
  .fresh { border-radius: 0; width: 12u; height: 12u; transform: var(--lean); }

  .btn { min-height: 62u; padding-inline: 40u; font: var(--slant-heading) var(--weight-heading) calc(31 * var(--t))/1 var(--font-heading); letter-spacing: 0.01em; }
  .btn::before { transform: var(--lean); background: #2f353e; }
  .btn:active::before { transform: var(--lean) scale(0.97); }
  .btn[data-primary] { color: #0c0d0f; }
  .btn[data-primary]::before { background: #fff; }
  .btn:focus, .btn[data-primary]:focus { color: var(--on-accent); }
  .btn:focus::before, .btn[data-primary]:focus::before { background: var(--accent); }
  .btn-hold { transform: var(--lean); }
  .btn-icon { padding-inline: 0; width: 66u; }
  .stepper::before { transform: var(--lean); }

  .slot { color: var(--rarity, var(--ink)); }
  .slot[data-rarity="0"] { color: #fff; }
  .slot::before { background: linear-gradient(0deg, var(--rarity, #3a404a) 6u, transparent 6u), #1f2329; clip-path: polygon(0 0, calc(100% - 18u) 0, 100% 18u, 100% 100%, 0 100%); }
  .slot[data-empty]::before { background: var(--art-hatch) center / 20u, #15171b; }
  .slot-count { color: #fff; inset-block-end: 11u; }
  .slot[aria-current="true"]::before { background: linear-gradient(0deg, var(--rarity, #3a404a) 6u, transparent 6u), #363c46; }
  .slot:focus { color: var(--on-accent); transform: scale(1.07); z-index: 2; }
  .slot:focus::before { background: var(--accent); }
  .slot:focus .slot-count { color: var(--on-accent); }
  .slot-fresh { border-radius: 0; inset-block-start: 5u; inset-inline-end: 24u; width: 12u; height: 12u; transform: var(--lean); }

  .medallion { width: 156u; height: 128u; color: #0c0d0f; }
  .medallion::before { border-radius: 0; background: var(--rarity, #dfe3e8); transform: var(--lean); }
  .medallion .icon { width: 84u; height: 84u; }
  .level-badge { color: #0c0d0f; width: 150u; height: 124u; font: italic 900 calc(108 * var(--t))/1 var(--font-display); }
  .level-badge::before { background: #fff; transform: var(--lean); }
  .steps li > i { transform: var(--lean); }

  .slider-track { height: 10u; transform: var(--lean); background: color-mix(in srgb, currentColor 20%, transparent); }
  .slider-knob { width: 10u; height: 30u; margin: -15u -5u; }
  .toggle { transform: var(--lean); border-width: 2.5u; }
  .choice-pips i { transform: var(--lean); height: 5u; }
  .text-field input { border-block-end-width: 5u; }
  .meter { transform: var(--lean); }

  /* --- skills --- */
  .node::before { border-radius: 0; rotate: 45deg; scale: 0.76; background: #1f2329; border-width: 3u; }
  .node[data-state="available"]::before { border-color: #fff; }
  .node[data-state="owned"]::before { background: var(--accent); border-color: var(--accent); }
  .node:focus::before { box-shadow: 0 0 0 5u var(--backdrop), 0 0 0 10u #fff; }
  .node-burst { border-radius: 0; rotate: 45deg; }
  .node-rank { border: 0; background: #fff; color: #0c0d0f; font-weight: 750; inset-block-end: -17u; transform: var(--lean); }
  .tree-lines { stroke-width: 4; stroke: #39404a; }
  .tree-lines path[data-on] { stroke-width: 8; stroke: var(--accent); }
  .tree { inset: 0; }
  .leaf-tree { --tree-ground: var(--backdrop); }
  .tree-tabs { inset-inline-start: 0; inset-block-start: 26u; }
  .tree-points { inset-inline-start: 0; }
  .tree-points b { font: italic 900 calc(120 * var(--t))/0.8 var(--font-display); }
  .loadout-slot > button::before { border-radius: 0; background: linear-gradient(0deg, var(--el, #3a404a) 6u, transparent 6u), #14161a; transform: var(--lean); }
  .loadout-slot > button:focus { color: var(--on-accent); }
  .loadout-slot > button:focus::before { background: var(--accent); box-shadow: none; }
  .spell-seal, .codex-plate .sigil { display: none; }
  .codex-plate { height: 260u; color: #fff; }
  .codex-plate::before { width: 300u; height: 210u; border-radius: 0; background: var(--art-hatch-faint) center / 44u; opacity: 0.16; transform: var(--lean); }
  .keeper blockquote { font: italic 700 var(--size-h3)/1.2 var(--font-text); }

  /* --- dialogs cross the whole screen --- */
  .dialog { width: 100%; margin: 0; padding: 74u max(200u, 11%) 70u; }
  .dialog::before { inset: 0 -4%; background: #15171b; border-block: 7u solid var(--accent); transform: skewY(-2.4deg); }
  .dialog > * { max-width: 980u; }
  .screen:not([data-leaving]) .dialog { animation: gf-slam 0.22s var(--ease) both; }
  .dialog-shade { opacity: 0.82; }
  .tip::before { background: #fff; clip-path: polygon(0 0, calc(100% - 16u) 0, 100% 16u, 100% 100%, 0 100%); }
  .tip { color: #0c0d0f; --ink: #0c0d0f; --ink-soft: #434a54; --good: #00713c; --bad: #b3200a; }

  /* --- map --- */
  .leaf.leaf-map { margin-inline-start: -96u; }
  .map-rose { --rose-ink: #fff; --rose-paper: #0c0d0f; inset-inline-end: 130u; }
  .map-scale { inset-inline-start: 96u; }
  .pin-face::before { border-radius: 0; rotate: 45deg; scale: 0.82; background: #0c0d0f; }
  .pin-name { font-weight: 650; }
  .minimap::after { border-width: 5u; }

  /* --- in play --- */
  .vitals { gap: 18u; }
  .level-medal { width: auto; height: auto; padding-block: 0 9u; padding-inline: 0 16u; margin-inline-end: 8u; }
  .level-medal b { font: italic 900 calc(96 * var(--t))/0.76 var(--font-display); }
  .level-medal i { inset-block: auto -4u; inset-inline: 0 14u; height: 7u; border-radius: 0; mask: none; transform: var(--lean); background: linear-gradient(90deg, var(--experience) calc(var(--p, 0) * 100%), rgb(5 6 7 / 0.7) 0); }
  .bars { gap: 7u; }
  .bar { height: 10u; transform: skewX(-24deg); background: rgb(5 6 7 / 0.72); box-shadow: 0 0 0 2u rgb(5 6 7 / 0.72); }
  .vitals .bar-health { width: 520u; height: 26u; }
  .bar-num { transform: skewX(24deg); font-size: calc(33 * var(--t)); font-weight: 750; inset-inline-start: calc(100% + 22u); }
  .status::before { border-radius: 0; transform: var(--lean); mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); padding: 5u; }
  .status::after { border-radius: 0; transform: var(--lean); }
  .status[data-kind="debuff"]::before, .status[data-kind="debuff"]::after { border-radius: 0; transform: rotate(45deg) scale(0.8); }
  .status b { border-radius: 0; background: #fff; color: #0c0d0f; }
  .abilities { gap: 14u; }
  .ability-face::before { border-radius: 0; opacity: 1; background: linear-gradient(0deg, var(--glow, #fff) 6u, transparent 6u), rgb(12 13 15 / 0.86); transform: var(--lean); }
  .ability-wait { border-radius: 0; transform: var(--lean); background: linear-gradient(0deg, rgb(5 6 7 / 0.82) calc(var(--cd, 0) * 100%), transparent 0); }
  .ability-time { font: italic 900 calc(48 * var(--t))/1 var(--font-display); }
  .ability[data-poor] .ability-face::after { border-radius: 0; inset: 0; border: 0; background: var(--art-hatch-faint) center / 30u; opacity: 0.3; transform: var(--lean); }
  .ability[data-major] .ability-face { width: 132u; height: 100u; }
  .ability[data-major][data-active] .ability-face::before { background: var(--accent); }
  .ability[data-major][data-active] .ability-face .icon { color: #120402; }
  .ability[data-active] .ability-face, .ability[data-selected] .ability-face { filter: none; }
  .ability[data-selected] .ability-face::before { box-shadow: 0 0 0 4u #fff; }
  .ability-charges i { border-radius: 0; width: 18u; height: 8u; transform: skewX(-24deg); }
  .touch .ability-face::before, .touch .ability-wait { border-radius: 50%; transform: none; }
  .touch .ability-face::before { background: rgb(12 13 15 / 0.7); border: 3.5u solid var(--glow, #fff); }
  .touch .touch-main .ability-face::before { background: rgb(255 74 43 / 0.92); border-color: #fff; }

  .combo-rank { font-size: calc(230 * var(--t)); filter: drop-shadow(7u 7u 0 var(--accent)); }
  .combo-hits b { font: italic 900 calc(84 * var(--t))/0.9 var(--font-display); }
  .combo-line { height: 9u; transform: skewX(-24deg); }
  .toast::before { background: rgb(12 13 15 / 0.9); transform: var(--lean); border-inline-start: 9u solid var(--tone, #fff); box-shadow: none; }
  .toast { padding-inline-start: 30u; }
  .toast[data-tone="quest"], .toast[data-tone="level"] { color: #120402; text-shadow: none; }
  .toast[data-tone="quest"]::before, .toast[data-tone="level"]::before { background: var(--accent); border-color: #fff; }
  .toast[data-tone="quest"] .icon, .toast[data-tone="level"] .icon { color: #120402; filter: none; }
  .prompt { background: none; padding-block: 12u; isolation: isolate; }
  .prompt::before { content: ''; position: absolute; inset: 0 22u; z-index: -1; background: rgb(12 13 15 / 0.86); transform: var(--lean); }
  .hint::before { background: rgb(12 13 15 / 0.94); border-block-start: 7u solid var(--accent); box-shadow: none; }
  .hint { color: #fff; }
  .objective::before { rotate: none; transform: var(--lean); width: 9u; height: 24u; inset-block-start: 0.18em; }
  .objective h3 { font-size: calc(36 * var(--t)); line-height: 1; }
  .boss-name { font-size: calc(76 * var(--t)); line-height: 0.95; }
  .boss .bar-health { --tone: var(--accent) !important; height: 22u; }
  .boss .bar-lag { background: #fff; }
  .boss-pips i { rotate: none; transform: skewX(-24deg); width: 44u; height: 9u; }
  &:not([data-size="compact"]) .area { inset-block: auto 63%; inset-inline: 0 26%; justify-items: start; text-align: start; padding-inline-start: 7%; background: linear-gradient(90deg, rgb(5 6 7 / 0.72), transparent 82%); }
  &:not([data-size="compact"]) .area .display { font-size: calc(var(--n-title) * 0.6 * var(--u)); }
  .area-line { width: 210u; height: 13u; background: var(--accent); transform: skewX(-24deg); }

  .talk-shade { inset: 56% 0 0; background: rgb(12 13 15 / 0.9); clip-path: polygon(0 26%, 100% 0, 100% 100%, 0 100%); }
  .talk-name b { position: relative; isolation: isolate; padding: 5u 26u 3u; color: #120402; font-size: calc(50 * var(--t)); line-height: 1; }
  .talk-name b::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--accent); transform: var(--lean); }
  .talk-choice::before { transform: var(--lean); background: rgb(12 13 15 / 0.9); }
  .talk-choice { font-weight: 550; padding-inline: 34u; }
  .talk-choice:focus::before { background: var(--accent); }
  .talk-choice:focus { translate: -22u 0; }

  /* --- title and big moments --- */
  .title-shade { background: linear-gradient(102deg, rgb(12 13 15 / 0.95) 41%, var(--accent) 41% 41.7%, transparent 41.7%); }
  .title-name { isolation: isolate; line-height: 0.76; filter: drop-shadow(0 6u 26u rgb(5 6 7 / 0.5)); }
  .title-name::before { content: attr(data-text); content: attr(data-text) / ''; position: absolute; inset: 0; z-index: -1; translate: -0.05em 0.06em; color: var(--accent); }
  .title-seal, .loading-seal, .victory-seal { display: none; }
  .title-tagline { font-weight: 550; font-size: calc(33 * var(--t)); margin-block-start: 34u; }
  /* Text stops shrinking before the layout does, so in a low window the menu would crowd out the name above it. */
  @media (max-height: 640px) { &:not([data-size="compact"]) .title .side-item { font-size: calc(52 * var(--t)); } }
  .loading { background: linear-gradient(102deg, var(--backdrop) 66%, var(--accent) 66% 66.8%, #16181c 66.8%); }
  .loading-bar { height: 16u; transform: skewX(-24deg); }
  .loading-bar i { background: var(--accent); }
  .pause-shade { background: linear-gradient(97deg, rgb(12 13 15 / 0.95) 38%, var(--accent) 38% 38.5%, rgb(5 6 7 / 0.4) 38.5%); }
  &[data-orient="portrait"] .pause-shade { background: rgb(12 13 15 / 0.88); }
  .fall-shade { background: linear-gradient(102deg, rgb(5 6 7 / 0.96) 52%, var(--accent) 52% 53.2%, rgb(5 6 7 / 0.72) 53.2%); }
  .card-shade { background: linear-gradient(102deg, rgb(5 6 7 / 0.93) 46%, var(--accent) 46% 46.7%, transparent 46.7%); }
  .card .display { line-height: 0.82; }
  .card-boss .card-shade { background: linear-gradient(0deg, rgb(5 6 7 / 0.93), transparent 60%); }
  .card-line { height: 14u; width: 260u; background: var(--accent); transform: skewX(-24deg); animation: none; }
  .victory-shade { background: linear-gradient(102deg, rgb(5 6 7 / 0.3) 52%, var(--accent) 52% 52.7%, rgb(12 13 15 / 0.95) 52.7%); }
  .victory .display { text-shadow: 0 6u 40u rgb(5 6 7 / 0.6); }

  &[data-size="compact"] .page { grid-template-rows: auto minmax(0, 1fr) auto; padding-inline: max(26u, env(safe-area-inset-left)); }
  &[data-size="compact"] .page-title { font-size: calc(68 * var(--t)); }
  &[data-size="compact"] .page-head { min-height: 88u; gap: 6u 26u; }
  .page-tabs[data-short] .tab { height: 58u; padding-inline: 16u; }
  .page-tabs[data-short] .tab .icon { display: block; width: 30u; height: 30u; }
  .page-tabs[data-short] .tab:not([aria-selected="true"]) span:not(.tab-badge) { display: none; }
  &[data-size="compact"] .leaf { padding-block: 16u 10u; padding-inline: 0 26u; }
  &[data-size="compact"] .leaf-b { margin-inline-end: -26u; padding-block: 20u 14u; padding-inline: 74u 26u; }
  &[data-size="compact"] .leaf-b::before { clip-path: polygon(58u 0, 100% 0, 100% 100%, 0 100%); }
  &[data-size="compact"] .leaf-b::after { clip-path: polygon(58u 0, 64u 0, 6u 100%, 0 100%); }
  &[data-size="compact"][data-orient="portrait"] .page-ground { background: var(--backdrop); }
  &[data-size="compact"][data-orient="portrait"] .leaf { padding: 14u 0 10u; }
  &[data-size="compact"][data-orient="portrait"] .leaf-b { margin-inline: -26u; padding: 26u 26u 12u; }
  &[data-size="compact"][data-orient="portrait"] .leaf-b::before { clip-path: polygon(0 22u, 100% 0, 100% 100%, 0 100%); }
  &[data-size="compact"][data-orient="portrait"] .leaf-b::after { clip-path: polygon(0 22u, 100% 0, 100% 5u, 0 27u); }
  &[data-size="compact"] .leaf.leaf-map { margin-inline-start: -26u; }
  &[data-size="compact"][data-orient="portrait"] .leaf.leaf-map { margin-inline: -26u; }
  &[data-size="compact"] .map-rose { inset-inline-end: 60u; }
  &[data-size="compact"] .map-scale { inset-inline-start: 34u; }
  &[data-size="compact"] .side-item { font-size: calc(46 * var(--t)); }
  &[data-size="compact"] .settings-nav .tab { font-size: calc(30 * var(--t)); min-height: 50u; }
  &[data-size="compact"] .medallion { width: 100u; height: 84u; }
  &[data-size="compact"] .medallion .icon { width: 56u; height: 56u; }
  &[data-size="compact"] .level-badge { width: 100u; height: 82u; font-size: calc(68 * var(--t)); }
  &[data-size="compact"] .vitals .bar-health { width: 340u; height: 20u; }
  &[data-size="compact"] .level-medal b { font-size: calc(68 * var(--t)); }
  &[data-tight]:not([data-size="compact"]) .hud:has(.minimap) .combo-rank { font-size: calc(165 * var(--t)); }
  &[data-size="compact"] .combo-rank { font-size: calc(130 * var(--t)); }
  &[data-size="compact"] .dialog { padding: 50u 60u; }
  &[data-orient="portrait"] .title-shade, &[data-orient="portrait"] .card-shade { background: linear-gradient(8deg, rgb(12 13 15 / 0.95) 48%, var(--accent) 48% 48.6%, transparent 48.6%); }
`,
  loadFonts: () =>
    Promise.all([
      import('@fontsource-variable/sofia-sans-extra-condensed/wght-italic.css'),
      import('@fontsource-variable/sofia-sans-condensed'),
      import('@fontsource-variable/sofia-sans-condensed/wght-italic.css'),
    ]),
})
