import { alpha, mixColor, svgUrl } from './ornament.ts'
import { defineTheme, type ThemeColors } from './theme.ts'

const stroke = (color: string, d: string, width = 1.5) => `<path fill="none" stroke="${color}" stroke-width="${width}" d="${d}"/>`

/** Registration marks: a small cross at each corner of a sheet, and nothing between them. */
const crosses = (color: string) =>
  svgUrl(stroke(color, 'M12 0V24M0 12H24M96 0V24M84 12H108M12 84V108M0 96H24M96 84V108M84 96H108', 1.6), 108, 108)

/** Corner brackets, for frames drawn over the world. */
const brackets = (color: string, width = 2.4) => svgUrl(stroke(color, 'M2 16V2H16M44 2H58V16M58 44V58H44M16 58H2V44', width), 60, 60)

/** A ruler: a long line with ticks that get taller every fifth step. */
function ruler(color: string, mark: string) {
  let d = 'M0 17.2H400'
  for (let i = 0; i <= 40; i++) d += `M${i * 10 + (i === 0 ? 0.7 : i === 40 ? -0.7 : 0)} 18V${i % 10 === 0 ? 4 : i % 5 === 0 ? 9 : 13}`
  return svgUrl(`${stroke(color, d, 1.3)}<path fill="${mark}" stroke="${color}" stroke-width="1.2" d="M96 0H104V5L100 10L96 5Z"/>`, 400, 20)
}

/** A dial, for round things: one hairline ring and a scale around it. */
function dial(color: string, faint: string) {
  const at = (a: number, r: number) => `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`
  let small = ''
  let large = ''
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2
    const d = `M${at(a, 97)}L${at(a, i % 6 === 0 ? 86 : 91)}`
    if (i % 6 === 0) large += d
    else small += d
  }
  return svgUrl(
    `${stroke(faint, small, 1.2)}${stroke(color, large, 1.8)}<circle cx="100" cy="100" r="80" fill="none" stroke="${color}" stroke-width="1.6"/>`,
    200,
    200,
  )
}

const blank = (c: ThemeColors) => svgUrl(stroke(mixColor(c.line, c.surface, 0.1), 'M50 40V60M40 50H60', 1.6), 100, 100)

/**
 * For far futures and quiet machines. Drawn like a survey sheet: hairlines,
 * thin numerals, wide capitals, and one loud color that only marks where you are.
 */
export const meridian = defineTheme({
  id: 'meridian',
  name: 'Meridian',
  color: {
    backdrop: '#e6eaec',
    surface: '#f8fafb',
    inset: '#dfe5e8',
    ink: '#12171c',
    inkSoft: '#4d5963',
    line: '#a9b5bd',
    accent: '#c8f31d',
    onAccent: '#12171c',
    accentInk: '#12171c',
    ornament: '#12171c',
    world: '#ffffff',
    worldSoft: '#dbe3e8',
    worldShade: '#0b1014',
    good: '#0a7350',
    bad: '#bd2626',
    warn: '#8a5700',
    health: '#ffffff',
    healthLost: '#ff5a36',
    mana: '#5aa2ff',
    stamina: '#c8f31d',
    shield: '#38d3e6',
    experience: '#c8f31d',
    stagger: '#ffb224',
    rarity: ['#56636e', '#0a7350', '#1560c4', '#7b3fd1', '#a85200'],
    elements: {
      physical: '#56636e',
      fire: '#c4390f',
      frost: '#0f7690',
      lightning: '#7f6300',
      wind: '#23765a',
      water: '#1560c4',
      earth: '#86552a',
      nature: '#3b7420',
      light: '#806600',
      void: '#6a3bc0',
    },
  },
  highContrast: {
    surface: '#ffffff',
    backdrop: '#ffffff',
    inset: '#e4e4e4',
    ink: '#000000',
    inkSoft: '#000000',
    line: '#000000',
    worldShade: '#000000',
    worldSoft: '#ffffff',
    accent: '#d6ff1f',
    onAccent: '#000000',
  },
  font: {
    display: { family: "'Michroma', 'Eurostile', sans-serif", weight: 400, tracking: -0.012, case: 'uppercase' },
    heading: { family: "'Michroma', 'Eurostile', sans-serif", weight: 400, tracking: 0.012, case: 'uppercase' },
    text: { family: "'Saira Variable', system-ui, sans-serif", weight: 400 },
    label: { family: "'Saira Variable', system-ui, sans-serif", weight: 560, tracking: 0.05, case: 'uppercase' },
    number: { family: "'Saira Variable', system-ui, sans-serif", weight: 480 },
  },
  type: { title: 108, h1: 40, h2: 29, h3: 21.5, body: 21.5, label: 18, small: 18.5, leading: 1.46 },
  icon: { weight: 1.25, join: 'miter', fill: 0 },
  motion: { enter: 0.36, exit: 0.16, quick: 0.12, ease: 'cubic-bezier(0.65, 0, 0.15, 1)' },
  sounds: {},
  map: {
    hand: 'survey',
    land: '#f8fafb',
    high: '#dce3e7',
    water: '#ccd7dd',
    deep: '#b7c6ce',
    ink: '#12171c',
    forest: '#8fa39a',
    road: '#12171c',
    fog: '#e6eaec',
    route: '#ff5a36',
    label: '#12171c',
  },
  art: (c) => ({
    crosses: crosses(c.ink),
    brackets: brackets('#ffffff'),
    bracketsOn: brackets(c.accent, 4),
    bracketsInk: brackets(c.ink),
    rule: ruler(mixColor(c.ink, c.surface, 0.25), c.accent),
    ruleLight: ruler(alpha('#ffffff', 0.9), c.accent),
    dial: dial(c.ink, mixColor(c.ink, c.surface, 0.5)),
    dialLight: dial('#ffffff', alpha('#ffffff', 0.55)),
    blank: blank(c),
  }),
  css: `
  --hair: max(1px, 1.2u);
  --map-label: #12171c;
  --map-halo: #f8fafb;
  --map-you: #12171c;


  /* These sit over the world, but on a light sheet rather than a dark one. */
  .title, .pause, .loading, .talk, .capture { --world: var(--ink); --world-soft: var(--ink-soft); --world-shade: #eef2f4; }

  /* --- a drawing sheet --- */
  .page { grid-template-rows: 122u minmax(0, 1fr) 66u; gap: 0; padding: 0 84u max(16u, env(safe-area-inset-bottom)); }
  .page-ground { background: repeating-linear-gradient(90deg, rgb(18 23 28 / 0.055) 0 1px, transparent 1px calc((100% - 168u) / 12)) 84u 0 / 100% 100% no-repeat, var(--backdrop); }
  .page-head { position: relative; align-items: center; }
  .page-head::after, .page-foot::before { content: ''; position: absolute; inset-inline: -84u; height: var(--hair); background: var(--ink); opacity: 0.32; }
  .page-head::after { inset-block-end: 0; }
  .page-foot { position: relative; color: var(--ink-soft); }
  .page-foot::before { inset-block-start: 0; }
  .page-title { display: flex; align-items: center; gap: 20u; }
  .page-title::before { content: ''; width: 15u; height: 15u; background: var(--accent); box-shadow: 0 0 0 var(--hair) var(--ink); }
  .leaf { padding-block: 34u 26u; padding-inline: 0 40u; }
  .leaf-b { padding: 38u 52u 30u; margin-inline-start: 10u; background: var(--surface); box-shadow: -1px 0 0 0 rgb(18 23 28 / 0.32); }
  .leaf-b::before { content: ''; position: absolute; inset: 7u; border: 42u solid transparent; border-image: var(--art-crosses) 44 / 42u stretch; pointer-events: none; opacity: 0.5; }
  .screen:not([data-switched]) .leaf-b { animation: gf-scan var(--enter) var(--ease) both; }
  .screen:not([data-switched]) .leaf-a { animation: gf-enter var(--enter) 0.06s both; }
  .screen[data-switched] .leaf > * { animation: gf-enter 0.24s both; }
  @keyframes gf-scan { from { clip-path: inset(0 0 100% 0); } to { clip-path: inset(0 0 0 0); } }
  @keyframes gf-wipe { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }

  .section-head { color: var(--ink); }
  .section-head::after { height: var(--hair); background: var(--ink); opacity: 0.32; }
  .section-end { color: var(--ink-soft); letter-spacing: 0.02em; }

  /* --- numbered tabs --- */
  .page-tabs { align-self: stretch; display: flex; margin-inline-start: auto; }
  .page-tabs .tabs-wrap { align-items: stretch; }
  .page-tabs .glyph { align-self: center; }
  .page-tabs .tabs { gap: 0; counter-reset: sheet; }
  .page-tabs .tab { counter-increment: sheet; flex-direction: column; justify-content: center; align-items: flex-start; gap: 3u; min-width: 132u; padding: 6u 18u; }
  .page-tabs .tab .icon { display: none; }
  .page-tabs .tab > span:first-of-type::before { content: counter(sheet, decimal-leading-zero); display: block; font-weight: 400; font-size: 0.84em; letter-spacing: 0; opacity: 0.75; }
  .page-tabs .tab::before { box-shadow: -1px 0 0 0 rgb(18 23 28 / 0.2); }
  .page-tabs .tab[aria-selected="true"]::before { background: linear-gradient(var(--ink), var(--ink)) 0 100% / 100% 6u no-repeat, var(--surface); }
  .page-tabs .tab:focus::before { background: linear-gradient(var(--ink), var(--ink)) 0 100% / 100% 6u no-repeat, var(--accent); }
  .page-tabs .tab-badge { inset-block-start: 22u; inset-inline-end: 16u; }
  .tab-badge { width: 11u; min-width: 0; height: 11u; border-radius: 0; background: var(--accent); box-shadow: 0 0 0 var(--hair) var(--ink); }
  .leaf .tab { padding: 9u 18u; }
  .leaf .tab[aria-selected="true"]::before { background: linear-gradient(var(--ink), var(--ink)) 0 100% / 100% 4u no-repeat; }
  .leaf .tab:focus::before { background: var(--accent); }
  &[data-tight] .leaf .tab { padding-inline: 12u; }
  &[data-tight] .leaf .tabs-wrap > .glyph { display: none; }
  .settings-nav .tab { min-height: 58u; }
  .leaf .settings-nav .tab[aria-selected="true"]::before { background: linear-gradient(var(--ink), var(--ink)) 0 0 / 5u 100% no-repeat, var(--surface); }
  &[dir="rtl"] .leaf .settings-nav .tab[aria-selected="true"]::before { background-position: 100% 0; }
  .leaf .settings-nav .tab:focus::before { background: var(--accent); }

  /* --- what's chosen: lime, wiped in along the line --- */
  .row::before, .field::before, .attribute::before, .side-item::before, .save::before, .difficulty-row::before { opacity: 1; transform: scaleX(0); transform-origin: left; transition: transform var(--quick) var(--ease); }
  &[dir="rtl"] :is(.row, .field, .attribute, .side-item, .save, .difficulty-row)::before { transform-origin: right; }
  .row[aria-current="true"]::before, .save[aria-current="true"]::before, .difficulty-row[aria-checked="true"]::before { opacity: 1; background: linear-gradient(var(--ink), var(--ink)) 0 0 / 5u 100% no-repeat, #d3dbdf; transform: none; }
  &[dir="rtl"] :is(.row[aria-current="true"], .save[aria-current="true"], .difficulty-row[aria-checked="true"])::before { background-position: 100% 0; }
  .row:focus::before, .field:focus::before, .attribute:focus::before, .side-item:focus::before, .save:focus::before, .difficulty-row:focus::before { background: linear-gradient(var(--ink), var(--ink)) 0 0 / 5u 100% no-repeat, var(--accent); transform: none; }
  .row, .field, .bind, .attribute { border-block-end: var(--hair) solid rgb(18 23 28 / 0.2); }
  .side-item { padding: 13u 30u; font-size: calc(27 * var(--t)); line-height: 1.2; min-width: 520u; }
  .side-menu { gap: 0; align-items: stretch; width: max-content; }
  .side-item + .side-item { border-block-start: var(--hair) solid color-mix(in srgb, currentColor 26%, transparent); }
  .side-item small { font-size: var(--size-small); }
  .difficulty { gap: 0; }
  .difficulty-row { border-block-end: var(--hair) solid rgb(18 23 28 / 0.2); }
  .fresh { width: 10u; height: 10u; border-radius: 0; background: var(--accent); box-shadow: 0 0 0 var(--hair) var(--ink); }
  .row:focus .fresh { background: var(--ink); }

  .btn { min-height: 56u; padding-inline: 30u; }
  .btn::before { background: transparent; box-shadow: inset 0 0 0 var(--hair) currentColor; }
  .btn[data-primary] { color: #fff; }
  .btn[data-primary]::before { background: var(--ink); }
  .btn:focus, .btn[data-primary]:focus { color: var(--on-accent); }
  .btn:focus::before, .btn[data-primary]:focus::before { background: linear-gradient(var(--ink), var(--ink)) 0 100% / 100% 5u no-repeat, var(--accent); }
  .stepper::before { background: transparent; box-shadow: inset 0 0 0 var(--hair) currentColor; }

  .slot { color: var(--ink); }
  .slot::before { background: linear-gradient(45deg, var(--rarity, transparent) 15u, transparent 15.5u), var(--surface); box-shadow: inset 0 0 0 var(--hair) rgb(18 23 28 / 0.34); }
  .slot[data-empty] { opacity: 1; }
  .slot[data-empty]::before { background: var(--art-blank) center / contain no-repeat; box-shadow: inset 0 0 0 var(--hair) rgb(18 23 28 / 0.12); }
  .slot[aria-current="true"]::before { background: linear-gradient(45deg, var(--rarity, transparent) 15u, transparent 15.5u), #d3dbdf; }
  .slot:focus { z-index: 2; }
  .slot:focus::before { background: var(--accent); box-shadow: 0 0 0 2u var(--ink); }
  .slot:focus::after { content: ''; position: absolute; inset: -11u; background: var(--art-brackets-ink) center / 100% 100% no-repeat; pointer-events: none; }
  .slot-fresh { width: 10u; height: 10u; border-radius: 0; background: var(--accent); box-shadow: 0 0 0 var(--hair) var(--ink); }
  .slots { gap: 8u; padding-block: 13u; }

  .medallion { width: 142u; height: 142u; color: var(--ink); }
  .medallion::before { background: linear-gradient(var(--rarity, var(--ink)), var(--rarity, var(--ink))) 0 100% / 100% 8u no-repeat, linear-gradient(90deg, transparent calc(50% - 0.5px), rgb(18 23 28 / 0.16) 0 calc(50% + 0.5px), transparent 0), linear-gradient(transparent calc(50% - 0.5px), rgb(18 23 28 / 0.16) 0 calc(50% + 0.5px), transparent 0), var(--inset); }
  .level-badge { width: 170u; height: 170u; font: 250 calc(92 * var(--t))/1 'Saira Variable', sans-serif; letter-spacing: -0.03em; }
  .level-badge::before { background: var(--art-dial) center / contain no-repeat; }
  .h3 { line-height: 1.3; }

  .slider-track { height: 3u; }
  .slider-knob { width: 8u; height: 26u; margin: -13u -4u; }
  .toggle { border-width: 2u; height: 28u; }
  .choice-pips i { height: 4u; }
  .text-field input { background: var(--surface); border: 0; box-shadow: inset 0 0 0 var(--hair) var(--ink-soft); }
  .text-field input:focus { box-shadow: inset 0 0 0 3u var(--ink), 0 0 0 4u var(--accent); }
  .meter { height: 8u; --tone: var(--ink); }
  .rule { background-position: left center; }
  &[dir="rtl"] .rule { background-position: right center; }
  .effects li::before { rotate: none; background: var(--rarity, var(--ink)); height: 3u; width: 16u; margin-block-start: 0.7em; }
  .lore { font-style: normal; }

  /* --- skills --- */
  .node::before { border-radius: 0; background: var(--surface); border: var(--hair) solid var(--line); }
  .node[data-state="available"]::before { border: 2.4u solid var(--ink); }
  .node[data-state="owned"] { color: #fff; }
  .node[data-state="owned"]::before { background: var(--ink); border-color: var(--ink); }
  .node:focus { color: var(--ink); }
  .node:focus::before { background: var(--accent); box-shadow: 0 0 0 3u var(--ink); }
  .node:focus::after { content: ''; position: absolute; inset: -13u; background: var(--art-brackets-ink) center / 100% 100% no-repeat; pointer-events: none; }
  .node-rank { border: 0; background: var(--ink); color: #fff; }
  .node-burst { border-radius: 0; border-color: var(--ink); }
  .tree-lines { stroke-width: 1.8; }
  .tree-lines path[data-on] { stroke-width: 4; stroke: var(--ink); }
  .leaf-tree { --tree-ground: var(--backdrop); }
  .tree-tabs { inset-inline-start: 0; inset-block-start: 26u; }
  .tree-points { inset-inline-start: 0; }
  .tree-points b { font: 220 calc(118 * var(--t))/0.8 'Saira Variable', sans-serif; letter-spacing: -0.04em; }
  .loadout-slot > button::before { border-radius: 0; background: linear-gradient(var(--el, transparent), var(--el, transparent)) 0 100% / 100% 7u no-repeat, var(--inset); }
  .loadout-slot > button:focus { color: var(--ink); scale: 1; }
  .loadout-slot > button:focus::before { background: var(--accent); box-shadow: 0 0 0 2.4u var(--ink); }
  .spell-seal { stroke-width: 0.6; opacity: 0.4; }
  .spell-cost b, .victory-lines dd { font-weight: 280; font-size: calc(48 * var(--t)); line-height: 1.1; }
  .codex-plate { height: 280u; }
  .codex-plate::before { width: 236u; height: 236u; background: var(--art-dial) center / contain no-repeat; }
  .codex-plate .sigil { display: none; }
  .codex-plate .icon { width: 128u; height: 128u; }
  .keeper blockquote { font-style: normal; font-size: calc(26 * var(--t)); font-weight: 300; }

  .dialog-shade { background: #e6eaec; opacity: 0.86; }
  .dialog { padding: 62u 64u 54u; }
  .dialog::before { box-shadow: 0 0 0 var(--hair) var(--ink), 0 30u 80u rgb(11 16 20 / 0.2); }
  .dialog::after { content: ''; position: absolute; inset: 7u; z-index: -1; border: 42u solid transparent; border-image: var(--art-crosses) 44 / 42u stretch; pointer-events: none; opacity: 0.5; }
  .screen:not([data-leaving]) .dialog { animation: gf-scan 0.3s var(--ease) both; }
  .tip::before { background: var(--ink); box-shadow: none; }
  .tip { color: #fff; --ink-soft: #c3ccd2; --good: #62d6a7; --bad: #ff8d7d; }

  /* --- map --- */
  .leaf.leaf-map { margin-inline-start: -84u; }
  .map-rose { --rose-paper: #f8fafb; }
  .map-scale { inset-inline-start: 84u; }
  .pin-face::before { border-radius: 0; background: #f8fafb; border-width: var(--hair); }
  .pin-name { font-weight: 560; }
  .pin[data-rank="2"] .pin-name { font-size: calc(16 * var(--t)); letter-spacing: 0.06em; }

  /* --- in play --- */
  .hud { --glow-gold: #d9ff45; --icon-weight: 1.7; }
  .level-medal { width: auto; height: auto; padding-inline-end: 20u; align-self: end; }
  .level-medal b { font: 230 calc(86 * var(--t))/0.76 'Saira Variable', sans-serif; letter-spacing: -0.04em; }
  .level-medal i { inset-block: auto -10u; inset-inline: 0 20u; height: 4u; border-radius: 0; mask: none; background: linear-gradient(90deg, var(--experience) calc(var(--p, 0) * 100%), rgb(255 255 255 / 0.35) 0); }
  .bars { gap: 8u; padding-block-end: 2u; }
  .bar { height: 4u; background: rgb(11 16 20 / 0.55); box-shadow: 0 0 0 2u rgb(11 16 20 / 0.4); }
  .vitals .bar-health { height: 16u; width: 470u; box-shadow: none; }
  .vitals .bar-health::after { content: ''; position: absolute; inset: 0; background: repeating-linear-gradient(90deg, transparent 0 calc(10% - 3u), rgb(11 16 20 / 0.9) 0 10%); }
  .bar-num { font-weight: 300; font-size: calc(33 * var(--t)); }
  .bar[data-low] .bar-fill { background: #ff6a48; }
  .status::before { border-radius: 0; mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); padding: 3u; }
  .status::after { border-radius: 0; }
  .status[data-kind="debuff"]::before, .status[data-kind="debuff"]::after { border-radius: 0; rotate: 45deg; scale: 0.8; }
  .status b { border-radius: 0; background: #fff; color: var(--ink); }
  .abilities { gap: 18u; }
  .ability-face::before { border-radius: 0; opacity: 1; background: var(--art-brackets) center / 100% 100% no-repeat, linear-gradient(rgb(11 16 20 / 0.6), rgb(11 16 20 / 0.6)) center / calc(100% - 10u) calc(100% - 10u) no-repeat; }
  .ability-wait { border-radius: 0; inset: 5u; background: linear-gradient(rgb(11 16 20 / 0.78) calc(var(--cd, 0) * 100%), transparent 0); }
  .ability-time { font-weight: 280; font-size: calc(40 * var(--t)); }
  .ability[data-poor] .ability-face::after { border-radius: 0; inset: 5u; border: 0; background: repeating-linear-gradient(135deg, transparent 0 7u, rgb(255 255 255 / 0.3) 7u 8.4u); }
  .ability[data-active] .ability-face, .ability[data-selected] .ability-face { filter: none; }
  .ability[data-active] .ability-face::before, .ability[data-selected] .ability-face::before { background: var(--art-brackets-on) center / 100% 100% no-repeat, linear-gradient(rgb(11 16 20 / 0.74), rgb(11 16 20 / 0.74)) center / calc(100% - 10u) calc(100% - 10u) no-repeat; }
  .ability[data-major][data-active] .ability-face::before { background: var(--art-brackets) center / 100% 100% no-repeat, linear-gradient(var(--accent), var(--accent)) center / calc(100% - 12u) calc(100% - 12u) no-repeat; }
  .ability[data-major][data-active] .ability-face .icon { color: var(--ink); }
  .ability-charges i { border-radius: 0; width: 14u; height: 5u; }
  .wheel .radial-item::before { inset: -4u; border-radius: 0; background: var(--art-brackets) center / 100% 100% no-repeat, linear-gradient(rgb(11 16 20 / 0.8), rgb(11 16 20 / 0.8)) center / calc(100% - 10u) calc(100% - 10u) no-repeat; }
  .wheel .radial-item[data-on] { color: var(--ink); }
  .wheel .radial-item[data-on]::before { background: var(--art-brackets) center / 100% 100% no-repeat, linear-gradient(var(--accent), var(--accent)) center / calc(100% - 10u) calc(100% - 10u) no-repeat; }
  .combo-rank { font: 180 calc(224 * var(--t))/0.8 'Saira Variable', sans-serif; letter-spacing: -0.04em; }
  .combo-hits b { font-weight: 300; }
  .toast::before { background: linear-gradient(var(--accent), var(--accent)) 0 0 / 5u 100% no-repeat, rgb(11 16 20 / 0.82); box-shadow: none; }
  .toast:dir(rtl)::before { background-position: 100% 0; }
  &[data-motion="full"] .toast { animation: gf-wipe 0.34s var(--ease) both; }
  .prompt { background: none; isolation: isolate; }
  .prompt::before { content: ''; position: absolute; inset: 0; z-index: -1; background: rgb(11 16 20 / 0.76); }
  .hint::before { background: var(--surface); box-shadow: 0 0 0 var(--hair) var(--ink); }
  .hint { padding: 34u 38u 32u; }
  .objective h3 { font-size: calc(20 * var(--t)); }
  .objective::before { rotate: none; width: 11u; height: 11u; background: var(--accent); }
  .boss-name { font-size: calc(33 * var(--t)); letter-spacing: 0.2em; }
  .boss .bar-health { height: 9u; --tone: #ff6a48; }
  .boss .bar-lag { background: #fff; }
  .boss-pips i { rotate: none; width: 26u; height: 5u; }
  .area .display { font-size: calc(56 * var(--t)); letter-spacing: 0.3em; margin-inline-end: -0.3em; }
  .area-line { width: 460u; height: 23u; background: var(--art-rule-light) center / contain no-repeat; }
  /* The display face is wide, and this sits in a small disc. */
  .minimap-n { font-size: calc(13 * var(--t)); }
  .minimap::after { inset: -13u; border: 0; box-shadow: none; background: var(--art-dial-light) center / contain no-repeat; scale: 1.13; }
  .minimap { --map-paper: #e6eaec; }

  .talk-shade { display: none; }
  .talk-stack { inset-block-end: 0; max-height: calc(100% - 26u); }
  .talk-box { margin: 0 !important; padding-block: 44u max(96u, env(safe-area-inset-bottom)); padding-inline: 16% 25%; min-height: 360u; background: var(--surface); box-shadow: 0 calc(-1 * var(--hair)) 0 0 var(--ink); }
  .talk[data-portrait] .talk-box { padding-inline-start: 27%; }
  &[data-size="compact"] .talk-box { padding: 24u 34u 76u; min-height: 230u; }
  .talk-choice::before { background: rgb(248 250 251 / 0.95); box-shadow: inset 0 0 0 var(--hair) rgb(18 23 28 / 0.4); }
  .talk-choice:focus::before { background: linear-gradient(var(--ink), var(--ink)) 0 0 / 5u 100% no-repeat, var(--accent); }
  .talk-choices { gap: 5u; }
  .talk-log { background: rgb(248 250 251 / 0.97); }
  .talk-name b::before { content: ''; display: inline-block; width: 13u; height: 13u; margin-inline-end: 15u; background: var(--accent); box-shadow: 0 0 0 var(--hair) var(--ink); translate: 0 -2u; }

  /* --- title and big moments --- */
  .title-shade { background: linear-gradient(90deg, rgb(238 242 244 / 0.95) 0 calc(54% - 1px), rgb(18 23 28 / 0.5) 0 54%, transparent 0); }
  .title-name { line-height: 1.04; }
  /* The name stays on the panel. */
  &[data-orient="landscape"] .title-mark { max-width: calc(54% - 50u); }
  .title-seal { width: 210u; height: 210u; inset-block: auto calc(100% + 54u); inset-inline-start: 0; stroke-width: 0.9; }
  .title-tagline { font-size: calc(26 * var(--t)); font-weight: 340; margin-block-start: 26u; }
  .title .side-menu { margin-inline-start: -30u; }
  .title-mark[data-high] .title-seal { display: none; }
  .pause-shade { background: linear-gradient(90deg, rgb(238 242 244 / 0.95) 0 calc(38% - 1px), rgb(18 23 28 / 0.5) 0 38%, rgb(238 242 244 / 0.44) 0); }
  .pause-shade::after { display: none; }
  .pause-side .side-menu { margin-inline-start: -30u; }
  .pause-info { background: var(--surface); padding: 30u 38u; margin-block: 0 60u; margin-inline: 0 88u; box-shadow: 0 0 0 var(--hair) var(--ink); }
  .loading { background: repeating-linear-gradient(90deg, rgb(18 23 28 / 0.06) 0 1px, transparent 1px 8.333%), var(--backdrop); }
  .loading-seal { stroke-width: 0.32; opacity: 0.85; }
  .loading .display { font-size: calc(var(--n-title) * 0.86 * var(--u)); }
  .loading-bar { height: 8u; background: rgb(18 23 28 / 0.14); }
  .fall-shade { background: linear-gradient(90deg, rgb(11 16 20 / 0.94) 0 calc(54% - 1px), rgb(255 255 255 / 0.5) 0 54%, rgb(11 16 20 / 0.62) 0); }
  .fall .side-menu { margin-inline-start: -30u; }
  .card-line { width: 460u; height: 23u; background: var(--art-rule-light) left center / contain no-repeat; }
  &[data-motion="full"] .card-line { animation: gf-wipe 0.9s 0.3s var(--ease) both; }
  .card .display { line-height: 1.12; }
  .card h2 { animation-name: gf-wipe; }
  .credits { --world: var(--ink); }
  .victory { --ornament: var(--accent); }
  .victory .meter { --tone: var(--accent); }
  .victory-seal { stroke-width: 0.4; color: #fff; }

  &[data-size="compact"] .page { grid-template-rows: auto minmax(0, 1fr) auto; padding-inline: max(28u, env(safe-area-inset-left)); }
  &[data-size="compact"] .page-ground { background: var(--backdrop); }
  &[data-size="compact"] .page-head { min-height: 82u; gap: 0 22u; }
  &[data-size="compact"][data-orient="portrait"] .page-head { padding-block-start: max(14u, env(safe-area-inset-top)); }
  &[data-size="compact"][data-orient="portrait"] .page-tabs .tab { min-height: 60u; }
  &[data-size="compact"] .detail-head .h2 { margin-block-end: 6u; }
  &[data-size="compact"] .page-head::after, &[data-size="compact"] .page-foot::before { inset-inline: -28u; }
  &[data-size="compact"] .page-title { font-size: calc(30 * var(--t)); }
  .page-tabs[data-short] .tab { min-width: 62u; align-items: center; padding: 4u 12u; }
  .page-tabs[data-short] .tab .icon { display: block; width: 30u; height: 30u; }
  .page-tabs[data-short] .tab > span:not(.tab-badge) { display: none; }
  .page-tabs[data-short] .tab-badge { inset-block-start: 10u; inset-inline-end: 8u; }
  &[data-size="compact"] .leaf { padding-block: 16u 12u; padding-inline: 0 22u; }
  &[data-size="compact"] .leaf-b { padding: 20u 26u 16u; margin-inline: 0 -28u; }
  &[data-size="compact"] .leaf-b::before { border-width: 28u; border-image-width: 28u; inset: 3u; }
  &[data-size="compact"][data-orient="portrait"] .leaf { padding: 14u 0 10u; }
  &[data-size="compact"][data-orient="portrait"] .leaf-b { margin-inline: -28u; padding: 20u 28u 14u; box-shadow: 0 -1px 0 0 rgb(18 23 28 / 0.4); }
  &[data-size="compact"] .leaf.leaf-map { margin-inline-start: -28u; }
  &[data-size="compact"][data-orient="portrait"] .leaf.leaf-map { margin-inline: -28u; }
  &[data-size="compact"] .map-scale { inset-inline-start: 34u; }
  &[data-size="compact"] .side-item { min-width: 340u; font-size: calc(22 * var(--t)); padding-block: 11u; }
  &[data-size="compact"] .medallion { width: 88u; height: 88u; }
  &[data-size="compact"] .level-badge { width: 104u; height: 104u; font-size: calc(54 * var(--t)); }
  &[data-size="compact"] .level-medal b { font-size: calc(58 * var(--t)); }
  &[data-size="compact"] .vitals .bar-health { width: 320u; height: 13u; }
  &[data-tight]:not([data-size="compact"]) .hud:has(.minimap) .combo-rank { font-size: calc(165 * var(--t)); }
  &[data-size="compact"] .combo-rank { font-size: calc(120 * var(--t)); }
  &[data-size="compact"] .dialog { padding: 40u 42u 36u; }
  &[data-size="compact"] .title-seal { width: 110u; height: 110u; inset-block-end: calc(100% + 20u); }
  &[data-size="compact"] .title-shade, &[data-size="compact"] .pause-shade { background: linear-gradient(90deg, rgb(238 242 244 / 0.95) 0 calc(56% - 1px), rgb(18 23 28 / 0.5) 0 56%, rgb(238 242 244 / 0.2) 0); }
  &[data-orient="portrait"] .title-shade, &[data-orient="portrait"] .pause-shade { background: linear-gradient(0deg, rgb(238 242 244 / 0.95) 0 calc(66% - 1px), rgb(18 23 28 / 0.5) 0 66%, transparent 0); }
  &[data-orient="portrait"] .pause-shade { background: rgb(238 242 244 / 0.94); }
`,
  loadFonts: () => Promise.all([import('@fontsource/michroma'), import('@fontsource-variable/saira/wdth.css')]),
})
