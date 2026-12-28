import { clamp, lerp, saturate, smoothstep } from '@gf/core'

/**
 * Physically based sky light: Rayleigh, Mie, and ozone, with an approximation
 * of light scattered more than once. Runs on the CPU into small tables that
 * the GPU samples, so it costs the frame nothing, works on every device, and
 * can be tested without one. Based on Hillaire 2020, "A Scalable and
 * Production Ready Sky and Atmosphere Rendering Technique".
 *
 * Distances here are in kilometers. Radiance is relative to a sun of
 * illuminance 1 above the atmosphere.
 */
export type RGB = [number, number, number]

export interface AtmosphereParams {
  /** Haze. 1 is a clear day, 4 is hazy, 10 is thick mist. */
  turbidity: number
  /** Rayleigh strength. 1 is Earth. */
  rayleigh: number
  /** Brightness of light bounced from the ground, 0..1. */
  groundAlbedo: number
}

export const earthAtmosphere: AtmosphereParams = { turbidity: 1.4, rayleigh: 1, groundAlbedo: 0.25 }

const R0 = 6360
const R1 = 6460
const RAY: RGB = [5.802e-3, 13.558e-3, 33.1e-3]
const MIE_S = 3.996e-3
const MIE_A = 4.4e-4
const OZONE: RGB = [0.65e-3, 1.881e-3, 0.085e-3]

const T_MU = 128
const T_H = 24
const MS_MU = 24
const MS_H = 6
/** Size of the table the sky shader samples: angle from the sun across, elevation up. */
export const SKY_W = 64
export const SKY_H = 96
/** Cosine of the angle from the sun, for each column of that table. */
const AROUND = Float64Array.from({ length: SKY_W }, (_, x) => Math.cos((x / (SKY_W - 1)) * Math.PI))
/** Pieces that a view ray is cut into. */
const STEPS = 22

const raySphere = (r: number, mu: number, radius: number) => {
  const d = r * r * (mu * mu - 1) + radius * radius
  return d < 0 ? -1 : -r * mu + Math.sqrt(d)
}
const hitsGround = (r: number, mu: number) => mu < 0 && r * r * (mu * mu - 1) + R0 * R0 >= 0
const groundDistance = (r: number, mu: number) => -r * mu - Math.sqrt(r * r * (mu * mu - 1) + R0 * R0)

export class Atmosphere {
  readonly params: AtmosphereParams
  private readonly trans = new Float32Array(T_MU * T_H * 3)
  private readonly multi = new Float32Array(MS_MU * MS_H * 3)
  private readonly ray = {
    /** Kilometers from the eye, and from the center of the Earth. */
    along: new Float64Array(STEPS),
    radius: new Float64Array(STEPS),
    /** Sine of the elevation below which the ground hides the sun. */
    horizon: new Float64Array(STEPS),
    /** Which rows of the other two tables hold air at this height, and how far it is toward the next row. */
    transRow: new Int32Array(STEPS),
    transPart: new Float64Array(STEPS),
    multiRow: new Int32Array(STEPS),
    multiPart: new Float64Array(STEPS),
    /** How much of the light scattered here gets to the eye, for the air itself and for haze. */
    air: new Float64Array(STEPS * 3),
    haze: new Float64Array(STEPS * 3),
  }

  constructor(params: Partial<AtmosphereParams> = {}) {
    this.params = { ...earthAtmosphere, ...params }
    this.rebuild()
  }

  /** Recompute the tables that depend on air composition. Call after changing `params`. */
  rebuild() {
    this.buildTransmittance()
    this.buildMultiScatter()
  }

  /** Fraction of light that survives the trip from height `h` (km) to space, at sine-elevation `mu`. */
  transmittance(h: number, mu: number, out: RGB = [0, 0, 0]): RGB {
    // Below the geometric horizon of height h, light is blocked by the ground.
    const r = R0 + h
    const muH = -Math.sqrt(Math.max(0, 1 - (R0 / r) ** 2))
    const x = Math.sqrt(saturate((mu - muH) / (1 - muH))) * (T_MU - 1)
    const y = Math.sqrt(saturate(h / (R1 - R0))) * (T_H - 1)
    const x0 = Math.min(T_MU - 2, Math.floor(x))
    const y0 = Math.min(T_H - 2, Math.floor(y))
    const fx = x - x0
    const fy = y - y0
    // Fade across the sun's own width so sunset is gradual.
    const vis = smoothstep(muH - 0.008, muH + 0.008, mu)
    for (let c = 0; c < 3; c++) {
      const i = (y0 * T_MU + x0) * 3 + c
      const a = lerp(this.trans[i], this.trans[i + 3], fx)
      const b = lerp(this.trans[i + T_MU * 3], this.trans[i + T_MU * 3 + 3], fx)
      out[c] = lerp(a, b, fy) * vis
    }
    return out
  }

  /**
   * Fill rows [from, to) of a table of `SKY_W` x `SKY_H` RGBA texels with the
   * light of the sky, for a sun whose elevation has the sine `muS`. Spread a
   * whole table over frames by doing a few rows at a time.
   */
  buildSky(sky: Float32Array, muS: number, heightKm: number, from = 0, to = SKY_H) {
    for (let y = from; y < to; y++) this.buildRow(sky, y, muS, heightKm)
  }

  /**
   * All columns of a row look equally far up, so their rays pass through the
   * same air. Only the light that reaches it differs. This runs thousands of
   * times a frame, so it looks up the other tables right here: a fraction that
   * goes in or out of a function can cost memory.
   */
  private buildRow(sky: Float32Array, row: number, muS: number, h: number) {
    const { trans, multi } = this
    const { turbidity, rayleigh, groundAlbedo } = this.params
    const { along, radius, horizon, transRow, transPart, multiRow, multiPart, air, haze } = this.ray
    const mu = Math.sin(skyRowElevation(row))
    const r = R0 + Math.max(0.002, h)
    const ground = hitsGround(r, mu)
    const dist = ground ? groundDistance(r, mu) : raySphere(r, mu, R1)
    const left = [1, 1, 1]
    let prev = 0
    for (let i = 0; i < STEPS; i++) {
      // Quadratic spacing: more samples in the dense air near the viewer.
      const s1 = dist * ((i + 1) / STEPS) ** 2
      const ds = s1 - prev
      const s = prev + ds * 0.5
      prev = s1
      const ri = Math.sqrt(r * r + s * s + 2 * r * mu * s)
      const hi = ri - R0
      along[i] = s
      radius[i] = ri
      horizon[i] = -Math.sqrt(Math.max(0, 1 - (R0 / ri) ** 2))
      const t = Math.sqrt(saturate(hi / (R1 - R0))) * (T_H - 1)
      transRow[i] = Math.min(T_H - 2, Math.floor(t))
      transPart[i] = t - transRow[i]
      const m = saturate(hi / 30) * (MS_H - 1)
      multiRow[i] = Math.min(MS_H - 2, Math.floor(m))
      multiPart[i] = m - multiRow[i]
      const dr = Math.exp(-hi / 8) * rayleigh
      const dm = Math.exp(-hi / 1.2) * turbidity
      const doz = Math.max(0, 1 - Math.abs(hi - 25) / 15)
      for (let c = 0; c < 3; c++) {
        const ext = RAY[c] * dr + (MIE_S + MIE_A) * dm + OZONE[c] * doz
        const step = Math.exp(-ext * ds)
        const seen = (left[c] * (1 - step)) / Math.max(1e-9, ext)
        air[i * 3 + c] = seen * RAY[c] * dr
        haze[i * 3 + c] = seen * MIE_S * dm
        left[c] *= step
      }
    }
    const lit = this.transmittance(0, muS, this.t)
    const bounce = ground ? (groundAlbedo / Math.PI) * Math.max(0, muS) : 0
    const level = Math.sqrt(Math.max(0, (1 - mu * mu) * (1 - muS * muS)))
    const g = 0.8
    for (let x = 0; x < SKY_W; x++) {
      const nu = mu * muS + level * AROUND[x]
      const pr = (3 / (16 * Math.PI)) * (1 + nu * nu)
      const pm = ((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + nu * nu))) / ((2 + g * g) * (1 + g * g - 2 * g * nu) ** 1.5)
      let red = left[0] * lit[0] * bounce
      let green = left[1] * lit[1] * bounce
      let blue = left[2] * lit[2] * bounce
      for (let i = 0; i < STEPS; i++) {
        const muI = (r * muS + along[i] * nu) / radius[i]
        const low = horizon[i]
        // Fade across the sun's own width, as `transmittance` does.
        const v = Math.min(1, Math.max(0, (muI - low + 0.008) / 0.016))
        const seen = v * v * (3 - 2 * v)
        const p = Math.sqrt(Math.min(1, Math.max(0, (muI - low) / (1 - low)))) * (T_MU - 1)
        const p0 = Math.min(T_MU - 2, Math.floor(p))
        const pf = p - p0
        const pg = transPart[i]
        const a = (transRow[i] * T_MU + p0) * 3
        const b = a + T_MU * 3
        const a0 = (1 - pf) * (1 - pg) * seen
        const a1 = pf * (1 - pg) * seen
        const b0 = (1 - pf) * pg * seen
        const b1 = pf * pg * seen
        const q = Math.min(1, Math.max(0, (muI + 0.3) / 1.3)) * (MS_MU - 1)
        const q0 = Math.min(MS_MU - 2, Math.floor(q))
        const qf = q - q0
        const qg = multiPart[i]
        const d = (multiRow[i] * MS_MU + q0) * 3
        const e = d + MS_MU * 3
        const d0 = (1 - qf) * (1 - qg)
        const d1 = qf * (1 - qg)
        const e0 = (1 - qf) * qg
        const e1 = qf * qg
        const k = i * 3
        const fromSun = pr * air[k] + pm * haze[k]
        const fromSun1 = pr * air[k + 1] + pm * haze[k + 1]
        const fromSun2 = pr * air[k + 2] + pm * haze[k + 2]
        red +=
          (trans[a] * a0 + trans[a + 3] * a1 + trans[b] * b0 + trans[b + 3] * b1) * fromSun +
          (multi[d] * d0 + multi[d + 3] * d1 + multi[e] * e0 + multi[e + 3] * e1) * (air[k] + haze[k])
        green +=
          (trans[a + 1] * a0 + trans[a + 4] * a1 + trans[b + 1] * b0 + trans[b + 4] * b1) * fromSun1 +
          (multi[d + 1] * d0 + multi[d + 4] * d1 + multi[e + 1] * e0 + multi[e + 4] * e1) * (air[k + 1] + haze[k + 1])
        blue +=
          (trans[a + 2] * a0 + trans[a + 5] * a1 + trans[b + 2] * b0 + trans[b + 5] * b1) * fromSun2 +
          (multi[d + 2] * d0 + multi[d + 5] * d1 + multi[e + 2] * e0 + multi[e + 5] * e1) * (air[k + 2] + haze[k + 2])
      }
      const at = (row * SKY_W + x) * 4
      sky[at] = red
      sky[at + 1] = green
      sky[at + 2] = blue
      sky[at + 3] = 1
    }
  }
  private readonly t: RGB = [0, 0, 0]

  private buildTransmittance() {
    const { turbidity, rayleigh } = this.params
    for (let j = 0; j < T_H; j++) {
      const h = (j / (T_H - 1)) ** 2 * (R1 - R0)
      const r = R0 + h
      const muH = -Math.sqrt(Math.max(0, 1 - (R0 / r) ** 2))
      for (let i = 0; i < T_MU; i++) {
        const mu = muH + (i / (T_MU - 1)) ** 2 * (1 - muH)
        const dist = Math.max(0, raySphere(r, mu, R1))
        let ray = 0
        let mie = 0
        let oz = 0
        const n = 40
        let prev = 0
        for (let k = 0; k < n; k++) {
          const s1 = dist * ((k + 1) / n) ** 2
          const s = (prev + s1) / 2
          const hi = Math.max(0, Math.sqrt(r * r + s * s + 2 * r * mu * s) - R0)
          ray += Math.exp(-hi / 8) * (s1 - prev)
          mie += Math.exp(-hi / 1.2) * (s1 - prev)
          oz += Math.max(0, 1 - Math.abs(hi - 25) / 15) * (s1 - prev)
          prev = s1
        }
        for (let c = 0; c < 3; c++) {
          this.trans[(j * T_MU + i) * 3 + c] = Math.exp(-(RAY[c] * ray * rayleigh + (MIE_S + MIE_A) * mie * turbidity + OZONE[c] * oz))
        }
      }
    }
  }

  private buildMultiScatter() {
    this.multi.fill(0)
    const dirs = 32
    const steps = 12
    const T: RGB = [0, 0, 0]
    for (let j = 0; j < MS_H; j++) {
      const r = R0 + Math.max(0.01, (j / (MS_H - 1)) * 30)
      for (let i = 0; i < MS_MU; i++) {
        const muS = -0.3 + (i / (MS_MU - 1)) * 1.3
        const second: RGB = [0, 0, 0]
        const feedback: RGB = [0, 0, 0]
        for (let d = 0; d < dirs; d++) {
          // Evenly spread directions on a sphere.
          const mu = 1 - (2 * (d + 0.5)) / dirs
          const phi = d * 2.399963
          const nu = mu * muS + Math.sqrt((1 - mu * mu) * (1 - muS * muS)) * Math.cos(phi)
          const ground = hitsGround(r, mu)
          const dist = ground ? groundDistance(r, mu) : raySphere(r, mu, R1)
          const thr: RGB = [1, 1, 1]
          let prev = 0
          for (let k = 0; k < steps; k++) {
            const s1 = dist * ((k + 1) / steps) ** 2
            const ds = s1 - prev
            const s = prev + ds / 2
            prev = s1
            const ri = Math.sqrt(r * r + s * s + 2 * r * mu * s)
            const hi = ri - R0
            const dr = Math.exp(-hi / 8) * this.params.rayleigh
            const dm = Math.exp(-hi / 1.2) * this.params.turbidity
            const doz = Math.max(0, 1 - Math.abs(hi - 25) / 15)
            this.transmittance(hi, clamp((r * muS + s * nu) / ri, -1, 1), T)
            for (let c = 0; c < 3; c++) {
              const sc = RAY[c] * dr + MIE_S * dm
              const ext = sc + MIE_A * dm + OZONE[c] * doz
              const step = Math.exp(-ext * ds)
              const integral = (thr[c] * sc * (1 - step)) / Math.max(1e-9, ext)
              second[c] += (integral * T[c]) / (4 * Math.PI) / dirs
              feedback[c] += integral / dirs
              thr[c] *= step
            }
          }
          if (ground) {
            this.transmittance(0, muS, T)
            for (let c = 0; c < 3; c++) {
              second[c] += (thr[c] * T[c] * Math.max(0, muS) * this.params.groundAlbedo) / Math.PI / dirs
            }
          }
        }
        for (let c = 0; c < 3; c++) {
          // The geometric series of every further bounce.
          this.multi[(j * MS_MU + i) * 3 + c] = second[c] / (1 - Math.min(0.95, feedback[c]))
        }
      }
    }
  }
}

/** Light arriving on level ground from a whole table of sky, not counting the sun itself. */
export function skyIrradiance(sky: Float32Array, out: RGB = [0, 0, 0]): RGB {
  let red = 0
  let green = 0
  let blue = 0
  for (let y = SKY_H >> 1; y < SKY_H; y++) {
    const e0 = skyRowElevation(y - 0.5)
    const e1 = skyRowElevation(Math.min(SKY_H - 1, y + 0.5))
    // Integral of sin(e) cos(e) de over the row, times the full circle of azimuth.
    const w = ((Math.sin(e1) ** 2 - Math.sin(Math.max(0, e0)) ** 2) * 0.5 * Math.PI * 2) / SKY_W
    for (let i = y * SKY_W * 4; i < (y + 1) * SKY_W * 4; i += 4) {
      red += sky[i] * w
      green += sky[i + 1] * w
      blue += sky[i + 2] * w
    }
  }
  out[0] = red
  out[1] = green
  out[2] = blue
  return out
}

/** Elevation in radians of a row in the sky table. Rows crowd toward the horizon, where color changes fastest. */
export function skyRowElevation(y: number): number {
  const v = (y / (SKY_H - 1)) * 2 - 1
  return Math.sign(v) * v * v * (Math.PI / 2)
}
