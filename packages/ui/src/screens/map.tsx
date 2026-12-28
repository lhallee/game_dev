import { hypot } from '@gf/core'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  Button,
  Group,
  Icon,
  Leaf,
  type LegendItem,
  Row,
  Rule,
  SectionHead,
  Spread,
  useChange,
  useFrame,
  useUi,
} from '../components/index.tsx'
import { readSticks } from '../input/pads.ts'
import type { MapView } from '../map/cartographer.ts'
import { drawOverlay, gridStep } from '../map/overlay.ts'
import { CompassRose, useCartographer } from '../map/view.tsx'
import type { MapMarker } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { FieldPage } from './field.tsx'

sheet(
  'map',
  `
  .leaf.leaf-map { padding: 0; overflow: hidden; }
  .map { position: absolute; inset: 0; overflow: hidden; cursor: grab; touch-action: none; }
  .map:active { cursor: grabbing; }
  .map canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .pin { position: absolute; left: -23u; top: -23u; width: 46u; height: 46u; color: var(--pin, var(--ink)); will-change: transform; }
  .pin-face { position: absolute; inset: 0; isolation: isolate; display: grid; place-items: center; transition: scale var(--quick) var(--ease); }
  .pin-face::before { content: ''; position: absolute; inset: 1u; z-index: -1; border-radius: 50%; background: var(--pin-face, var(--surface)); border: 2u solid var(--pin, var(--ink)); }
  .pin-face .icon { width: 27u; height: 27u; }
  .pin-name { position: absolute; left: 50%; top: 49u; translate: -50% 0; width: max-content; max-width: 260u; text-align: center; font-size: calc(20 * var(--t)); line-height: 1.12; color: var(--map-label, var(--ink)); -webkit-text-stroke: 5u var(--map-halo, var(--surface)); paint-order: stroke fill; pointer-events: none; }
  .pin[data-above] .pin-name { top: auto; bottom: 49u; }
  .pin:not([data-named]):not(:focus) .pin-name { display: none; }
  .pin[data-rank="2"] .pin-name, .pin[data-rank="3"] .pin-name { font: var(--slant-heading) var(--weight-heading) calc(27 * var(--t))/1.05 var(--font-heading); letter-spacing: var(--track-heading); text-transform: var(--case-heading); }
  .pin[data-small]:not(:focus) .pin-face { scale: 0.32; }
  .pin[data-small]:not(:focus) .pin-face::before { background: var(--pin, var(--ink)); }
  .pin[data-small]:not(:focus) .icon { opacity: 0; }
  .pin[data-kind="quest"], .pin[data-kind="waypoint"] { --pin: var(--accent-ink); }
  .pin[data-kind="danger"] { --pin: var(--bad); }
  .pin[data-faint] .pin-face { opacity: 0.72; }
  .pin[data-faint] .pin-face::before { border-style: dashed; }
  .pin:focus { z-index: 3; }
  .pin:focus .pin-face, .pin[aria-current="true"] .pin-face { scale: 1.22; }
  .pin:focus .pin-face { color: var(--on-accent); }
  .pin:focus .pin-face::before { background: var(--accent); border-color: var(--accent); }
  .map-you { position: absolute; left: 0; top: 0; width: 0; height: 0; pointer-events: none; will-change: transform; z-index: 2; }
  .map-you svg { position: absolute; width: 54u; height: 54u; margin: -27u; overflow: visible; }
  .map-you::before { content: ''; position: absolute; width: 74u; height: 74u; margin: -37u; border-radius: 50%; border: 3u solid var(--map-you, var(--accent-ink)); animation: gf-ping 2.4s ease-out infinite; }
  @keyframes gf-ping { from { transform: scale(0.4); opacity: 1; } to { transform: scale(1.5); opacity: 0; } }
  .map-cross { position: absolute; left: 50%; top: 50%; width: 40u; height: 40u; margin: -20u; pointer-events: none; opacity: 0; background: linear-gradient(var(--ink), var(--ink)) center / 100% 2u no-repeat, linear-gradient(var(--ink), var(--ink)) center / 2u 100% no-repeat; }
  &[data-device="gamepad"] .map-cross { opacity: 0.8; }
  .map-rose { position: absolute; z-index: 1; inset-block-end: 26u; inset-inline-end: 30u; width: 176u; height: 176u; pointer-events: none; }
  .map-scale { position: absolute; z-index: 1; inset-block-end: 34u; inset-inline-start: 40u; pointer-events: none; font-size: var(--size-small); color: var(--map-label, var(--ink)); -webkit-text-stroke: 5u var(--map-halo, var(--surface)); paint-order: stroke fill; }
  .map-scale i { display: block; height: 9u; border: 2u solid var(--map-label, var(--ink)); border-block-start: 0; background: linear-gradient(90deg, var(--map-label, var(--ink)) 50%, transparent 0) center / 100% 3u no-repeat; }
  .map-place { display: grid; gap: 10u; }
  .map-bar { position: absolute; z-index: 1; inset-block-start: 30u; inset-inline-end: 32u; display: grid; gap: 8u; }
  .map-bar button { display: grid; place-items: center; width: 52u; height: 52u; background: var(--surface); color: var(--ink); border: 1.5u solid var(--line); }
  .map-bar button:hover { background: var(--accent); color: var(--on-accent); }
  &[data-size="compact"] .map-rose { width: 104u; height: 104u; inset-inline-end: 14u; inset-block-end: 14u; }
  &[data-size="compact"] .map-scale { inset-inline-start: 20u; inset-block-end: 18u; }
`,
)

const named = (scale: number) => (scale > 0.34 ? 0 : scale > 0.13 ? 1 : scale > 0.04 ? 2 : 3)
/** What gets its place first when names would overlap. */
const weight = (p: MapMarker) => (p.kind === 'quest' || p.kind === 'waypoint' ? 4 : (p.rank ?? 0) + (p.known === false ? -1 : 0))

export function MapScreen({ focus }: { focus?: string }) {
  const ui = useUi()
  const { t, locale } = ui
  const m = ui.map
  const carto = useCartographer()
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const pins = useRef<HTMLDivElement>(null)
  const you = useRef<HTMLDivElement>(null)
  const scaleBar = useRef<HTMLDivElement>(null)
  const readout = useRef<HTMLSpanElement>(null)
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const redraw = useRef(true)
  const unit = ui.size.value.unit
  const markers = m.markers.value
  const player = m.player.value
  const first = markers.find((x) => x.id === focus)
  const [chosen, setChosen] = useState<string | undefined>(first?.id ?? markers.find((x) => x.kind === 'quest')?.id ?? markers[0]?.id)
  const place = markers.find((x) => x.id === chosen)
  const start = first ?? player ?? { x: m.bounds.value.x + m.bounds.value.w / 2, z: m.bounds.value.z + m.bounds.value.h / 2 }
  const view = useRef({ x: start.x, z: start.z, s: 0.42 * unit, tx: start.x, tz: start.z, ts: 0.42 * unit })
  const range = useMemo(() => ({ min: 0, max: 3 * unit }), [unit])

  const zoomBy = (k: number, px = 0, py = 0) => {
    const v = view.current
    const s = Math.max(range.min, Math.min(range.max, v.ts * k))
    // The point under the cursor stays put.
    v.tx += px / v.ts - px / s
    v.tz += py / v.ts - py / s
    v.ts = s
  }
  /** Move the markers, and hide names and small marks that would cover a more important one. */
  const sizes = useRef(new Map<string, readonly [number, number]>())
  const placePins = (list: readonly MapMarker[], at: (p: MapMarker) => [number, number], least: number, w: number, h: number) => {
    const els = pins.current?.children
    if (!els) return
    const taken: [number, number, number, number][] = []
    const hits = (b: [number, number, number, number]) => taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])
    const order = list.map((p, i) => ({ p, i })).sort((a, b) => weight(b.p) - weight(a.p) || a.i - b.i)
    const spots = order.map(({ p, i }) => {
      const e = els[i] as HTMLElement
      const [x, y] = at(p)
      const near = x > -60 * unit && x < w + 60 * unit && y > -60 * unit && y < h + 60 * unit
      e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
      // Marks that would sit on top of a bigger one shrink to a dot.
      const r = 19 * unit
      const small = near && p.id !== chosen && hits([x - r, y - r, x + r, y + r])
      e.toggleAttribute('data-small', small)
      if (near) taken.push(small ? [x - 7 * unit, y - 7 * unit, x + 7 * unit, y + 7 * unit] : [x - r, y - r, x + r, y + r])
      return { p, e, x, y, near, small }
    })
    for (const { p, e, x, y, near, small } of spots) {
      if (!near) continue
      const text = t(p.name)
      const key = `${text}|${p.rank ?? 0}|${unit}`
      let size = sizes.current.get(key)
      if (!size) {
        e.toggleAttribute('data-named', true)
        const label = e.lastElementChild as HTMLElement
        size = [label.offsetWidth, label.offsetHeight]
        if (size[0]) sizes.current.set(key, size)
      }
      const [wide, high] = size
      const gap = 26 * unit
      const below: [number, number, number, number] = [x - wide / 2, y + gap, x + wide / 2, y + gap + high]
      const above: [number, number, number, number] = [x - wide / 2, y - gap - high, x + wide / 2, y - gap]
      // A name goes over its mark when something is in the way underneath.
      const up = hits(below) && !hits(above)
      const box = up ? above : below
      const show = p.id === chosen || (!small && (weight(p) >= 4 || (p.rank ?? 0) >= least) && !hits(box))
      e.toggleAttribute('data-above', up)
      e.toggleAttribute('data-named', show)
      if (show) taken.push(box)
    }
  }
  const goTo = (p: { x: number; z: number }) => {
    view.current.tx = p.x
    view.current.tz = p.z
  }

  useLayoutEffect(() => {
    const el = canvas.current
    const box = root.current
    if (!el || !box) return
    const fit = () => {
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1)
      el.width = Math.max(1, Math.round(box.clientWidth * dpr))
      el.height = Math.max(1, Math.round(box.clientHeight * dpr))
      const b = m.bounds.peek()
      range.min = Math.min(0.42 * unit, Math.max(box.clientWidth / b.w, box.clientHeight / b.h) * 0.9)
      redraw.current = true
    }
    fit()
    const ro = globalThis.ResizeObserver && new ResizeObserver(fit)
    ro?.observe(box)
    return () => ro?.disconnect()
  }, [unit, range, m])

  useChange(m.markers, () => {
    redraw.current = true
  })
  useChange(m.route, () => {
    redraw.current = true
  })
  useChange(ui.theme, () => {
    sizes.current.clear()
    redraw.current = true
  })
  // The chosen place always shows its name.
  // Runs when the choice changes
  useEffect(() => {
    redraw.current = true
  }, [chosen])

  useFrame((dt) => {
    const v = view.current
    const { right, zoom } = readSticks()
    if (right.x || right.y) {
      v.tx += (right.x * 1100 * unit * dt) / v.s
      v.tz += (right.y * 1100 * unit * dt) / v.s
    }
    if (zoom) zoomBy(Math.exp(zoom * 1.8 * dt))
    const b = m.bounds.peek()
    v.tx = Math.max(b.x, Math.min(b.x + b.w, v.tx))
    v.tz = Math.max(b.z, Math.min(b.z + b.h, v.tz))
    const still = Math.abs(v.x - v.tx) * v.s < 0.1 && Math.abs(v.z - v.tz) * v.s < 0.1 && Math.abs(v.s / v.ts - 1) < 0.0005
    const el = canvas.current
    const g = el?.getContext('2d')
    if (!el || !g || !carto) return
    if (still && !redraw.current && !carto.dirty) return
    const k = ui.instant ? 1 : 1 - Math.exp(-13 * dt)
    v.x += (v.tx - v.x) * k
    v.z += (v.tz - v.z) * k
    v.s *= (v.ts / v.s) ** k
    const dpr = el.width / Math.max(1, root.current?.clientWidth ?? 1)
    const now: MapView = { x: v.x, z: v.z, scale: v.s * dpr, width: el.width, height: el.height, dense: unit * dpr }
    const done = carto.draw(g, now, ui.instant ? 200 : 1)
    drawOverlay(g, now, carto.style, { lines: m.lines.peek(), route: m.route.peek() })
    redraw.current = !done
    const w = el.width / dpr / 2
    const h = el.height / dpr / 2
    placePins(m.markers.peek(), (p) => [(p.x - v.x) * v.s + w, (p.z - v.z) * v.s + h], named(v.s / unit), 2 * w, 2 * h)
    const me = m.player.peek()
    if (me && you.current)
      you.current.style.transform = `translate(${((me.x - v.x) * v.s + w).toFixed(1)}px,${((me.z - v.z) * v.s + h).toFixed(1)}px)`
    if (scaleBar.current) {
      const step = gridStep(v.s, 130 * unit)
      ;(scaleBar.current.firstElementChild as HTMLElement).textContent = locale.distance(step)
      ;(scaleBar.current.lastElementChild as HTMLElement).style.width = `${(step * v.s).toFixed(1)}px`
    }
    const geo = m.toGeo.peek()
    if (geo && readout.current) {
      const c = geo(v.x, v.z)
      readout.current.textContent = `${locale.number(Math.abs(c.lat), 3)}° ${t(c.lat < 0 ? 'hud.south' : 'hud.north')}  ${locale.number(Math.abs(c.lon), 3)}° ${t(c.lon < 0 ? 'hud.west' : 'hud.east')}`
    }
  })

  // Dragging, pinching, and the wheel.
  // The handlers read live refs
  useEffect(() => {
    const el = root.current
    if (!el) return
    const down = new Map<number, { x: number; y: number }>()
    let moved = 0
    const local = (e: { clientX: number; clientY: number }) => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
    }
    const onDown = (e: PointerEvent) => {
      down.set(e.pointerId, local(e))
      moved = 0
    }
    const onMove = (e: PointerEvent) => {
      const p = local(e)
      pointer.current = p
      const old = down.get(e.pointerId)
      if (!old) return
      const v = view.current
      const other = [...down].find(([id]) => id !== e.pointerId)?.[1]
      const share = other ? 0.5 : 1
      v.tx -= ((p.x - old.x) * share) / v.s
      v.tz -= ((p.y - old.y) * share) / v.s
      if (other) {
        const a = hypot(old.x - other.x, old.y - other.y)
        const b = hypot(p.x - other.x, p.y - other.y)
        if (a > 0) zoomBy(b / a, (p.x + other.x) / 2, (p.y + other.y) / 2)
      }
      moved += Math.abs(p.x - old.x) + Math.abs(p.y - old.y)
      down.set(e.pointerId, p)
      if (moved > 5) {
        v.x = v.tx
        v.z = v.tz
        redraw.current = true
      }
    }
    const onUp = (e: PointerEvent) => down.delete(e.pointerId)
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const p = local(e)
      zoomBy(Math.exp(-e.deltaY * 0.0016), p.x, p.y)
    }
    const onClick = (e: MouseEvent) => {
      if (moved > 5) {
        e.stopPropagation()
        e.preventDefault()
      }
    }
    const onDouble = (e: MouseEvent) => {
      if ((e.target as Element).closest('button')) return
      pointer.current = local(e)
      mark()
    }
    const onLeave = () => {
      pointer.current = null
    }
    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointerleave', onLeave)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('click', onClick, true)
    el.addEventListener('dblclick', onDouble)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointerleave', onLeave)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('click', onClick, true)
      el.removeEventListener('dblclick', onDouble)
    }
  }, [])

  const waypoint = markers.find((x) => x.kind === 'waypoint')
  /** Mark where the mouse points, or the middle of the view on a pad. */
  const mark = () => {
    const v = view.current
    const p = (ui.device.peek() === 'keyboard' && pointer.current) || { x: 0, y: 0 }
    const at = { x: v.x + p.x / v.s, z: v.z + p.y / v.s }
    const old = m.markers.peek().find((x) => x.kind === 'waypoint')
    // Marking the same place again clears it.
    const same = old && hypot(old.x - at.x, old.z - at.z) * v.s < 30 * unit
    m.actions.setWaypoint(same ? null : at)
    ui.sound(same ? 'back' : 'select')
  }
  const travel = async (p: MapMarker) => {
    if (!p.travel) return
    if (await ui.confirm({ title: t('map.travelTitle', { name: t(p.name) }), confirm: 'map.travel' })) m.actions.travel(p.id)
  }
  const away = (p: MapMarker) => (player ? hypot(p.x - player.x, p.z - player.z) : 0)
  const follow = (p: MapMarker) => {
    setChosen(p.id)
    if (ui.device.peek() === 'touch') return
    const v = view.current
    const el = root.current
    if (!el) return
    const lx = (el.clientWidth / 2 - 120 * unit) / v.ts
    const lz = (el.clientHeight / 2 - 120 * unit) / v.ts
    v.tx = Math.max(p.x - lx, Math.min(p.x + lx, v.tx))
    v.tz = Math.max(p.z - lz, Math.min(p.z + lz, v.tz))
  }
  const legend: LegendItem[] = [
    { action: 'ui.alt', label: t('map.setWaypoint'), onPress: mark },
    { action: 'ui.extra', label: t('map.center'), onPress: () => player && goTo(player) },
    ...(ui.device.value === 'keyboard'
      ? [
          { action: 'ui.subPrev', label: '−', onPress: () => zoomBy(1 / 1.5) },
          { action: 'ui.subNext', label: '+', onPress: () => zoomBy(1.5) },
        ]
      : []),
  ]
  const list = [...markers]
    .filter((x) => x.kind !== 'waypoint')
    .sort((a, b) => Number(b.kind === 'quest') - Number(a.kind === 'quest') || away(a) - away(b))
  return (
    <FieldPage id="map" legend={legend}>
      <Spread ratio="stage">
        <Leaf side="a" class="leaf-map">
          <Group class="map" ref={root} label={t('map.canvas', { region: t(m.region.value) })}>
            <canvas ref={canvas} />
            <div ref={pins}>
              {markers.map((p) => (
                <button
                  type="button"
                  key={p.id}
                  class="pin"
                  data-nav-id={`pin-${p.id}`}
                  data-nav-default={p.id === chosen ? '' : undefined}
                  data-kind={p.kind}
                  data-rank={p.rank ?? 0}
                  data-faint={p.known === false ? '' : undefined}
                  aria-current={p.id === chosen ? 'true' : undefined}
                  aria-label={t(p.name)}
                  onFocus={() => follow(p)}
                  onClick={() => travel(p)}
                >
                  <span class="pin-face">
                    <Icon name={p.icon} />
                  </span>
                  <span class="pin-name">{t(p.name)}</span>
                </button>
              ))}
            </div>
            {player && (
              <div class="map-you" ref={you} role="img" aria-label={t('map.you')}>
                <svg viewBox="-27 -27 54 54" style={`rotate:${player.heading.toFixed(0)}deg`} aria-hidden="true">
                  <path
                    d="M0 -22L15 17L0 8L-15 17Z"
                    fill="var(--map-you, var(--accent))"
                    stroke="var(--map-halo, var(--surface))"
                    stroke-width="3"
                    stroke-linejoin="round"
                  />
                </svg>
              </div>
            )}
            <i class="map-cross" />
          </Group>
          <CompassRose class="map-rose" />
          <div class="map-scale num" ref={scaleBar}>
            <span />
            <i />
          </div>
        </Leaf>
        <Leaf side="b">
          {place ? (
            <div class="map-place">
              <h2 class="h2">{t(place.name)}</h2>
              <p class="label soft">{player && t('map.away', { distance: locale.distance(away(place)) })}</p>
              <p>{t(place.known === false ? 'map.rumor' : (place.text ?? ''))}</p>
              {place.travel && (
                <div class="actions">
                  <Button primary navId="travel" onPress={() => travel(place)}>
                    {t('map.travel')}
                  </Button>
                </div>
              )}
              {place === waypoint && (
                <div class="actions">
                  <Button navId="unmark" onPress={() => m.actions.setWaypoint(null)}>
                    {t('map.clearWaypoint')}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <h2 class="h2">{t(m.region.value)}</h2>
          )}
          <Rule />
          <SectionHead>{t('map.places')}</SectionHead>
          <div class="scroll" data-nav-group>
            {list.map((p) => (
              <Row
                key={p.id}
                id={`place-${p.id}`}
                icon={p.icon}
                tint={p.kind === 'quest' ? 'var(--accent-ink)' : undefined}
                title={t(p.name)}
                end={player && <span class="num soft-in">{locale.distance(away(p))}</span>}
                current={p.id === chosen}
                dim={p.known === false}
                onFocus={() => {
                  setChosen(p.id)
                  goTo(p)
                }}
                onPress={() => travel(p)}
              />
            ))}
          </div>
          {m.toGeo.value && (
            <p class="small soft num">
              <span ref={readout} />
            </p>
          )}
        </Leaf>
      </Spread>
    </FieldPage>
  )
}
