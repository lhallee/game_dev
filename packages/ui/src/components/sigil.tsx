import { useMemo } from 'preact/hooks'
import { sheet } from '../sheet.ts'
import { sigil } from '../theme/ornament.ts'

sheet(
  'sigil-draw',
  `
  .sigil[data-draw] path[pathLength] { animation: gf-draw 1.6s calc(var(--i) * 0.16s) cubic-bezier(0.5, 0, 0.2, 1) both; }
  .sigil[data-draw] .sigil-fill { animation: gf-enter 0.8s 1.5s both; }
  .sigil[data-progress] path[pathLength] { stroke-dashoffset: calc(1 - clamp(0, var(--p, 0) * var(--n) - var(--i), 1)); transition: stroke-dashoffset 0.3s; }
  .sigil[data-progress] .sigil-fill { opacity: clamp(0, (var(--p, 0) - 0.9) * 10, 1); transition: opacity 0.3s; }
`,
)

/**
 * A seal made from a seed: the same word always gives the same seal, so a
 * chapter, spell, or faction can have its own. It can draw itself in once, or
 * follow `--p` (0..1) set on it or a parent.
 */
export function Seal({
  seed,
  draw,
  progress,
  points,
  class: cls = '',
}: {
  seed: string
  draw?: boolean
  progress?: boolean
  points?: number
  class?: string
}) {
  const s = useMemo(() => sigil(seed, points ? { points } : {}), [seed, points])
  return (
    <svg
      class={`sigil ${cls}`}
      viewBox="0 0 200 200"
      aria-hidden="true"
      data-draw={draw ? '' : undefined}
      data-progress={progress ? '' : undefined}
      style={`--n:${s.strokes.length}`}
    >
      {s.strokes.map((d, i) => (
        <path key={d.slice(0, 24) + i} d={d} pathLength={1} style={`--i:${i}`} />
      ))}
      <path class="sigil-fill" d={s.fills.join('')} />
    </svg>
  )
}
