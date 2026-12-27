import type { MapLine, MapModel } from '../models/map.ts'
import { alpha, mixColor, type Pt } from '../theme/ornament.ts'
import type { MapView } from './cartographer.ts'
import type { MapStyle } from './style.ts'

/** A smooth curve through every point. */
function curve(g: CanvasRenderingContext2D, p: readonly Pt[]) {
  g.moveTo(p[0][0], p[0][1])
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)]
    const b = p[i]
    const c = p[i + 1]
    const d = p[Math.min(p.length - 1, i + 2)]
    g.bezierCurveTo(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1])
  }
}

const order: Record<MapLine['kind'], number> = { river: 0, border: 1, trail: 2, road: 3, route: 4 }

/** Rivers, roads, borders, the grid, and the player's journey, over the land. */
export function drawOverlay(
  g: CanvasRenderingContext2D,
  v: MapView,
  style: MapStyle,
  m: { lines: readonly MapLine[]; route: MapModel['route']['value'] },
) {
  const k = v.dense
  const at = (p: { x: number; z: number }): Pt => [(p.x - v.x) * v.scale + v.width / 2, (p.z - v.z) * v.scale + v.height / 2]
  g.lineCap = 'round'
  g.lineJoin = 'round'
  if (style.hand === 'survey') grid(g, v, style)
  // Lines thin out as the map zooms away, but never vanish.
  const zoom = Math.max(0.55, Math.min(1.25, (v.scale / k) * 2.2))
  const pass = (p: readonly Pt[], color: string, width: number, dash: number[] = []) => {
    g.strokeStyle = color
    g.lineWidth = width * k * zoom
    g.setLineDash(dash.map((d) => d * k * zoom))
    g.beginPath()
    curve(g, p)
    g.stroke()
  }
  const open = style.hand === 'flat' ? style.high : mixColor(style.land, style.high, 0.2)
  for (const l of [...m.lines].sort((a, b) => order[a.kind] - order[b.kind])) {
    if (l.points.length < 2) continue
    const p = l.points.map(at)
    if (l.kind === 'river') {
      if (style.hand !== 'flat') pass(p, alpha(style.ink, 0.7), 5.4)
      pass(p, style.water, style.hand === 'flat' ? 6 : 3.4)
    } else if (l.kind === 'road') {
      if (style.hand === 'survey') pass(p, style.road, 2.2)
      else if (style.hand === 'flat') pass(p, style.road, 5)
      else {
        pass(p, style.ink, 6)
        pass(p, open, 3.4)
      }
    } else if (l.kind === 'trail') pass(p, style.hand === 'flat' ? style.road : style.ink, style.hand === 'flat' ? 3 : 1.8, [6, 6])
    else if (l.kind === 'border') pass(p, alpha(style.ink, 0.6), 2, [12, 6, 2, 6])
    else pass(p, style.route, 3)
  }
  const { route } = m
  if (route && route.points.length > 1) {
    const p = route.points.map(at)
    const done = Math.max(0, Math.min(p.length - 1, route.done))
    const edge = alpha(style.land, 0.85)
    if (done > 0) {
      pass(p.slice(0, done + 1), edge, 9)
      pass(p.slice(0, done + 1), style.route, 5)
    }
    if (done < p.length - 1) {
      pass(p.slice(done), edge, 7)
      pass(p.slice(done), style.route, 4.4, [0.1, 11])
    }
  }
  g.setLineDash([])
}

/** Meters between grid lines, so they stay about this many pixels apart. */
export function gridStep(scale: number, want: number): number {
  const m = want / scale
  const p = 10 ** Math.floor(Math.log10(m))
  return m / p >= 5 ? p * 5 : m / p >= 2 ? p * 2 : p
}

function grid(g: CanvasRenderingContext2D, v: MapView, style: MapStyle) {
  const step = gridStep(v.scale, 150 * v.dense)
  g.strokeStyle = alpha(style.ink, 0.16)
  g.lineWidth = Math.max(1, v.dense)
  g.beginPath()
  const half = [v.width / 2 / v.scale, v.height / 2 / v.scale]
  for (let x = Math.ceil((v.x - half[0]) / step) * step; x < v.x + half[0]; x += step) {
    const px = Math.round((x - v.x) * v.scale + v.width / 2) + 0.5
    g.moveTo(px, 0)
    g.lineTo(px, v.height)
  }
  for (let z = Math.ceil((v.z - half[1]) / step) * step; z < v.z + half[1]; z += step) {
    const py = Math.round((z - v.z) * v.scale + v.height / 2) + 0.5
    g.moveTo(0, py)
    g.lineTo(v.width, py)
  }
  g.stroke()
}
