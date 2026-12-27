import { DEG } from '@gf/core'
import { Vector3 } from 'three'
import { EQUATOR_TO_STARS } from './astronomy.ts'
import { STAR_NAMES, STARS } from './star-catalog.ts'

export interface Star {
  /** Common name such as "Vega", or an empty string. */
  name: string
  /** Letter and constellation, such as "α Lyr". */
  label: string
  /** Unit vector in star space. The inverse of `starMatrix` turns it into the world. */
  direction: Vector3
  /** Brightness. Lower is brighter: Sirius is -1.4 and the faintest here are 4. */
  magnitude: number
  /** Surface temperature in kelvin. 3500 looks orange, 10000 looks blue-white. */
  temperature: number
}

/**
 * The 512 brightest stars, enough to draw every well-known constellation.
 * Positions are for the year 2000. Even in 1250 BC all but a few near stars
 * would be within a tenth of a degree of these.
 */
export function brightStars(): Star[] {
  const bytes = Uint8Array.from(atob(STARS), (c) => c.charCodeAt(0))
  const v = new DataView(bytes.buffer)
  return STAR_NAMES.split('|').map((text, i) => {
    const [name, label] = text.split('/')
    const ra = (v.getUint16(i * 6) / 65535) * 2 * Math.PI
    const dec = (v.getInt16(i * 6 + 2) / 32767) * 90 * DEG
    const bv = v.getInt8(i * 6 + 5) / 50
    const direction = new Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)).applyMatrix3(EQUATOR_TO_STARS)
    return {
      name,
      label,
      direction,
      magnitude: v.getUint8(i * 6 + 4) / 32 - 2,
      temperature: 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)),
    }
  })
}
