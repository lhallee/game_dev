import { hypot } from '@gf/core'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Button, Group, Icon, Leaf, Rich, SectionHead, Spread, Tabs, useFrame, useUi } from '../components/index.tsx'
import { Stats } from '../components/item.tsx'
import { readSticks } from '../input/pads.ts'
import type { SkillNode } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { FieldPage } from './field.tsx'

const STEP = 172
/** Width of a skill, in layout units, as styled above. */
const NODE = 84

sheet(
  'skills',
  `
  .leaf.leaf-tree { padding: 0; overflow: hidden; }
  .tree { position: absolute; inset: 0; overflow: hidden; cursor: grab; touch-action: none; }
  .tree:active { cursor: grabbing; }
  .tree-world { position: absolute; left: 50%; top: 50%; width: 0; height: 0; transform-origin: 0 0; }
  .tree-lines { position: absolute; overflow: visible; fill: none; stroke: var(--line); stroke-width: 3; width: 1px; height: 1px; }
  .tree-lines path[data-on] { stroke: var(--accent-ink); stroke-width: 4.5; }
  .tree-lines path[data-near] { stroke: var(--ink-soft); stroke-dasharray: 2 9; stroke-linecap: round; }
  .node { position: absolute; isolation: isolate; display: grid; place-items: center; width: 84u; height: 84u; margin: -42u; color: var(--ink-soft); transition: scale var(--quick) var(--ease), color var(--quick); }
  .node::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: var(--surface); border: 2.5u solid var(--line); }
  .node .icon { width: 44u; height: 44u; }
  .node[data-major] { width: 122u; height: 122u; margin: -61u; }
  .node[data-major] .icon { width: 64u; height: 64u; }
  .node[data-state="locked"] .icon { opacity: 0.45; }
  .node[data-state="available"] { color: var(--ink); }
  .node[data-state="available"]::before { border-color: var(--ink); }
  .node[data-state="owned"] { color: var(--on-accent); }
  .node[data-state="owned"]::before { background: var(--accent); border-color: var(--accent); }
  .node:focus { scale: 1.14; z-index: 2; }
  .node:focus::before { box-shadow: 0 0 0 5u var(--surface), 0 0 0 9u var(--accent); }
  .node-rank { position: absolute; inset-block-end: -13u; inset-inline-start: 50%; translate: -50% 0; padding: 1u 9u; background: var(--surface); color: var(--ink); font-size: var(--size-small); line-height: 1.2; border: 1.5u solid var(--line); }
  .node-burst { position: absolute; inset: -14u; border: 4u solid var(--accent); border-radius: 50%; pointer-events: none; animation: gf-burst 0.7s var(--ease) forwards; }
  @keyframes gf-burst { from { transform: scale(0.6); opacity: 1; } to { transform: scale(2); opacity: 0; } }
  .tree-tabs { position: absolute; z-index: 3; inset-block-start: 40u; inset-inline-start: 48u; }
  /* The tree slides under its tabs and its points, which keep quiet ground behind them. */
  .tree-tabs, .tree-points { --ground: color-mix(in srgb, var(--tree-ground, var(--surface)) 82%, transparent); background: var(--ground); box-shadow: 0 0 22u 14u var(--ground); }
  .tree-points { position: absolute; z-index: 3; inset-block-end: 40u; inset-inline-start: 48u; display: flex; align-items: baseline; gap: 12u; }
  .tree-points b { font: var(--weight-display) calc(64 * var(--t))/1 var(--font-display); }
  &[data-size="compact"] .tree-tabs { inset-block-start: 18u; inset-inline-start: 20u; }
  &[data-size="compact"] .tree-points { inset-block-end: 16u; inset-inline-start: 24u; }
  &[data-size="compact"] .tree-points b { font-size: calc(40 * var(--t)); }
`,
)

/** Position, size, and motion of a surface the player can drag and zoom. Moves its element directly, without redrawing. */
export function usePan(o: { min: number; max: number; start: number }) {
  const ui = useUi()
  const view = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const at = useRef({ x: 0, y: 0, z: o.start, tx: 0, ty: 0, tz: o.start })
  const paint = () => {
    const s = at.current
    if (world.current) world.current.style.transform = `translate(${s.x.toFixed(2)}px,${s.y.toFixed(2)}px) scale(${s.z.toFixed(4)})`
  }
  const zoomBy = (k: number, px = 0, py = 0) => {
    const s = at.current
    const z = Math.max(o.min, Math.min(o.max, s.tz * k))
    // Keep the point under the cursor where it is.
    const r = z / s.tz
    s.tx = px - (px - s.tx) * r
    s.ty = py - (py - s.ty) * r
    s.tz = z
  }
  useFrame((dt) => {
    const s = at.current
    const { right, zoom } = readSticks()
    const unit = ui.size.peek().unit
    const stick = hypot(right.x, right.y) > 0 ? right : null
    if (stick) {
      s.tx -= stick.x * 1300 * unit * dt
      s.ty -= stick.y * 1300 * unit * dt
    }
    if (zoom) zoomBy(Math.exp(zoom * 1.6 * dt))
    const k = ui.instant ? 1 : 1 - Math.exp(-14 * dt)
    if (Math.abs(s.x - s.tx) + Math.abs(s.y - s.ty) < 0.05 && Math.abs(s.z - s.tz) < 1e-4) return
    s.x += (s.tx - s.x) * k
    s.y += (s.ty - s.y) * k
    s.z += (s.tz - s.z) * k
    paint()
  })
  useLayoutEffect(paint, [])
  useEffect(() => {
    const el = view.current
    if (!el) return
    const down = new Map<number, { x: number; y: number }>()
    let moved = 0
    const start = (e: PointerEvent) => {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY })
      moved = 0
    }
    const move = (e: PointerEvent) => {
      const p = down.get(e.pointerId)
      if (!p) return
      const s = at.current
      const others = [...down].filter(([id]) => id !== e.pointerId).map(([, q]) => q)
      if (others.length) {
        // Two fingers: spread to zoom.
        const q = others[0]
        const r = el.getBoundingClientRect()
        const before = hypot(p.x - q.x, p.y - q.y)
        const after = hypot(e.clientX - q.x, e.clientY - q.y)
        if (before > 0) zoomBy(after / before, (e.clientX + q.x) / 2 - r.left - r.width / 2, (e.clientY + q.y) / 2 - r.top - r.height / 2)
      }
      const share = others.length ? 0.5 : 1
      s.tx += (e.clientX - p.x) * share
      s.ty += (e.clientY - p.y) * share
      moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y)
      down.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (moved > 6) {
        s.x = s.tx
        s.y = s.ty
        paint()
      }
    }
    const end = (e: PointerEvent) => down.delete(e.pointerId)
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomBy(Math.exp(-e.deltaY * 0.0014), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
    }
    // Letting go after a drag isn't a click.
    const click = (e: MouseEvent) => {
      if (moved > 6) {
        e.stopPropagation()
        e.preventDefault()
      }
    }
    el.addEventListener('pointerdown', start)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('click', click, true)
    return () => {
      el.removeEventListener('pointerdown', start)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('click', click, true)
    }
  }, [])
  const jump = (x: number, y: number, z = at.current.tz) => Object.assign(at.current, { x, y, z, tx: x, ty: y, tz: z })
  return { view, world, at, zoomBy, jump, paint }
}

/** A branch between two skills. It leaves and arrives straight, so crossings stay readable. */
const branch = (a: SkillNode, b: SkillNode, k: number) => {
  const [ax, ay, bx, by] = [a.x * k, a.y * k, b.x * k, b.y * k]
  const lift = (by - ay) * 0.5
  return `M${ax} ${ay}C${ax} ${ay + lift} ${bx} ${by - lift} ${bx} ${by}`
}

export function SkillsScreen() {
  const ui = useUi()
  const { t } = ui
  const m = ui.menus.skills
  const [tree, setTree] = useState(m.trees.value[0]?.id)
  const now = m.trees.value.find((x) => x.id === tree) ?? m.trees.value[0]
  const nodes = now?.nodes ?? []
  const [shown, setShown] = useState<string | undefined>(nodes.find((n) => n.state === 'available')?.id ?? nodes[0]?.id)
  const node = nodes.find((n) => n.id === shown) ?? nodes[0]
  const [burst, setBurst] = useState<string | null>(null)
  const unit = ui.size.value.unit
  const k = STEP * unit
  const pan = usePan({ min: 0.5, max: 1.8, start: 1 })
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  // Fit the tree when it opens or changes.
  // Only when the tree or the screen changes, not on every unlock
  useLayoutEffect(() => {
    const el = pan.view.current
    if (!el || !nodes.length) return
    const xs = nodes.map((n) => n.x)
    const ys = nodes.map((n) => n.y)
    const w = (Math.max(...xs) - Math.min(...xs) + 1.6) * k
    const h = (Math.max(...ys) - Math.min(...ys) + 1.8) * k
    // On a small screen the whole tree would be too small to press, so it opens closer in, on the skill that matters.
    const readable = Math.min(1.1, 40 / (NODE * unit))
    // The tree's tabs lie over its top edge.
    const top = m.trees.value.length > 1 ? 64 * unit : 0
    const roomY = (el.clientHeight || h) - top
    const fits = Math.min(1.15, (el.clientWidth || w) / w, roomY / h)
    const z = Math.max(0.5, readable, fits)
    const middle = (all: number[], here: number, room: number) => {
      const [lo, hi] = [Math.min(...all), Math.max(...all)]
      const half = Math.max(0, ((hi - lo + 1.6) * k * z - room) / 2 / (k * z))
      return Math.min((lo + hi) / 2 + half, Math.max((lo + hi) / 2 - half, here))
    }
    const start = nodes.find((n) => n.id === shown) ?? nodes[0]
    pan.jump(-middle(xs, start.x, el.clientWidth || w) * k * z, -middle(ys, start.y, roomY) * k * z + top / 2, z)
    pan.paint()
  }, [tree, unit])

  // Bring a focused skill into view when keys or a pad reach it.
  const follow = (n: SkillNode) => {
    setShown(n.id)
    const el = pan.view.current
    if (!el || ui.device.peek() === 'touch') return
    const s = pan.at.current
    const limitX = el.clientWidth / 2 - 110 * unit
    const limitY = el.clientHeight / 2 - 110 * unit
    const px = n.x * k * s.tz + s.tx
    const py = n.y * k * s.tz + s.ty
    s.tx -= Math.max(0, px - limitX) + Math.min(0, px + limitX)
    s.ty -= Math.max(0, py - limitY) + Math.min(0, py + limitY)
  }
  const can = !!node && node.state !== 'locked' && node.rank < node.maxRank && node.cost <= m.points.value
  const unlock = () => {
    if (!node || !can) return ui.sound('error')
    m.actions.unlock(node.id)
    ui.sound('unlock')
    setBurst(node.id)
  }
  const refund = async () => {
    if (await ui.confirm({ title: 'skills.refundTitle', text: 'skills.refundText', confirm: 'skills.refund' })) m.actions.refund()
  }
  const missing = node?.requires.filter((r) => (byId.get(r)?.rank ?? 0) === 0).map((r) => t(byId.get(r)?.name ?? r)) ?? []
  return (
    <FieldPage
      id="skills"
      legend={[
        { action: 'ui.confirm', label: t(node && node.rank > 0 && node.maxRank > 1 ? 'skills.improve' : 'skills.unlock'), onPress: unlock },
        { action: 'ui.alt', label: t('skills.refund'), onPress: refund },
      ]}
    >
      <Spread ratio="stage">
        <Leaf side="a" class="leaf-tree">
          <div class="tree" ref={pan.view}>
            <Group class="tree-world" ref={pan.world} label={now && t(now.name)}>
              <svg class="tree-lines" aria-hidden="true">
                {nodes.flatMap((n) =>
                  n.requires.map((r) => {
                    const from = byId.get(r)
                    if (!from) return null
                    const on = n.rank > 0 && from.rank > 0
                    return (
                      <path
                        key={`${r}-${n.id}`}
                        d={branch(from, n, k)}
                        data-on={on ? '' : undefined}
                        data-near={!on && from.rank > 0 ? '' : undefined}
                        pathLength={on && burst === n.id ? 1 : undefined}
                        style={on && burst === n.id ? 'stroke-dasharray:1;animation:gf-draw .5s var(--ease) both' : undefined}
                      />
                    )
                  }),
                )}
              </svg>
              {nodes.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  class="node"
                  data-nav-id={`node-${n.id}`}
                  data-nav-default={n.id === shown ? '' : undefined}
                  data-state={n.state}
                  data-major={n.major ? '' : undefined}
                  aria-label={`${t(n.name)}, ${t(n.state === 'owned' ? 'skills.owned' : n.state === 'locked' ? 'hud.locked' : 'skills.unlock')}`}
                  style={`left:${(n.x * k).toFixed(1)}px;top:${(n.y * k).toFixed(1)}px`}
                  onFocus={() => follow(n)}
                  onClick={unlock}
                >
                  <Icon name={n.icon} />
                  {n.maxRank > 1 && (
                    <span class="node-rank num">
                      {n.rank}/{n.maxRank}
                    </span>
                  )}
                  {burst === n.id && <span class="node-burst" key={n.rank} onAnimationEnd={() => setBurst(null)} />}
                </button>
              ))}
            </Group>
          </div>
          {m.trees.value.length > 1 && (
            <div class="tree-tabs">
              <Tabs
                keys="sub"
                label={t('field.skills')}
                value={now?.id ?? ''}
                onChange={setTree}
                items={m.trees.value.map((x) => ({ id: x.id, label: t(x.name), icon: x.icon }))}
              />
            </div>
          )}
          <p class="tree-points">
            <b>{ui.locale.number(m.points.value)}</b>
            <span class="label soft">{t('skills.points', { count: m.points.value }).replace(/^[\d\s]+/, '')}</span>
          </p>
        </Leaf>
        <Leaf side="b">
          {node && (
            <div class="scroll">
              <div class="detail">
                <header class="detail-head">
                  <span class="medallion">
                    <Icon name={node.icon} />
                  </span>
                  <div>
                    <h2 class="h2">{t(node.name)}</h2>
                    <p class="label soft">
                      {node.maxRank > 1
                        ? t('skills.rank', { n: node.rank, total: node.maxRank })
                        : node.state === 'owned'
                          ? t('skills.owned')
                          : t('skills.cost', { count: node.cost })}
                    </p>
                  </div>
                </header>
                <p>
                  <Rich text={t(node.text)} />
                </p>
                {node.stats && (
                  <>
                    <SectionHead>{t('character.next')}</SectionHead>
                    <Stats lines={node.stats.map((s) => ({ ...s, show: s.show ?? 'signed' }))} />
                  </>
                )}
                {missing.length > 0 && (
                  <p class="locked-note">
                    <Icon name="lock" />
                    {t('skills.locked', { names: missing.join(', ') })}
                  </p>
                )}
              </div>
            </div>
          )}
          {node && node.rank < node.maxRank && node.state !== 'locked' && (
            <div class="actions">
              <Button primary navId="unlock" disabled={!can} onPress={unlock} sound={null}>
                {t(node.rank ? 'skills.improve' : 'skills.unlock')}
              </Button>
              <span class="label soft">{can ? t('skills.cost', { count: node.cost }) : t('skills.poor')}</span>
            </div>
          )}
        </Leaf>
      </Spread>
    </FieldPage>
  )
}
