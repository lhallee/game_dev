/**
 * How each surface wants to lie on a shape, and how many meters one repeat
 * covers. Kept apart from the recipes so geometry can be built in a worker or a
 * test without loading any shader code.
 *   grain    runs along the length of a part: wood, bark, rope
 *   aligned  has a clear up and lines up across neighboring parts: brick, shingles
 *   free     looks the same every way: stone, metal, plaster
 */
export type SurfaceLayout = 'grain' | 'aligned' | 'free'
export interface SurfaceFit {
  size: number
  layout: SurfaceLayout
}

const fits = new Map<string, SurfaceFit>()
const add = (layout: SurfaceLayout, sizes: Record<string, number>) => {
  for (const [name, size] of Object.entries(sizes)) fits.set(name, { size, layout })
}
add('grain', {
  wood: 2,
  'wood-weathered': 2,
  'wood-painted': 2,
  'wood-dark': 2,
  'bark-oak': 2,
  'bark-pine': 2,
  'bark-birch': 2,
  'bark-dead': 2,
  rope: 0.25,
  fur: 0.5,
  steel: 1,
  bone: 1,
  silk: 0.5,
  linen: 0.5,
  wool: 0.5,
})
add('aligned', {
  planks: 2,
  shingles: 2,
  thatch: 2,
  slate: 2,
  'clay-tile': 2,
  brick: 2,
  'cut-stone': 4,
  fieldstone: 4,
  plate: 2,
  window: 1,
  'bark-sheet': 4,
  cobble: 4,
  scales: 0.5,
  'scales-fine': 0.125,
  wicker: 0.5,
  // Seamless across the panels of one wall.
  plaster: 4,
  daub: 4,
  adobe: 4,
  concrete: 4,
})
add('free', {
  stone: 4,
  basalt: 4,
  sandstone: 4,
  marble: 2,
  crystal: 1,
  'end-grain': 0.5,
  leather: 0.5,
  hide: 2,
  paper: 1,
  skin: 0.25,
  straw: 2,
  iron: 1,
  gold: 1,
  bronze: 1,
  glass: 1,
  ceramic: 1,
  pool: 2,
  paint: 2,
  rubber: 1,
})

export const surfaceFit = (name: string): SurfaceFit => fits.get(name) ?? { size: 4, layout: 'free' }
export const setSurfaceFit = (name: string, fit: SurfaceFit) => void fits.set(name, fit)
