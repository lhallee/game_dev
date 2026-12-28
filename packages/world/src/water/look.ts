/** The color and clarity of water. */
export interface WaterLook {
  /** Share of red, green, and blue light lost per meter. Red goes first in clear water. */
  absorb: [number, number, number]
  /** Color of light scattered back from deep water. */
  scatter: string
}

export const waters = {
  /** Cold, clear, and deep. */
  sea: { absorb: [0.36, 0.085, 0.062], scatter: '#0d4354' },
  /** Bays and shallow seas off low land: gray-green with silt and plankton. A bottom three meters down is a guess. */
  coastal: { absorb: [0.62, 0.36, 0.5], scatter: '#29473f' },
  /** Meltwater with rock dust in it: milky green. */
  glacial: { absorb: [0.42, 0.075, 0.085], scatter: '#27756e' },
  /** Shallow and warm over white sand. */
  tropical: { absorb: [0.3, 0.038, 0.03], scatter: '#0a6a7e' },
  /** Still inland water with some peat. */
  lake: { absorb: [0.44, 0.15, 0.16], scatter: '#183f3a' },
  /** Dark with leaves and roots. */
  bog: { absorb: [0.55, 0.75, 1.3], scatter: '#2a1d10' },
  /** Carrying silt. */
  muddy: { absorb: [0.7, 0.85, 1.25], scatter: '#5b4c34' },
} satisfies Record<string, WaterLook>

export type WaterName = keyof typeof waters
