import { useComputed, useSignalEffect } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { Glyph, Icon } from '../components/atoms.tsx'
import { useFrame, useUi } from '../context.tsx'
import { sheet } from '../sheet.ts'
import { flash } from './presence.ts'

sheet(
  'hud-center',
  `
  .center { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
  .reticle { position: absolute; width: 120u; height: 120u; margin: -60u; overflow: visible; fill: none; stroke: #fff; stroke-width: 2.4; filter: drop-shadow(0 0 1.5u #000) drop-shadow(0 0 2u rgb(0 0 0 / 0.8)); transition: stroke 0.1s; }
  .reticle[data-on="enemy"] { stroke: var(--glow-bad); }
  .reticle[data-on="friend"] { stroke: var(--glow-good); }
  .reticle[data-on="object"] { stroke: var(--glow-gold); }
  .reticle[data-on="blocked"] { stroke: rgb(255 255 255 / 0.55); }
  .reticle .move { transition: transform 0.07s linear; }
  .reticle .charge { stroke-width: 4; stroke-dasharray: 1; stroke-dashoffset: calc(1 - var(--c, 0)); }
  .reticle .only { opacity: 0; }
  .reticle[data-on="blocked"] .only-blocked, .reticle[data-on="enemy"] .only-enemy { opacity: 1; }
  .hit-mark { position: absolute; width: 64u; height: 64u; margin: -32u; overflow: visible; fill: none; stroke: #fff; stroke-width: 3; opacity: 0; filter: drop-shadow(0 0 2u #000); }

  .hurt { position: absolute; width: 620u; height: 620u; margin: -310u; opacity: 0; }
  .hurt path { fill: color-mix(in srgb, var(--bad) 80%, #f33); filter: drop-shadow(0 0 5u rgb(0 0 0 / 0.6)); }
  .danger { position: absolute; inset: 0; opacity: 0; background: radial-gradient(75% 75% at 50% 50%, transparent 52%, color-mix(in srgb, var(--health) 62%, var(--world-shade)) 125%); }
  .danger[data-on] { opacity: var(--d, 0); }
  .danger-beat { position: absolute; inset: 0; background: inherit; }
  .danger[data-on] .danger-beat { animation: gf-beat 1.25s ease-out infinite; }
  @keyframes gf-beat { 0% { opacity: 0; } 14% { opacity: 0.9; } 34% { opacity: 0.25; } 46% { opacity: 0.6; } 100% { opacity: 0; } }

  .combo { position: absolute; inset-block-start: 36%; inset-inline-end: var(--right); display: grid; justify-items: end; opacity: 0; transition: opacity 0.4s; }
  .combo[data-on] { opacity: 1; transition-duration: 0.05s; }
  .combo-rank { font: var(--slant-display) var(--weight-display) calc(120 * var(--t))/0.8 var(--font-display); letter-spacing: var(--track-display); }
  .combo-hits { display: flex; align-items: baseline; gap: 8u; }
  .combo-hits b { font-size: calc(58 * var(--t)); line-height: 1; }
  .combo-line { width: 190u; height: 5u; margin-block: 8u 6u; background: color-mix(in srgb, var(--world-shade) 60%, transparent); }
  .combo-line i { display: block; height: 100%; background: var(--world); transform-origin: right; transform: scaleX(var(--p, 0)); transition: transform 0.12s; }
  .combo-total { font-size: calc(26 * var(--t)); }
  &[data-tight] .combo { inset-block-start: 24%; }
  &[data-size="compact"] .combo { inset-block-start: 30%; }
  &:not([data-touch]) .hud:has(.minimap) .combo { inset-block-start: max(36%, calc(var(--top) + var(--minimap) + 50u)); }
  &[data-tight] .hud:has(.minimap) .combo-total { display: none; }
  &[data-size="compact"] .combo-rank { font-size: calc(76 * var(--t)); }

  .prompt { position: absolute; left: 50%; bottom: max(30%, calc(21.5% + var(--said, 0px) + 18u)); display: flex; align-items: center; gap: 16u; transform: translateX(-50%); padding: 14u 60u; font-size: calc(27 * var(--t)); line-height: 1.2; white-space: nowrap; background: radial-gradient(closest-side, color-mix(in srgb, var(--world-shade) 62%, transparent), transparent); animation: gf-enter 0.12s both; }
  .prompt-key { position: relative; display: grid; place-items: center; min-width: 58u; height: 58u; }
  .prompt-key svg.ring { position: absolute; inset: -4u; width: calc(100% + 8u); height: calc(100% + 8u); overflow: visible; fill: none; stroke: #fff; stroke-width: 3.5; rotate: -90deg; filter: none; }
  .prompt-key .ring circle:first-child { stroke: rgb(255 255 255 / 0.28); }
  .prompt-key .ring circle:last-child { stroke-dasharray: 1; stroke-dashoffset: calc(1 - var(--hold, 0)); }
  .prompt small { display: block; font-size: var(--size-small); }
  .prompt[data-pinned] { left: 0; top: 0; bottom: auto; transform: none; will-change: transform; }
  &[data-size="compact"] .prompt { bottom: 30%; padding-inline: 34u; }
`,
)

const shapes = {
  none: null,
  dot: <circle cx="60" cy="60" r="2.6" fill="#fff" stroke="none" />,
  cross: (
    <>
      <circle cx="60" cy="60" r="1.6" fill="#fff" stroke="none" />
      {[0, 90, 180, 270].map((a) => (
        <g key={a} transform={`rotate(${a} 60 60)`}>
          <path class="move" d="M60 50V41" />
        </g>
      ))}
    </>
  ),
  circle: (
    <>
      <circle cx="60" cy="60" r="2.2" fill="#fff" stroke="none" />
      <circle class="move" cx="60" cy="60" r="17" style="transform-origin:60px 60px" />
    </>
  ),
  bow: (
    <>
      <circle cx="60" cy="60" r="2.2" fill="#fff" stroke="none" />
      <g>
        <path class="move" d="M44 46Q36 60 44 74" />
      </g>
      <g transform="rotate(180 60 60)">
        <path class="move" d="M44 46Q36 60 44 74" />
      </g>
    </>
  ),
  arc: (
    <>
      <path d="M60 55L65 60L60 65L55 60Z" fill="#fff" stroke="none" />
      {[0, 120, 240].map((a) => (
        <g key={a} transform={`rotate(${a} 60 60)`}>
          <path class="move" d="M46 36.5A27 27 0 0 1 74 36.5" />
        </g>
      ))}
    </>
  ),
} as const

/** The aim point. Shape says which weapon, color and marks say what's under it. */
export function Reticle() {
  const { hud } = useUi()
  const ref = useRef<SVGSVGElement>(null)
  const mark = useRef<SVGSVGElement>(null)
  const kind = useComputed(() => hud.reticle.value.kind)
  kind.value
  useSignalEffect(() => {
    const r = hud.reticle.value
    const el = ref.current
    if (!el) return
    el.dataset.on = r.on
    el.style.setProperty('--c', r.charge.toFixed(3))
    el.querySelectorAll<SVGElement>('.move').forEach((m) => {
      m.style.transform =
        r.kind === 'circle'
          ? `scale(${(0.75 + r.spread * 1.1).toFixed(3)})`
          : r.kind === 'bow'
            ? `translateX(${(-14 * (1 - r.charge) - r.spread * 8).toFixed(1)}px)`
            : `translateY(${(-r.spread * 18).toFixed(1)}px)`
    })
  })
  useEffect(
    () =>
      hud.hit.on((k) => {
        const el = mark.current
        if (!el) return
        el.style.stroke = k === 'kill' ? 'var(--glow-bad)' : k === 'critical' ? '#ffd76a' : k === 'blocked' ? '#aab' : '#fff'
        const big = k === 'kill' ? 1.5 : k === 'critical' ? 1.25 : 1
        flash(
          el,
          [
            { opacity: 1, scale: String(big * 1.35) },
            { opacity: 1, scale: String(big), offset: 0.35 },
            { opacity: 0, scale: String(big) },
          ],
          k === 'kill' ? 420 : 240,
        )
      }),
    [hud],
  )
  return (
    <div class="center">
      {kind.value !== 'none' && (
        <svg class="reticle" viewBox="0 0 120 120" ref={ref} aria-hidden="true">
          {shapes[kind.value]}
          <circle class="charge" cx="60" cy="60" r="36" pathLength={1} transform="rotate(-90 60 60)" />
          <path class="only only-blocked" d="M50 50L70 70M70 50L50 70" stroke-width="2" />
          <path class="only only-enemy" d="M34 34L40 40M86 34L80 40M34 86L40 80M86 86L80 80" />
        </svg>
      )}
      <svg class="hit-mark" viewBox="0 0 64 64" ref={mark} aria-hidden="true">
        <path d="M10 10L23 23M54 10L41 23M10 54L23 41M54 54L41 41" />
      </svg>
    </div>
  )
}

/** Where the hurt came from, and a warning when the end is near. */
export function Danger() {
  const ui = useUi()
  const { hud } = ui
  const arcs = useRef<HTMLDivElement>(null)
  const edge = useRef<HTMLDivElement>(null)
  const next = useRef(0)
  useEffect(
    () =>
      hud.hurt.on((h) => {
        const share = Math.min(1, h.amount / Math.max(1, hud.health.peek().max) / 0.25)
        if (h.direction === undefined) return
        const el = arcs.current?.children[next.current++ % 3] as HTMLElement | undefined
        if (!el) return
        el.style.rotate = `${h.direction}deg`
        el.animate?.([{ opacity: 0.45 + share * 0.55 }, { opacity: 0 }], { duration: 900, easing: 'ease-in' })
      }),
    [hud],
  )
  useSignalEffect(() => {
    const { value, max } = hud.health.value
    const share = max > 0 ? value / max : 1
    const el = edge.current
    if (!el) return
    const on = share < 0.3 && share > 0
    el.toggleAttribute('data-on', on)
    if (on) el.style.setProperty('--d', (0.45 + (1 - share / 0.3) * 0.5).toFixed(2))
  })
  // A steady edge says the same thing without blinking.
  const steady = ui.settings.on('accessibility.reduceFlashes')
  return (
    <>
      <div class="danger" ref={edge}>
        {!steady && <div class="danger-beat" />}
      </div>
      <div class="center" ref={arcs} aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <svg key={i} class="hurt" viewBox="-310 -310 620 620" aria-hidden="true">
            <path d="M-92 -262Q0 -306 92 -262Q0 -286 -92 -262Z" />
          </svg>
        ))}
      </div>
    </>
  )
}

export function Combo() {
  const ui = useUi()
  const { hud } = ui
  const root = useRef<HTMLDivElement>(null)
  const count = useRef<HTMLElement>(null)
  const shown = useRef({ hits: 0, rank: '' })
  // Keep the last combo on screen while it fades.
  const view = useComputed(() => hud.combo.value)
  const last = useRef(view.peek())
  if (view.value) last.current = view.value
  const c = last.current
  useSignalEffect(() => {
    const now = hud.combo.value
    root.current?.toggleAttribute('data-on', !!now && now.hits > 1)
    root.current?.style.setProperty('--p', (now?.progress ?? 0).toFixed(3))
    if (now && now.hits > shown.current.hits) flash(count.current, [{ scale: '1.35' }, { scale: '1' }], 160)
    if (now?.rank && now.rank !== shown.current.rank)
      flash(
        root.current?.querySelector('.combo-rank'),
        [
          { scale: '1.9', opacity: 0 },
          { scale: '1', opacity: 1 },
        ],
        260,
      )
    shown.current = { hits: now?.hits ?? 0, rank: now?.rank ?? '' }
  })
  return (
    <div class="combo over-world" ref={root} aria-hidden="true">
      {c && (
        <>
          {c.rank && <span class="combo-rank">{c.rank}</span>}
          <span class="combo-hits">
            <b class="num" ref={count}>
              {ui.locale.number(c.hits)}
            </b>
            <span class="label">{ui.t('hud.hits', { count: c.hits }).replace(/^[\d\s.,]+/, '')}</span>
          </span>
          <span class="combo-line">
            <i />
          </span>
          {c.damage !== undefined && <span class="combo-total num">{ui.locale.number(c.damage)}</span>}
        </>
      )}
    </div>
  )
}

/** What the player can do here, with the control for it. */
export function Prompt() {
  const ui = useUi()
  const { hud } = ui
  const root = useRef<HTMLDivElement>(null)
  const place = useRef('')
  const shape = useComputed(() => {
    const p = hud.prompt.value
    return p ? `${p.action}|${p.label}|${p.detail ?? ''}|${p.locked ?? ''}|${p.hold === undefined ? '' : 1}|${p.at ? 1 : ''}` : ''
  })
  shape.value
  const p = hud.prompt.peek()
  useSignalEffect(() => {
    root.current?.style.setProperty('--hold', (hud.prompt.value?.hold ?? 0).toFixed(3))
  })
  useFrame(() => {
    const at = hud.prompt.peek()?.at
    const el = root.current
    if (!el || !at) return
    const s = ui.project(at)
    const now = s ? `translate(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px) translate(-50%,-50%)` : 'translate(-200vw,0)'
    if (now === place.current) return
    place.current = now
    el.style.transform = now
  })
  if (!p) return null
  return (
    <div class="prompt over-world" ref={root} key={`${p.action}${p.label}`} data-pinned={p.at ? '' : undefined}>
      {p.locked ? (
        <Icon name="lock" />
      ) : (
        <span class="prompt-key">
          {p.hold !== undefined && !ui.settings.on('accessibility.skipHolds') && (
            <svg class="ring" viewBox="0 0 64 64" aria-hidden="true">
              <circle cx="32" cy="32" r="30" />
              <circle cx="32" cy="32" r="30" pathLength={1} />
            </svg>
          )}
          <Glyph action={p.action} />
        </span>
      )}
      <span>
        {ui.t(p.label)}
        {(p.locked || p.detail) && <small>{ui.t(p.locked ?? p.detail ?? '')}</small>}
      </span>
    </div>
  )
}
