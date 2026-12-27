import { useSignalEffect } from '@preact/signals'
import { useRef } from 'preact/hooks'
import { useUi } from '../context.tsx'
import { typeUnit } from '../sheet.ts'
import { Abilities, Wheel } from './abilities.tsx'
import { Combo, Danger, Prompt, Reticle } from './center.tsx'
import { Minimap } from './minimap.tsx'
import { Hint, Toasts } from './notes.tsx'
import { Area, Boss, Compass, Objectives } from './top.tsx'
import { Vitals } from './vitals.tsx'
import { DamageNumbers, LockOn, Plates, Waypoints } from './world.tsx'

export { Subtitles } from './notes.tsx'

/** Everything drawn over the world during play. Each part reads its own signals, so nothing redraws unless it changed. */
export function HudLayer() {
  const ui = useUi()
  const { hud } = ui
  const root = useRef<HTMLDivElement>(null)
  useSignalEffect(() => {
    const el = root.current
    if (!el) return
    const unit = ui.playUnit.value
    const scale = ui.settings.num('accessibility.hudScale')
    el.style.setProperty('--u', `${(unit * scale).toFixed(4)}px`)
    el.style.setProperty('--t', `${(typeUnit(unit) * scale * ui.settings.num('accessibility.textSize')).toFixed(4)}px`)
    el.style.setProperty('--hud-shade', String(ui.settings.num('accessibility.hudShade')))
    el.toggleAttribute('data-wheel', hud.wheel.value)
    // Thumbs don't trade places with the language, so with touch controls the HUD keeps its sides and only its text turns.
    if (ui.locale.rtl && ui.touching.value) el.dir = 'ltr'
    else el.removeAttribute('dir')
    el.toggleAttribute('data-hidden', !hud.shown.value || !ui.screens.hudVisible.value)
  })
  return (
    <div class="hud" ref={root}>
      <div class="hud-shade" />
      <Danger />
      <div class="in-world over-world">
        <Waypoints />
        <Plates />
        <LockOn />
      </div>
      <DamageNumbers />
      <Reticle />
      <Compass />
      <Boss />
      <div class="aside">
        <Minimap />
        <Objectives />
      </div>
      <Combo />
      <Prompt />
      <Toasts />
      <Hint />
      <Vitals />
      <Abilities />
      <Area />
      <Wheel />
    </div>
  )
}
