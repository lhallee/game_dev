import { hypot } from '@gf/core'
import type { ComponentChildren, VNode } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useAction, useFrame, useUi } from '../context.tsx'
import type { Dir } from '../input/nav.ts'
import { readSticks } from '../input/pads.ts'
import { sheet } from '../sheet.ts'
import { Group, Icon } from './atoms.tsx'

/**
 * Which entry a list shows in detail. It follows focus, and moves to a
 * neighbor when the chosen entry disappears, such as after selling it.
 */
export function useChoice<T extends { id: string }>(items: readonly T[], initial?: string) {
  const [id, setId] = useState<string | undefined>(initial ?? items[0]?.id)
  const lastIndex = useRef(0)
  let index = items.findIndex((i) => i.id === id)
  if (index < 0) index = Math.min(lastIndex.current, items.length - 1)
  lastIndex.current = Math.max(0, index)
  const item = items[index] as T | undefined
  return { item, id: item?.id, set: setId }
}

sheet(
  'row',
  `
  .rows { display: flex; flex-direction: column; }
  .row { position: relative; isolation: isolate; display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 16u; width: 100%; min-height: 62u; padding: max(8u, 0.34em) 20u; scroll-margin-block: 70u; transition: color var(--quick); }
  .row::before { content: ''; position: absolute; inset: 0; z-index: -1; opacity: 0; background: var(--accent); transition: opacity var(--quick), transform var(--quick) var(--ease); }
  .row[aria-current="true"]::before { opacity: 0.16; }
  .row:focus { color: var(--on-accent); }
  .row:focus::before { opacity: 1; }
  .row .icon { width: 32u; height: 32u; }
  .row:focus .icon { color: inherit !important; }
  .row-main { grid-column: 2; min-width: 0; display: grid; }
  .row-sub { font-size: var(--size-small); line-height: 1.3; opacity: 0.82; }
  .row-end { grid-column: 3; display: flex; align-items: center; gap: 12u; text-align: end; }
  .row[data-dim] { opacity: 0.62; }
  .row[data-dim]:focus { opacity: 1; }
  .fresh { width: 9u; height: 9u; border-radius: 50%; background: var(--accent-ink); }
  .row:focus .fresh { background: currentColor; }
  .rows-virtual { position: relative; }
  .rows-virtual > * { position: absolute; inset-inline: 0; inset-block-start: 0; }
`,
)

export interface RowProps {
  id: string
  title: ComponentChildren
  sub?: ComponentChildren
  end?: ComponentChildren
  icon?: string
  /** CSS color for the icon. */
  tint?: string
  current?: boolean
  fresh?: boolean
  dim?: boolean
  onFocus?: () => void
  onPress?: () => void
  style?: string
  sound?: boolean
}
export function Row({ id, title, sub, end, icon, tint, current, fresh, dim, onFocus, onPress, style, sound = true }: RowProps) {
  const ui = useUi()
  return (
    <button
      type="button"
      class="row"
      data-nav-id={id}
      aria-current={current ? 'true' : undefined}
      data-dim={dim ? '' : undefined}
      style={style}
      onFocus={onFocus}
      onClick={() => {
        if (!onPress) return
        if (sound) ui.sound('select')
        onPress()
      }}
    >
      {icon && <Icon name={icon} style={tint ? `color:${tint}` : undefined} />}
      <span class="row-main">
        <span class="clip">{title}</span>
        {sub && <span class="row-sub clip">{sub}</span>}
      </span>
      {(end || fresh) && (
        <span class="row-end">
          {end}
          {fresh && <span class="fresh" role="img" aria-label={ui.t('common.new')} />}
        </span>
      )}
    </button>
  )
}

/** Watches how far a scrolling element has scrolled and how tall it is, a few times a second at most. */
function useViewport() {
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 0, width: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () =>
      setView((v) =>
        v.top === el.scrollTop && v.height === el.clientHeight && v.width === el.clientWidth
          ? v
          : { top: el.scrollTop, height: el.clientHeight, width: el.clientWidth },
      )
    read()
    el.addEventListener('scroll', read, { passive: true })
    const size = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read)
    size?.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      size?.disconnect()
    }
  }, [])
  return [ref, view] as const
}

/**
 * A list of any length that only draws what is visible. Every row has the same
 * height, in layout units, and grows when the player asks for larger text.
 */
export function VirtualList<T extends { id: string }>({
  items,
  row,
  height = 62,
  label,
  selected,
  class: cls = '',
}: {
  items: readonly T[]
  row: (item: T, style: string) => VNode
  height?: number
  label: string
  selected?: string
  class?: string
}) {
  const ui = useUi()
  const [ref, view] = useViewport()
  const h = height * ui.size.value.unit * ui.crowding.value
  // Without layout (tests), draw a screenful.
  const visible = view.height > 0 ? view.height : h * 24
  const from = Math.max(0, Math.floor(view.top / h) - 4)
  const to = Math.min(items.length, Math.ceil((view.top + visible) / h) + 4)
  // Bring the selection into view once, when the list first appears.
  // Only the first layout matters
  useLayoutEffect(() => {
    const i = items.findIndex((x) => x.id === selected)
    if (ref.current && i > 0 && view.height > 0) ref.current.scrollTop = Math.max(0, i * h - view.height / 2)
  }, [view.height > 0])
  return (
    <div class={`scroll ${cls}`} ref={ref} data-nav-group>
      <Group class="rows-virtual" label={label} style={`height:${items.length * h}px`}>
        {items.slice(from, to).map((it, i) => row(it, `transform:translateY(${((from + i) * h).toFixed(1)}px);height:${h}px`))}
      </Group>
    </div>
  )
}

sheet(
  'slot',
  `
  .slots { display: grid; grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); gap: 10u; align-content: start; }
  .slot { position: relative; isolation: isolate; display: grid; place-items: center; aspect-ratio: 1; color: var(--ink); touch-action: pan-y; scroll-margin-block: 60u; transition: transform var(--quick) var(--ease); }
  .slot::before { content: ''; position: absolute; inset: 0; z-index: -1; background: var(--inset); }
  .slot .icon { width: 58%; height: 58%; }
  .slot-count { position: absolute; inset-block-end: 4u; inset-inline-end: 7u; font-size: var(--size-small); line-height: 1; }
  .slot-mark { position: absolute; inset-block-start: 6u; inset-inline-start: 6u; width: 22u !important; height: 22u !important; }
  .slot-fresh { position: absolute; inset-block-start: 7u; inset-inline-end: 7u; width: 10u; height: 10u; border-radius: 50%; background: var(--accent-ink); }
  .slot[data-empty] { opacity: 0.55; }
  .slot[data-empty] .icon { opacity: 0.4; }
  .slot[data-lifted] { opacity: 0.35; }
  .slot-ghost { position: fixed; z-index: 100; inset-block-start: 0; inset-inline-start: 0; width: 84u; pointer-events: none; }
  .slot[data-over] { transform: scale(1.06); }
`,
)

export interface SlotView {
  id: string
  icon: string
  label: string
  count?: number
  rarity?: number
  equipped?: boolean
  favorite?: boolean
  fresh?: boolean
  dim?: boolean
}

export function Slot({
  item,
  empty,
  current,
  lifted,
  over,
  onFocus,
  onPress,
  navId,
  drag,
  index,
}: {
  item: SlotView | null
  empty?: { icon: string; label: string }
  current?: boolean
  lifted?: boolean
  over?: boolean
  onFocus?: () => void
  onPress?: () => void
  navId: string
  drag?: (e: PointerEvent) => void
  index?: number
}) {
  const ui = useUi()
  const flags = item
    ? [item.equipped && ui.t('item.equipped'), item.favorite && ui.t('item.favorite'), item.fresh && ui.t('common.new')].filter(Boolean)
    : []
  const label = item
    ? [item.label, item.count && item.count > 1 ? `×${item.count}` : '', ...flags].filter(Boolean).join(', ')
    : (empty?.label ?? ui.t('common.empty'))
  return (
    <button
      type="button"
      class="slot"
      data-nav-id={navId}
      data-index={index}
      data-empty={item ? undefined : ''}
      data-rarity={item?.rarity}
      data-lifted={lifted ? '' : undefined}
      data-over={over ? '' : undefined}
      aria-current={current ? 'true' : undefined}
      aria-label={label}
      style={item ? `--rarity:var(--rarity-${item.rarity ?? 0})` : undefined}
      onFocus={onFocus}
      onClick={onPress}
      onPointerDown={drag as any}
    >
      {item ? <Icon name={item.icon} style={item.dim ? 'opacity:0.45' : undefined} /> : empty && <Icon name={empty.icon} />}
      {item?.count !== undefined && item.count > 1 && <span class="slot-count num">{ui.locale.number(item.count)}</span>}
      {item?.equipped && <Icon name="check" class="slot-mark" />}
      {item?.favorite && !item.equipped && <Icon name="star" class="slot-mark" />}
      {item?.fresh && <span class="slot-fresh" />}
    </button>
  )
}

/**
 * Item slots with drag and drop. On a pad or keyboard, `ui.extra` picks an item
 * up and puts it down. Long inventories draw only the rows in view.
 */
export function SlotGrid({
  items,
  columns,
  capacity,
  selected,
  onSelect,
  onPress,
  onMove,
  label,
}: {
  items: readonly SlotView[]
  columns: number
  capacity?: number
  selected?: string
  onSelect: (id: string) => void
  onPress?: (id: string) => void
  onMove?: (id: string, before: string | null) => void
  label: string
}) {
  const ui = useUi()
  const [ref, view] = useViewport()
  const [lifted, setLifted] = useState<string | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const ghost = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number; id: string; pointer: number } | null>(null)
  const total = Math.max(items.length, capacity ?? 0)
  const rows = Math.ceil(total / columns)
  const gap = 10 * ui.size.value.unit
  const cell = view.width > 0 ? (view.width - gap * (columns - 1)) / columns + gap : 100
  const from = Math.max(0, Math.floor(view.top / cell) - 2)
  const to = view.height > 0 ? Math.min(rows, Math.ceil((view.top + view.height) / cell) + 2) : Math.min(rows, 12)

  const drop = (index: number) => {
    if (lifted && onMove) {
      const before = items[index]?.id ?? null
      if (before !== lifted) {
        onMove(lifted, before)
        ui.sound('select')
      }
    }
    setLifted(null)
    setOver(null)
  }
  const lift = useAction(
    'ui.extra',
    () => {
      const el = ui.nav?.current
      const index = Number(el?.dataset.index ?? -1)
      if (index < 0) return
      if (lifted) drop(index)
      else if (items[index]) {
        setLifted(items[index].id)
        ui.sound('focus')
      }
    },
    !!onMove,
  )

  const moving = useRef(false)
  useEffect(() => {
    if (!onMove) return
    const move = (e: PointerEvent) => {
      const s = start.current
      if (!s || e.pointerId !== s.pointer) return
      if (!moving.current && hypot(e.clientX - s.x, e.clientY - s.y) > 8) {
        moving.current = true
        setLifted(s.id)
      }
      if (!moving.current) return
      if (ghost.current) ghost.current.style.transform = `translate(${e.clientX}px,${e.clientY}px) translate(-50%,-50%)`
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-index]')
      setOver(el && ref.current?.contains(el) ? Number(el.dataset.index) : null)
    }
    const up = () => {
      if (moving.current) {
        moving.current = false
        setOver((o) => {
          if (o !== null) queueMicrotask(() => drop(o))
          else setLifted(null)
          return o
        })
      }
      start.current = null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  })

  const carried = lifted ? items.find((i) => i.id === lifted) : null
  return (
    <div
      class="scroll"
      data-nav-group
      ref={(el) => {
        ref.current = el
        lift.current = el
      }}
    >
      <div style={`height:${rows * cell}px;position:relative`}>
        <Group class="slots" label={label} style={`--columns:${columns};position:absolute;inset-inline:0;top:${from * cell}px`}>
          {Array.from({ length: Math.min(total, to * columns) - from * columns }, (_, k) => {
            const index = from * columns + k
            const it = items[index] ?? null
            return (
              <Slot
                key={it?.id ?? `empty-${index}`}
                index={index}
                navId={it ? `slot-${it.id}` : `slot-empty-${index}`}
                item={it}
                current={!!it && it.id === selected}
                lifted={!!it && it.id === lifted}
                over={over === index && !!lifted}
                onFocus={() => it && onSelect(it.id)}
                onPress={() => {
                  if (moving.current) return
                  if (lifted) drop(index)
                  else if (it) onPress?.(it.id)
                }}
                drag={
                  it && onMove
                    ? (e) =>
                        e.pointerType === 'mouse' &&
                        e.button === 0 &&
                        (start.current = { x: e.clientX, y: e.clientY, id: it.id, pointer: e.pointerId })
                    : undefined
                }
              />
            )
          })}
        </Group>
      </div>
      {carried && moving.current && (
        <div class="slot slot-ghost" ref={ghost}>
          <Icon name={carried.icon} />
        </div>
      )}
    </div>
  )
}

sheet(
  'radial',
  `
  .radial { position: relative; width: 560u; height: 560u; }
  .radial-item { position: absolute; left: 50%; top: 50%; width: 108u; height: 108u; margin: -54u; display: grid; place-items: center; border-radius: 50%; transform: translate(var(--x), var(--y)); transition: scale var(--quick) var(--ease), opacity var(--quick); }
  .radial-item .icon { width: 56%; height: 56%; }
  .radial-item[data-on] { scale: 1.18; }
  .radial-hub { position: absolute; inset: 27%; display: grid; place-content: center; text-align: center; }
`,
)

/**
 * A wheel of choices. The mouse, right stick, or arrow keys point at one, and
 * letting go picks it.
 */
export function Radial<T extends { id: string; icon: string; label: string; dim?: boolean }>({
  items,
  value,
  onChange,
  hub,
  radius = 212,
}: {
  items: readonly T[]
  value: number
  onChange: (index: number) => void
  hub: ComponentChildren
  radius?: number
}) {
  const ui = useUi()
  const root = useRef<HTMLDivElement>(null)
  const aim = useRef({ x: 0, y: 0 })
  const pick = (x: number, y: number) => {
    const turn = (Math.atan2(y, x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2)
    const i = Math.round((turn / (Math.PI * 2)) * items.length) % items.length
    if (i !== value) {
      ui.sound('focus')
      onChange(i)
    }
  }
  useFrame(() => {
    const { right, left } = readSticks()
    const s = hypot(right.x, right.y) > 0.3 ? right : left
    if (hypot(s.x, s.y) > 0.3) pick(s.x, s.y)
  })
  useEffect(() => {
    // The pointer is locked during play, so movement adds up into a direction instead of a position.
    const move = (e: PointerEvent) => {
      if (document.pointerLockElement) {
        const a = aim.current
        a.x += e.movementX
        a.y += e.movementY
        const len = hypot(a.x, a.y)
        if (len > 90) {
          a.x *= 90 / len
          a.y *= 90 / len
        }
        if (len > 24) pick(a.x, a.y)
        return
      }
      const r = root.current?.getBoundingClientRect()
      if (!r) return
      const x = e.clientX - (r.left + r.width / 2)
      const y = e.clientY - (r.top + r.height / 2)
      if (hypot(x, y) > r.width * 0.12) pick(x, y)
    }
    window.addEventListener('pointermove', move)
    return () => window.removeEventListener('pointermove', move)
  })
  return (
    <div class="radial" ref={root} role="listbox" aria-label={ui.t('hud.wheel')}>
      {items.map((it, i) => {
        const a = (i / items.length) * Math.PI * 2 - Math.PI / 2
        return (
          <div
            key={it.id}
            class="radial-item"
            role="option"
            tabIndex={-1}
            aria-selected={i === value}
            aria-label={it.label}
            data-on={i === value ? '' : undefined}
            style={`--x:calc(${(Math.cos(a) * radius).toFixed(1)} * var(--u));--y:calc(${(Math.sin(a) * radius).toFixed(1)} * var(--u));${it.dim ? 'opacity:0.5' : ''}`}
          >
            <Icon name={it.icon} />
          </div>
        )
      })}
      <div class="radial-hub">{hub}</div>
    </div>
  )
}

/** Turn one long list into groups, keeping the order things first appear in. */
export function useGroups<T>(items: readonly T[], by: (t: T) => string): [string, T[]][] {
  return useMemo(() => {
    const m = new Map<string, T[]>()
    for (const i of items) {
      const k = by(i)
      const g = m.get(k)
      if (g) g.push(i)
      else m.set(k, [i])
    }
    return [...m]
  }, [items])
}

export type { Dir }
