import { hypot } from '@gf/core'
import { useRef } from 'preact/hooks'
import { Icon } from '../components/atoms.tsx'
import { useFrame, useUi } from '../context.tsx'
import type { Cartographer } from '../map/cartographer.ts'
import { drawOverlay } from '../map/overlay.ts'
import { useCartographer } from '../map/view.tsx'
import { sheet } from '../sheet.ts'
import { usePresence } from './presence.ts'

/** Layout units across. */
const SIZE = 248

sheet(
  'hud-minimap',
  `
  .hud { --minimap: ${SIZE}u; }
  .minimap { position: relative; justify-self: end; width: ${SIZE}u; height: ${SIZE}u; border-radius: 50%; isolation: isolate; }
  .minimap-land { position: absolute; inset: 0; overflow: hidden; border-radius: 50%; background: var(--map-paper, var(--surface)); }
  .minimap-land canvas { position: absolute; left: 50%; top: 50%; translate: -50% -50%; will-change: transform; }
  .minimap::after { content: ''; position: absolute; inset: -3u; z-index: 1; border-radius: 50%; border: 3u solid var(--world); box-shadow: 0 0 0 2u var(--world-shade), inset 0 0 14u rgb(0 0 0 / 0.4); pointer-events: none; }
  .minimap-pin { position: absolute; z-index: 2; left: 50%; top: 50%; width: 0; height: 0; display: grid; place-items: center; color: var(--ink); will-change: transform; }
  .minimap-pin .icon { width: 24u; height: 24u; padding: 2u; margin: -14u; box-sizing: content-box; border-radius: 50%; background: var(--surface); filter: none; }
  .minimap-pin[data-kind="quest"], .minimap-pin[data-kind="waypoint"] { color: var(--accent-ink); }
  .minimap-pin[data-kind="danger"] { color: var(--bad); }
  .minimap-n { position: absolute; z-index: 3; left: 50%; top: 50%; width: 0; height: 0; display: grid; place-items: center; font: var(--weight-heading) calc(20 * var(--t))/1 var(--font-heading); color: var(--world); }
  .minimap-n b { display: grid; place-items: center; width: 26u; height: 26u; margin: -13u; border-radius: 50%; background: var(--world-shade); font-weight: inherit; }
  .minimap-you { position: absolute; z-index: 3; left: 50%; top: 50%; width: 34u; height: 34u; margin: -17u; overflow: visible; }
  &[data-size="compact"] .minimap { scale: 0.7; transform-origin: 100% 0; margin-block-end: -70u; }
  &[data-size="compact"] .minimap:dir(rtl) { transform-origin: 0 0; }
`,
)

/** The land around the player, turned so that ahead is up. */
export function Minimap() {
  const ui = useUi()
  const on = ui.settings.on('gameplay.minimap')
  // Mounted only when there is something to draw, because the cartographer costs memory.
  return on && ui.hud.minimap.value !== null && ui.map.terrain.value ? <MinimapFace /> : null
}

function MinimapFace() {
  const ui = useUi()
  const { hud, map, t } = ui
  const carto = useCartographer()
  const canvas = useRef<HTMLCanvasElement>(null)
  const pins = useRef<HTMLDivElement>(null)
  const north = useRef<HTMLDivElement>(null)
  const last = useRef({
    x: Number.NaN,
    z: 0,
    radius: 0,
    px: 0,
    heading: Number.NaN,
    carto: null as Cartographer | null,
    marks: null as unknown,
    route: null as unknown,
  })
  const root = usePresence(() => !!hud.minimap.peek(), 1)
  useFrame(() => {
    const m = hud.minimap.peek()
    const el = canvas.current
    const g = el?.getContext('2d')
    if (!m || !el || !g || !carto) return
    const unit = ui.playUnit.peek() * ui.settings.num('accessibility.hudScale')
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
    // A turned square has to be wider than the circle to cover it.
    const px = Math.ceil(SIZE * unit * dpr * 1.02)
    const scale = px / 2 / m.radius
    const was = last.current
    const marks = map.markers.peek()
    const route = map.route.peek()
    const moved = hypot(m.x - was.x, m.z - was.z) * scale
    if (!(moved < 0.5) || was.px !== px || was.radius !== m.radius || was.carto !== carto || carto.dirty || was.route !== route) {
      if (el.width !== px) {
        el.width = el.height = px
        el.style.width = el.style.height = `${(px / dpr).toFixed(1)}px`
      }
      const v = { x: m.x, z: m.z, scale, width: px, height: px, dense: unit * dpr * 0.8 }
      const done = carto.draw(g, v, ui.instant ? 60 : 1)
      drawOverlay(g, v, carto.style, { lines: map.lines.peek(), route })
      last.current = { ...was, x: m.x, z: m.z, px, radius: m.radius, carto: done ? carto : null, route }
    }
    if (Math.abs(m.heading - was.heading) < 0.1 && moved < 0.5 && was.marks === marks) return
    last.current.heading = m.heading
    last.current.marks = marks
    el.style.transform = `rotate(${(-m.heading).toFixed(1)}deg)`
    const a = (-m.heading * Math.PI) / 180
    const r = (SIZE / 2) * unit
    marks.forEach((p, i) => {
      const e = pins.current?.children[i] as HTMLElement | undefined
      if (!e) return
      const dx = ((p.x - m.x) / m.radius) * r
      const dz = ((p.z - m.z) / m.radius) * r
      let x = dx * Math.cos(a) - dz * Math.sin(a)
      let y = dx * Math.sin(a) + dz * Math.cos(a)
      const d = hypot(x, y)
      const keep = p.kind === 'quest' || p.kind === 'waypoint'
      // The goal waits on the rim until it comes into range.
      if (keep && d > r) {
        x *= r / d
        y *= r / d
      }
      e.style.visibility = keep || d < r - 12 * unit ? 'visible' : 'hidden'
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
    })
    if (north.current) north.current.style.transform = `translate(${(Math.sin(a) * r).toFixed(1)}px,${(-Math.cos(a) * r).toFixed(1)}px)`
  })
  return (
    <div class="hud-part minimap" ref={root} role="img" aria-label={t('settings.gameplay.minimap')}>
      <div class="minimap-land">
        <canvas ref={canvas} />
      </div>
      <div ref={pins}>
        {map.markers.value.map((p) => (
          <div class="minimap-pin" key={p.id} data-kind={p.kind}>
            <Icon name={p.icon} />
          </div>
        ))}
      </div>
      <div class="minimap-n" ref={north}>
        <b>{t('hud.north')}</b>
      </div>
      <svg class="minimap-you" viewBox="-17 -17 34 34" aria-hidden="true">
        <path d="M0 -13L9 11L0 5L-9 11Z" fill="var(--map-you, var(--accent))" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" />
      </svg>
    </div>
  )
}
