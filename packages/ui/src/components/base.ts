import { sheet } from '../sheet.ts'

/** Resets, type roles, and the skeleton every theme builds on. Themes change the look, not the structure. */
sheet(
  'base',
  `
  position: absolute; inset: 0; overflow: hidden; pointer-events: none;
  font-family: var(--font-text); font-weight: var(--weight-text); font-size: var(--size-body); line-height: var(--leading);
  letter-spacing: var(--track-text); font-feature-settings: var(--features-text);
  color: var(--ink); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility;
  user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation;

  *, *::before, *::after { box-sizing: border-box; }
  h1, h2, h3, h4, p, ul, ol, li, dl, dt, dd, figure, kbd { margin: 0; padding: 0; font: inherit; letter-spacing: inherit; }
  ul, ol { list-style: none; }
  button { all: unset; box-sizing: border-box; cursor: pointer; }
  button:disabled, [aria-disabled="true"] { cursor: default; }
  :focus, :focus-visible { outline: none; }
  input, textarea { font: inherit; color: inherit; user-select: text; -webkit-user-select: text; }
  canvas { position: static; width: auto; height: auto; }

  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

  .display, .h1, .h2, .h3 { text-wrap: balance; }
  .display { font: var(--slant-display) var(--weight-display) var(--size-title)/0.95 var(--font-display); letter-spacing: var(--track-display); text-transform: var(--case-display); font-feature-settings: var(--features-display); }
  .h1 { font: var(--slant-heading) var(--weight-heading) var(--size-h1)/1.04 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); font-feature-settings: var(--features-heading); }
  .h2 { font: var(--slant-heading) var(--weight-heading) var(--size-h2)/1.1 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); font-feature-settings: var(--features-heading); }
  .h3 { font: var(--slant-heading) var(--weight-heading) var(--size-h3)/1.18 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); font-feature-settings: var(--features-heading); }
  .label { font: var(--slant-label) var(--weight-label) var(--size-label)/1.2 var(--font-label); letter-spacing: var(--track-label); text-transform: var(--case-label); font-feature-settings: var(--features-label); }
  .small { font-size: var(--size-small); line-height: 1.4; }
  .num { font-family: var(--font-number); font-weight: var(--weight-number); letter-spacing: var(--track-number); font-feature-settings: var(--features-number); font-variant-numeric: lining-nums tabular-nums; }
  .soft { color: var(--ink-soft); }
  .good { color: var(--good); }
  .bad { color: var(--bad); }
  .prose { text-wrap: pretty; }
  .prose p + p { margin-top: 0.7em; }
  .clip { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .grow { flex: 1; min-width: 0; }
  .stack { display: flex; flex-direction: column; }
  .line { display: flex; align-items: center; }

  .icon { display: block; flex: none; width: 1.35em; height: 1.35em; fill: none; stroke: currentColor; stroke-width: var(--icon-weight); stroke-linecap: var(--icon-cap); stroke-linejoin: var(--icon-join); overflow: visible; }
  .icon-f { fill: currentColor; fill-opacity: var(--icon-fill); stroke: none; }
  .icon-k { fill: currentColor; stroke: none; }

  /* Text over the world needs its own ground. A soft shade stays readable on snow and sky alike. */
  .over-world { color: var(--world); text-shadow: 0 0 3u var(--world-shade), 0 1u 3u var(--world-shade), 0 0 14u color-mix(in srgb, var(--world-shade) 70%, transparent); }
  .over-world .icon { filter: drop-shadow(0 0 2u var(--world-shade)) drop-shadow(0 1u 3u var(--world-shade)); }

  .rule { height: 14u; background: var(--art-rule) center / auto 100% no-repeat; color: var(--line); flex: none; }

  .scroll { overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; scrollbar-color: var(--line) transparent; overscroll-behavior: contain; min-height: 0; padding-block-end: 26u; mask-image: linear-gradient(#000 calc(100% - var(--more, 0px)), transparent); }
  /* While there is more below, the last line fades out instead of being cut. The timeline only runs when the content overflows. */
  @supports (animation-timeline: scroll()) { .scroll { animation: gf-more linear both; animation-timeline: scroll(self); } }
  @keyframes gf-more { 0%, 97% { --more: 34u; } 100% { --more: 0px; } }
  .scroll::-webkit-scrollbar { width: 8u; }
  .scroll::-webkit-scrollbar-thumb { background: var(--line); }

  &[data-motion="reduced"] *, &[data-motion="reduced"] *::before, &[data-motion="reduced"] *::after { animation-duration: 0.001s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition-duration: 0.001s !important; transition-delay: 0s !important; }
  &[data-motion="instant"] *, &[data-motion="instant"] *::before, &[data-motion="instant"] *::after { animation-duration: 0.001s !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; transition: none !important; }
`,
)

sheet(
  'layers',
  `
  .layer { position: absolute; inset: 0; pointer-events: none; }
  .screen { position: absolute; inset: 0; pointer-events: auto; animation: gf-enter var(--enter) var(--ease) both; }
  .screen[data-leaving] { pointer-events: none; animation: gf-leave var(--exit) var(--ease) both; }
  .screen[data-card] { pointer-events: none; }
  @keyframes gf-enter { from { opacity: 0; } }
  @keyframes gf-leave { to { opacity: 0; } }
  @keyframes gf-rise { from { opacity: 0; transform: translateY(18u); } }
  @keyframes gf-drop { from { opacity: 0; transform: translateY(-18u); } }
  @keyframes gf-grow { from { transform: scaleX(0); } }
  @keyframes gf-pulse { 50% { opacity: 0.45; } }
  @keyframes gf-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
  @keyframes gf-turn { to { rotate: 360deg; } }
  .backdrop { position: absolute; inset: 0; background: var(--backdrop); opacity: 0.86; }
`,
)
