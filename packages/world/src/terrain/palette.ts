import { GROUND_KINDS } from '../source.ts'
import type { GroundKind } from '../types.ts'

/**
 * The colors of a landscape. These set the look from a distance and tint the
 * detailed textures up close, so one edit recolors the whole world.
 */
export interface GroundPalette {
  ground: Record<GroundKind, string>
  /** Treetops seen from far away. */
  broadleaf: string
  conifer: string
  snow: string
  /** Bare rock on slopes too steep for soil. */
  cliff: string
}

export const summerPalette: GroundPalette = {
  ground: {
    grass: '#586639',
    meadow: '#667240',
    forest: '#434d2f',
    needles: '#4a4630',
    moss: '#4a562f',
    dirt: '#735a41',
    mud: '#4d3e30',
    sand: '#b9a47c',
    pebbles: '#8a857b',
    rock: '#716c66',
    scree: '#7c766f',
    snow: '#e6ecf4',
    ice: '#a9c6d4',
    marsh: '#575e35',
    reed: '#827c46',
    crops: '#a08f49',
    road: '#816a50',
    cobble: '#77726a',
    tundra: '#706b46',
    desert: '#bd9763',
    ash: '#494643',
  },
  broadleaf: '#41562a',
  conifer: '#28402c',
  snow: '#e8eef7',
  cliff: '#6c6762',
}

const vary = (o: Partial<Omit<GroundPalette, 'ground'>> & { ground?: Partial<GroundPalette['ground']> }): GroundPalette => ({
  ...summerPalette,
  ...o,
  ground: { ...summerPalette.ground, ...o.ground },
})

/** Palettes by season. Pass one to `landModule`, or make your own by changing a few entries. */
export const palettes = {
  spring: vary({
    ground: {
      grass: '#5f7338',
      meadow: '#6e8142',
      forest: '#4b5830',
      moss: '#526330',
      crops: '#73813e',
      tundra: '#6f7049',
      marsh: '#5e693b',
    },
    broadleaf: '#657d35',
    conifer: '#2c4631',
  }),
  summer: summerPalette,
  autumn: vary({
    ground: {
      grass: '#83743d',
      meadow: '#917f46',
      forest: '#714e2b',
      needles: '#59462b',
      moss: '#60602f',
      tundra: '#7e5231',
      marsh: '#746637',
      reed: '#947b4b',
      crops: '#9b8043',
    },
    broadleaf: '#96602a',
    conifer: '#2d3f29',
  }),
  winter: vary({
    ground: {
      grass: '#766f4e',
      meadow: '#7f7755',
      forest: '#584a38',
      needles: '#4d442f',
      moss: '#565938',
      tundra: '#675d48',
      marsh: '#665f42',
      reed: '#88794f',
      crops: '#7a6a4b',
    },
    broadleaf: '#5b4f43',
    conifer: '#28392c',
  }),
} satisfies Record<string, GroundPalette>

export type Season = keyof typeof palettes

/** Palette as numbers, for the worker: sRGB 0..255, three per ground kind. */
export function packPalette(p: GroundPalette): Float32Array {
  const out = new Float32Array(GROUND_KINDS.length * 3)
  GROUND_KINDS.forEach((k, i) => {
    const c = Number.parseInt(p.ground[k].slice(1), 16)
    out[i * 3] = c >> 16
    out[i * 3 + 1] = (c >> 8) & 255
    out[i * 3 + 2] = c & 255
  })
  return out
}
