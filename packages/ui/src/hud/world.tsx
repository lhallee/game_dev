import { useComputed } from '@preact/signals'
import { useEffect, useRef } from 'preact/hooks'
import { Icon } from '../components/atoms.tsx'
import { useFrame, useUi } from '../context.tsx'
import type { DamageNumber, EnemyPlate, WorldPoint } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { Bar } from './vitals.tsx'

sheet(
  'hud-world',
  `
  .in-world { position: absolute; inset: 0; overflow: hidden; }
  .pinned { position: absolute; left: 0; top: 0; visibility: hidden; will-change: transform; }
  .pinned > div { translate: -50% -100%; }

  .plate { display: grid; justify-items: center; gap: 5u; width: 150u; }
  .plate-name { display: flex; align-items: baseline; gap: 8u; font-size: calc(19 * var(--t)); line-height: 1.1; white-space: nowrap; }
  .plate .bar { width: 100%; height: 7u; }
  .plate[data-kind="elite"] { width: 210u; }
  .plate[data-kind="elite"] .bar-health { height: 10u; }
  .plate[data-kind="ally"] .bar-fill { background: var(--glow-good); }
  .plate .bar-stagger { height: 4u; }
  .plate[data-staggered] .bar-stagger .bar-fill { background: #fff; animation: gf-pulse 0.3s infinite; }
  .plate-marks { display: flex; gap: 5u; height: 24u; }
  .plate-marks .icon { width: 24u; height: 24u; }
  .plate-threat { color: var(--glow-bad); width: 30u; height: 30u; animation: gf-pulse 0.5s infinite; }

  .waypoint { display: grid; justify-items: center; gap: 2u; font-size: calc(18 * var(--t)); white-space: nowrap; transition: opacity 0.2s; }
  /* A place's name takes the middle of the picture for a few seconds, and signs would show through it. */
  .pinned[data-cut] .waypoint, .hud:has(.area) .waypoint { opacity: 0; }
  .waypoint .icon { width: 38u; height: 38u; }
  .waypoint[data-kind="quest"] .icon, .waypoint[data-kind="waypoint"] .icon { color: var(--glow-gold); }

  .lock-on { position: absolute; left: 0; top: 0; visibility: hidden; will-change: transform; }
  .lock-on svg { display: block; width: 74u; height: 74u; margin: -37u; overflow: visible; }

  .number { position: absolute; left: 0; top: 0; opacity: 0; will-change: transform, opacity; font-family: var(--font-number); font-weight: var(--weight-number); font-size: calc(32 * var(--t)); line-height: 1; color: #fff; -webkit-text-stroke: 0.12em var(--world-shade); paint-order: stroke fill; font-variant-numeric: lining-nums; }
  .number span { display: block; translate: -50% -50%; }
  .number[data-kind="critical"] { font-size: calc(50 * var(--t)); color: #ffd76a; }
  .number[data-kind="weak"] { font-size: calc(42 * var(--t)); }
  .number[data-kind="resisted"], .number[data-kind="blocked"] { font-size: calc(25 * var(--t)); color: #c9ccd2; }
  .number[data-kind="heal"] { color: #9fe39a; }
  .number[data-kind="taken"] { color: #ff8d7a; }
`,
)

/**
 * Keep an element over a point in the world. Writes only when it has moved by a
 * visible amount. While part of it would be off the screen it's marked with
 * `data-cut`.
 */
export function usePin(at: () => WorldPoint | null | undefined, lift = 0) {
  const ui = useUi()
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef('')
  const size = useRef({ half: 0, room: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(() => {
      size.current = { half: el.offsetWidth / 2, room: el.parentElement?.clientWidth ?? 0 }
    })
    watch.observe(el)
    if (el.parentElement) watch.observe(el.parentElement)
    return () => watch.disconnect()
  }, [])
  useFrame(() => {
    const el = ref.current
    if (!el) return
    const p = at()
    const s = p ? ui.project(p) : null
    const { half, room } = size.current
    if (s && room) {
      const cut = s.x < half || s.x > room - half
      if (cut !== 'cut' in el.dataset) el.toggleAttribute('data-cut', cut)
    }
    const now = s ? `translate(${s.x.toFixed(1)}px,${(s.y - lift).toFixed(1)}px)` : ''
    if (now === last.current) return
    last.current = now
    if (now) el.style.transform = now
    el.style.visibility = now ? 'visible' : 'hidden'
  })
  return ref
}

function Plate({ id }: { id: EnemyPlate['id'] }) {
  const ui = useUi()
  const { hud } = ui
  const read = () => hud.plates.value.find((p) => p.id === id)
  const ref = usePin(() => hud.plates.peek().find((p) => p.id === id)?.at)
  const shape = useComputed(() => {
    const p = read()
    return p
      ? `${p.name}|${p.level ?? ''}|${p.kind ?? ''}|${p.staggered ? 1 : ''}|${p.threat ? 1 : ''}|${p.poise === undefined ? '' : 1}|${(p.statuses ?? []).map((s) => s.icon).join(',')}`
      : ''
  })
  shape.value
  const p = hud.plates.peek().find((x) => x.id === id)
  if (!p) return null
  return (
    <div class="pinned" ref={ref}>
      <div class="plate" data-kind={p.kind ?? 'normal'} data-staggered={p.staggered ? '' : undefined}>
        <div class="plate-marks">
          {p.threat && <Icon name="warning" class="plate-threat" />}
          {p.statuses?.map((s) => (
            <Icon key={s.id} name={s.icon} label={ui.t(s.name)} />
          ))}
        </div>
        <span class="plate-name">
          {p.level !== undefined && <span class="num">{ui.locale.number(p.level)}</span>}
          {ui.t(p.name)}
        </span>
        <Bar
          kind="health"
          label={ui.t(p.name)}
          lag
          read={() => {
            const x = read()
            return x && { value: x.hp, max: x.maxHp }
          }}
        />
        {p.poise !== undefined && (
          <Bar
            kind="stagger"
            label={ui.t('hud.stagger')}
            read={() => {
              const x = read()
              // Fills as balance runs out, so a full bar means "strike now".
              return x && { value: 1 - (x.poise ?? 1), max: 1 }
            }}
          />
        )}
      </div>
    </div>
  )
}

/** Health over enemies, following the player's setting for when to show it. */
export function Plates() {
  const ui = useUi()
  const { hud } = ui
  const ids = useComputed(() => {
    const when = ui.settings.text('gameplay.enemyHealth')
    return hud.plates.value
      .filter((p) => when !== 'never' && (when === 'always' || p.hp < p.maxHp || p.threat || p.staggered || p.kind === 'ally'))
      .map((p) => String(p.id))
      .join('\n')
  })
  const list = hud.plates.peek()
  return (
    <>
      {ids.value
        .split('\n')
        .filter(Boolean)
        .map((id) => {
          const p = list.find((x) => String(x.id) === id)
          return p && <Plate key={id} id={p.id} />
        })}
    </>
  )
}

export function Waypoints() {
  const ui = useUi()
  return (
    <>
      {ui.hud.waypoints.value.map((w) => (
        <Waypoint key={w.id} at={w.at} icon={w.icon} kind={w.kind ?? 'quest'} label={w.label} />
      ))}
    </>
  )
}
function Waypoint({ at, icon, label, kind }: { at: WorldPoint; icon: string; label?: string; kind: string }) {
  const ui = useUi()
  const ref = usePin(() => at)
  return (
    <div class="pinned" ref={ref}>
      <div class="waypoint" data-kind={kind}>
        <Icon name={icon} />
        {label && <span class="label">{ui.t(label)}</span>}
      </div>
    </div>
  )
}

export function LockOn() {
  const { hud } = useUi()
  const ref = usePin(() => hud.lockOn.peek()?.at)
  return (
    <div class="lock-on" ref={ref}>
      <svg viewBox="0 0 74 74" aria-hidden="true">
        <g fill="none" stroke="var(--world-shade)" stroke-width="7" stroke-linejoin="round">
          <path d="M37 12L49 0H25ZM37 62L49 74H25ZM12 37L0 25V49ZM62 37L74 25V49Z" />
        </g>
        <path d="M37 12L49 0H25ZM37 62L49 74H25ZM12 37L0 25V49ZM62 37L74 25V49Z" fill="#fff" />
        <circle cx="37" cy="37" r="4" fill="#fff" stroke="var(--world-shade)" stroke-width="2.5" />
      </svg>
    </div>
  )
}

const POOL = 28
/** Damage numbers from a fixed pool, moved by hand each frame. When too many arrive, the oldest gives way. */
export function DamageNumbers() {
  const ui = useUi()
  const { hud } = ui
  const root = useRef<HTMLDivElement>(null)
  const live = useRef<{ age: number; life: number; at: WorldPoint; dx: number; big: boolean; el: HTMLElement }[]>([])
  const next = useRef(0)
  useEffect(
    () =>
      hud.damage.on((n: DamageNumber) => {
        if (!ui.settings.on('gameplay.damageNumbers')) return
        const el = root.current?.children[next.current] as HTMLElement | undefined
        if (!el) return
        const i = next.current
        next.current = (i + 1) % POOL
        live.current = live.current.filter((x) => x.el !== el)
        el.dataset.kind = n.kind
        el.style.color =
          n.element && n.kind !== 'heal' && n.kind !== 'taken' ? `oklch(from var(--el-${n.element}) 0.88 max(c, 0.13) h)` : ''
        ;(el.firstElementChild as HTMLElement).textContent =
          n.kind === 'blocked'
            ? ui.t('hud.blocked')
            : n.amount <= 0 && n.kind === 'resisted'
              ? ui.t('hud.immune')
              : `${n.kind === 'heal' ? '+' : ''}${ui.locale.number(Math.round(n.amount))}`
        // Spread them out so a flurry stays readable.
        live.current.push({
          age: 0,
          life: n.kind === 'critical' ? 1.1 : 0.85,
          at: { x: n.at.x, y: n.at.y, z: n.at.z },
          dx: ((i * 0.618) % 1) * 2 - 1,
          big: n.kind === 'critical' || n.kind === 'weak',
          el,
        })
      }),
    [ui, hud],
  )
  useFrame((dt) => {
    if (!live.current.length) return
    const unit = ui.playUnit.peek()
    live.current = live.current.filter((n) => {
      n.age += dt
      const t = n.age / n.life
      const p = t < 1 ? ui.project(n.at) : null
      if (!p) {
        n.el.style.opacity = '0'
        return t < 1
      }
      const rise = (1 - (1 - t) ** 3) * 64 * unit
      // Lands large and settles, so the eye catches it.
      const pop = ui.reducedMotion ? 1 : 1 + Math.max(0, 1 - n.age / 0.13) * (n.big ? 0.9 : 0.45)
      n.el.style.transform = `translate(${(p.x + n.dx * (18 + t * 26) * unit).toFixed(1)}px,${(p.y - rise).toFixed(1)}px) scale(${pop.toFixed(3)})`
      n.el.style.opacity = String(Math.min(1, (1 - t) * 3).toFixed(2))
      return true
    })
  })
  return (
    <div class="in-world" ref={root} aria-hidden="true">
      {Array.from({ length: POOL }, (_, i) => (
        // A fixed pool
        <div class="number" key={i}>
          <span />
        </div>
      ))}
    </div>
  )
}
