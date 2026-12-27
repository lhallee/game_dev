import { useComputed } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { Glyph, Icon } from '../components/atoms.tsx'
import { Radial } from '../components/collections.tsx'
import { useUi } from '../context.tsx'
import type { AbilitySlot } from '../models/index.ts'
import { sheet } from '../sheet.ts'
import { flash, usePresence, useWrite } from './presence.ts'

sheet(
  'hud-abilities',
  `
  .abilities { inset-block-end: var(--bottom); inset-inline-end: var(--right); display: flex; align-items: flex-end; gap: 16u; }
  .ability { position: relative; display: grid; justify-items: center; gap: 10u; font-size: calc(23 * var(--t)); }
  .ability-face { position: relative; isolation: isolate; display: grid; place-items: center; width: 82u; height: 82u; color: var(--world); }
  .ability-face::before { content: ''; position: absolute; inset: 0; z-index: -2; border-radius: 50%; background: color-mix(in srgb, var(--el, var(--world-shade)) 30%, var(--world-shade)); opacity: 0.9; }
  .ability-face .icon { width: 54%; height: 54%; color: var(--glow, var(--world)); }
  .ability[data-major] .ability-face { width: 112u; height: 112u; }
  /* What's left of the cooldown, as a dark wedge that runs out clockwise. */
  .ability-wait { position: absolute; inset: 0; border-radius: 50%; background: conic-gradient(transparent calc((1 - var(--cd, 0)) * 1turn), color-mix(in srgb, var(--world-shade) 78%, transparent) 0); }
  .ability-time { position: absolute; inset: 0; display: grid; place-items: center; font-size: calc(32 * var(--t)); line-height: 1; }
  .ability[data-waiting] .icon { opacity: 0.45; }
  .ability[data-poor] .ability-face .icon { color: var(--world-soft); opacity: 0.5; }
  .ability[data-poor] .ability-face::after { content: ''; position: absolute; inset: 6u; border-radius: 50%; border: 3u dashed color-mix(in srgb, var(--mana) 70%, #fff); }
  .ability[data-active] .ability-face, .ability[data-selected] .ability-face { filter: drop-shadow(0 0 12u var(--glow, var(--glow-gold))); }
  .ability-charges { position: absolute; inset-block-start: -13u; display: flex; gap: 5u; }
  .ability-charges i { width: 10u; height: 10u; border-radius: 50%; border: 2u solid var(--world); box-shadow: 0 0 3u var(--world-shade); }
  .ability-charges i[data-on] { background: var(--world); }
  &[data-size="compact"] .ability-face { width: 64u; height: 64u; }
  &[data-size="compact"] .ability[data-major] .ability-face { width: 84u; height: 84u; }
  &[data-size="compact"] .abilities { gap: 10u; }

  .wheel { position: absolute; inset: 0; display: grid; place-items: center; background: radial-gradient(circle at 50% 50%, color-mix(in srgb, var(--world-shade) 78%, transparent) 260u, color-mix(in srgb, var(--world-shade) 34%, transparent)); animation: gf-enter 0.12s both; }
  .wheel .radial-item { color: var(--world); }
  .wheel .radial-item::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: color-mix(in srgb, var(--world-shade) 80%, transparent); }
  .wheel .radial-item[data-on] { color: var(--on-accent); }
  .wheel .radial-item[data-on]::before { background: var(--accent); }
  .wheel .radial-hub { gap: 6u; }
`,
)

/** The parts of a slot that change what is drawn, as opposed to how far along it is. */
const shapeOf = (a: AbilitySlot, selected: boolean) =>
  [
    a.id,
    a.icon,
    a.element ?? '',
    a.action,
    a.charges ?? '',
    a.maxCharges ?? '',
    a.poor ? 1 : '',
    a.active ? 1 : '',
    a.empty ? 1 : '',
    a.major ? 1 : '',
    selected ? 1 : '',
  ].join('|')

export function AbilityFace({ index }: { index: number }) {
  const ui = useUi()
  const { hud } = ui
  const root = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const was = useRef(0)
  const shape = useComputed(() => {
    const a = hud.abilities.value[index]
    return a ? shapeOf(a, false) : ''
  })
  shape.value
  const a = hud.abilities.peek()[index]
  useWrite(() => {
    const now = hud.abilities.value[index]
    const el = root.current
    if (!now || !el) return
    const left = now.cooldownMax > 0 ? Math.max(0, Math.min(1, now.cooldown / now.cooldownMax)) : 0
    el.style.setProperty('--cd', left.toFixed(3))
    el.parentElement?.toggleAttribute('data-waiting', left > 0 && !now.charges)
    const text = now.cooldown <= 0 || now.charges ? '' : ui.locale.number(now.cooldown, now.cooldown < 1 ? 1 : 0)
    if (time.current && time.current.textContent !== text) time.current.textContent = text
    if (was.current > 0 && left === 0)
      flash(
        el,
        [
          { scale: '1.22', filter: 'brightness(2.2)' },
          { scale: '1', filter: 'none' },
        ],
        320,
      )
    was.current = left
  })
  if (!a) return null
  return (
    <div class="ability-face" ref={root}>
      {!a.empty && <Icon name={a.icon} />}
      <i class="ability-wait" />
      <span class="ability-time num" ref={time} aria-hidden="true" />
      {a.maxCharges && a.maxCharges > 1 ? (
        <span class="ability-charges">
          {Array.from({ length: a.maxCharges }, (_, i) => (
            // Charges are all alike
            <i key={i} data-on={i < (a.charges ?? 0) ? '' : undefined} />
          ))}
        </span>
      ) : null}
    </div>
  )
}

/** The ability slots, redrawn when one changes shape but not while cooldowns run. */
export function useAbilities(): readonly AbilitySlot[] {
  const { hud } = useUi()
  const shape = useComputed(() => hud.abilities.value.map((a, i) => shapeOf(a, i === hud.selected.value)).join('\n'))
  shape.value
  return hud.abilities.peek()
}

export function Abilities() {
  const ui = useUi()
  const { hud } = ui
  const ref = usePresence(() => hud.combat.peek() || hud.abilities.peek().some((a) => a.cooldown > 0 || a.active), 3)
  const list = useAbilities()
  const selected = hud.selected.peek()
  return (
    <div class="hud-part abilities over-world" ref={ref}>
      {list.map((a, i) => (
        <div
          key={a.id}
          class="ability"
          role="img"
          aria-label={ui.t(a.name)}
          data-selected={i === selected && !a.major ? '' : undefined}
          data-active={a.active ? '' : undefined}
          data-poor={a.poor ? '' : undefined}
          data-major={a.major ? '' : undefined}
          style={a.element ? `--el:var(--el-${a.element})` : undefined}
        >
          <AbilityFace index={i} />
          <Glyph action={a.action} />
        </div>
      ))}
    </div>
  )
}

/** Hold to open, point at a spell, let go to choose it. The game slows time while `hud.wheel` is true. */
export function Wheel() {
  const ui = useUi()
  const { hud } = ui
  if (!hud.wheel.value) return null
  const spells = hud.abilities.value.map((a, index) => ({ ...a, index })).filter((a) => !a.empty && !a.major && a.element)
  const at = Math.max(
    0,
    spells.findIndex((s) => s.index === hud.selected.value),
  )
  const now = spells[at]
  return (
    <div class="wheel over-world">
      <Radial
        items={spells.map((s) => ({ id: s.id, icon: s.icon, label: ui.t(s.name), dim: s.cooldown > 0 || s.poor }))}
        value={at}
        onChange={(i) => {
          hud.selected.value = spells[i].index
        }}
        hub={
          now && (
            <>
              <b class="h3">{ui.t(now.name)}</b>
              {now.element && <span class="label">{ui.t(`element.${now.element}`)}</span>}
            </>
          )
        }
      />
    </div>
  )
}
