import { type LeafAtlas, type Painter, paintAtlas } from './paint.ts'

/** Cells per side of a page. */
const GRID = 4
const PER_PAGE = GRID * GRID

const names: string[] = []
const painters = new Map<string, Painter>()
const pages: (LeafAtlas | null)[] = []

/** Pixels per side of one painted cell. Lower it before planting anything on weak devices. */
export const atlasOptions = { cell: 512 }

/**
 * Add a leaf, needle, or plant painting that species can refer to by name.
 * Paintings share pages of sixteen, so whole forests draw with one texture.
 */
export function defineFoliage(name: string, painter: Painter) {
  if (!painters.has(name)) names.push(name)
  painters.set(name, painter)
  // Repaint a page that was already in use.
  const page = Math.floor(names.indexOf(name) / PER_PAGE)
  pages[page]?.texture.dispose()
  pages[page] = null
}

export interface FoliageCell {
  page: number
  cell: number
  grid: number
}

export function foliageCell(name: string): FoliageCell {
  const i = names.indexOf(name)
  if (i < 0) throw new Error(`No foliage painting named "${name}". Known: ${names.join(', ')}`)
  return { page: Math.floor(i / PER_PAGE), cell: i % PER_PAGE, grid: GRID }
}

/** The painted page, made on first use. */
export function foliagePage(page: number): LeafAtlas {
  let p = pages[page]
  if (!p) {
    const list = names.slice(page * PER_PAGE, (page + 1) * PER_PAGE).map((n) => painters.get(n) as Painter)
    p = paintAtlas(atlasOptions.cell * GRID, GRID, list, 17 + page)
    pages[page] = p
  }
  return p
}

export const foliageNames = (): readonly string[] => names
