import type { LandFeature } from '../source.ts'

/** A name on a map, in pixels from the map's top left corner. */
export interface MapLabel {
  x: number
  y: number
  text: string
  kind: 'town' | 'mountain' | 'water' | 'landmark' | 'region'
  /** Drawn bigger. */
  major?: boolean
  /** Whether its position or size is a guess. */
  guess?: boolean
  /** The heaviest names find their places first. */
  weight: number
}

export interface MapLine {
  points: { x: number; y: number }[]
  kind: 'road' | 'wall'
  /** Whether its course is a guess. */
  guess: boolean
}

const WATER = /bay|sea|lake|sound|channel|fjord|strait|gulf|reservoir|river|cove|harbor|inlet|ocean/

/** Names and lines for a map painted by `paintMap`, from what `features` returned for the same square. */
export function mapMarks(
  features: readonly LandFeature[],
  area: { x: number; z: number; size: number },
  pixels: number,
): { labels: MapLabel[]; lines: MapLine[] } {
  const per = area.size / pixels
  const at = (p: { x: number; z: number }) => ({ x: (p.x - area.x) / per, y: (p.z - area.z) / per })
  const inside = (p: { x: number; z: number }) => p.x > area.x && p.x < area.x + area.size && p.z > area.z && p.z < area.z + area.size
  const labels: MapLabel[] = []
  const lines: MapLine[] = []
  for (const f of features) {
    const kind = String(f.data.kind ?? '')
    const guess = f.data.confidence === 'low' || f.data.confidence === 'invented'
    if (f.kind === 'road' || f.kind === 'wall') lines.push({ points: f.points.map(at), kind: f.kind, guess })
    else if (f.kind === 'river') {
      const seen = f.points.filter(inside)
      if (seen.length > 1) labels.push({ ...at(seen[seen.length >> 1]), text: f.name, kind: 'water', weight: 3 })
    } else if (f.kind === 'settlement') {
      const people = Number(f.data.population ?? f.data.size ?? 0)
      const major = people > 20_000 || 'population' in f.data
      labels.push({ ...at(f.points[0]), text: f.name, kind: 'town', major, guess, weight: 10 + Math.log10(people + 1) })
    } else if (f.kind === 'landmark') {
      const place =
        kind === 'mountain' ? 'mountain' : WATER.test(kind) ? 'water' : /island|landmark|ruin|cape/.test(kind) ? 'landmark' : 'region'
      labels.push({ ...at(f.points[0]), text: f.name, kind: place, weight: 5 })
    }
  }
  return { labels: labels.sort((a, b) => b.weight - a.weight), lines }
}

export interface PlacedLabel extends MapLabel {
  /** Left end of the text. */
  left: number
  baseline: number
}

export type MapBox = [left: number, top: number, right: number, bottom: number]

/**
 * Find room for each name beside its mark. Names that would cover another are
 * left out. `measure` gives a name's width in pixels. `keepClear` lists what
 * else is drawn on the map, such as a title or a scale bar.
 */
export function placeLabels(
  labels: readonly MapLabel[],
  width: number,
  height: number,
  measure: (l: MapLabel) => number,
  keepClear: readonly MapBox[] = [],
): PlacedLabel[] {
  const taken = [...keepClear]
  const out: PlacedLabel[] = []
  for (const l of labels) {
    if (l.x < 0 || l.y < 0 || l.x > width || l.y > height) continue
    const w = measure(l) + 6
    const centered = [l.x - w / 2, l.y + 4]
    const beside = [
      [l.x + 7, l.y + 4],
      [l.x - w - 3, l.y + 4],
      [l.x - w / 2, l.y - 9],
      [l.x - w / 2, l.y + 19],
    ]
    const free = ([x, y]: number[]) =>
      x > 0 && y > 14 && x + w < width && y < height - 4 && !taken.some((t) => x < t[2] && x + w > t[0] && y - 13 < t[3] && y + 3 > t[1])
    const spot = (l.kind === 'water' || l.kind === 'region' ? [centered] : beside).find(free)
    if (!spot) continue
    taken.push([spot[0], spot[1] - 13, spot[0] + w, spot[1] + 3])
    out.push({ ...l, left: spot[0], baseline: spot[1] })
  }
  return out
}
