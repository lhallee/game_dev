import { useSignalEffect } from '@preact/signals'
import { useMemo } from 'preact/hooks'
import { useUi } from '../context.tsx'
import type { UiService } from '../service.ts'
import { sheet } from '../sheet.ts'
import type { Theme } from '../theme/theme.ts'
import { Cartographer } from './cartographer.ts'

const cache = new WeakMap<object, Map<Theme, Cartographer>>()

/** One cartographer per terrain and theme, shared by the map screen and the minimap. */
export function cartographerFor(ui: UiService): Cartographer | null {
  const terrain = ui.map.terrain.value
  if (!terrain) return null
  let byTheme = cache.get(terrain)
  if (!byTheme) cache.set(terrain, (byTheme = new Map()))
  const theme = ui.theme.value
  let c = byTheme.get(theme)
  if (!c) byTheme.set(theme, (c = new Cartographer(terrain, theme.map)))
  return c
}

export function useCartographer(): Cartographer | null {
  const ui = useUi()
  const c = cartographerFor(ui)
  useSignalEffect(() => {
    const now = cartographerFor(ui)
    if (!now) return
    now.explored = ui.map.explored.value
    now.exploredVersion = ui.map.exploredVersion.value
    now.dirty = true
  })
  return c
}

sheet(
  'rose',
  `
  .rose { display: block; overflow: visible; }
  .rose .dark { fill: var(--rose-ink, var(--ink)); }
  .rose .light { fill: var(--rose-paper, var(--surface)); }
  .rose .edge { fill: none; stroke: var(--rose-ink, var(--ink)); stroke-width: 1.1; stroke-linejoin: round; }
  .rose .fine { fill: none; stroke: var(--rose-ink, var(--ink)); stroke-width: 0.7; }
  .rose .north { fill: var(--rose-accent, var(--accent-ink)); }
  .rose text { fill: var(--rose-ink, var(--ink)); font: var(--weight-heading) 17px var(--font-heading); text-anchor: middle; }
`,
)

/** The star that shows which way is north. Each point is split into a lit and a shaded half. */
export function CompassRose({ class: cls = '' }: { class?: string }) {
  const { t } = useUi()
  const { half, ring } = useMemo(() => {
    const p = (r: number, deg: number) => {
      const a = ((deg - 90) * Math.PI) / 180
      return `${(100 + Math.cos(a) * r).toFixed(1)} ${(100 + Math.sin(a) * r).toFixed(1)}`
    }
    const half = (deg: number, r: number, waist: number, side: 1 | -1) => `M100 100L${p(r, deg)}L${p(waist, deg + 45 * side)}Z`
    let ring = ''
    for (let a = 0; a < 360; a += 7.5) ring += `M${p(55, a)}L${p(a % 15 ? 57.5 : 60, a)}`
    return { half, ring }
  }, [])
  const minor = [45, 135, 225, 315]
  const major = [0, 90, 180, 270]
  return (
    <svg class={`rose ${cls}`} viewBox="0 0 200 200" aria-hidden="true">
      <circle class="edge" cx="100" cy="100" r="60" />
      <circle class="fine" cx="100" cy="100" r="55" />
      <path class="fine" d={ring} />
      {minor.map((a) => (
        <g key={a}>
          <path class="light" d={half(a, 52, 15, -1)} />
          <path class="dark" d={half(a, 52, 15, 1)} />
          <path class="edge" d={half(a, 52, 15, -1) + half(a, 52, 15, 1)} />
        </g>
      ))}
      {major.map((a) => (
        <g key={a}>
          <path class="light" d={half(a, 80, 17, -1)} />
          <path class={a === 0 ? 'north' : 'dark'} d={half(a, 80, 17, 1)} />
          <path class="edge" d={half(a, 80, 17, -1) + half(a, 80, 17, 1)} />
        </g>
      ))}
      <circle class="light" cx="100" cy="100" r="5" />
      <circle class="edge" cx="100" cy="100" r="5" />
      <text x="100" y="15">
        {t('hud.north')}
      </text>
    </svg>
  )
}
