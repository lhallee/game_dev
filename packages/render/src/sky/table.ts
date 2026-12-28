import { packHalf } from '@gf/core'
import * as THREE from 'three/webgpu'
import { type Atmosphere, type RGB, SKY_H, SKY_W, skyIrradiance } from './atmosphere.ts'

/** Rows built each frame: as few as this while the sun creeps, and as many as that while the day flies by. */
const FEWEST = 4
const MOST = 24
/** A step of the sun this large, as the sine of its elevation, is about the largest that nobody notices. */
const STEP = 0.004

/**
 * The light of the sky by direction, for a sun or a moon that moves. A whole
 * table takes about 6 ms to build, so it's built a few rows a frame, and
 * shaders see it when it's finished.
 */
export class SkyTable {
  /** RGBA, `SKY_W` x `SKY_H`. Its columns lead away from the sun, and its rows up. */
  readonly data = new Float32Array(SKY_W * SKY_H * 4)
  readonly texture = new THREE.DataTexture(
    new Uint16Array(SKY_W * SKY_H * 4),
    SKY_W,
    SKY_H,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
    THREE.UVMapping,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping,
    THREE.LinearFilter,
    THREE.LinearFilter,
    1,
    THREE.LinearSRGBColorSpace,
  )
  /** Light that the finished table casts on level ground. */
  readonly light: RGB = [0, 0, 0]
  private row = 0
  private rows = FEWEST
  private sine = Number.NaN
  private altitude = Number.NaN

  /**
   * Build the next rows, if the sun or the eye has moved since the last table.
   * `sine` is that of the sun's elevation, and `altitude` is in meters. Returns
   * true when a new table is finished.
   */
  follow(air: Atmosphere, sine: number, altitude: number): boolean {
    if (this.row === 0) {
      const moved = Math.abs(sine - this.sine)
      if (moved <= 0.0008 && Math.abs(altitude - this.altitude) <= 60) return false
      this.rows = Math.round(Math.min(MOST, Math.max(FEWEST, (this.rows * moved) / STEP || 0)))
      this.sine = sine
      this.altitude = altitude
    }
    return this.build(air, this.rows)
  }

  /** Build all of it right now. */
  jump(air: Atmosphere, sine: number, altitude: number) {
    this.sine = sine
    this.altitude = altitude
    this.row = 0
    this.build(air, SKY_H)
  }

  /** Take light from elsewhere: `fill` writes all of `data`. */
  copy(fill: (data: Float32Array) => void) {
    fill(this.data)
    this.sine = this.altitude = Number.NaN
    this.row = 0
    this.pack(0, SKY_H)
    this.finish()
  }

  private build(air: Atmosphere, rows: number): boolean {
    const from = this.row
    const to = Math.min(SKY_H, from + rows)
    air.buildSky(this.data, this.sine, this.altitude / 1000, from, to)
    this.pack(from, to)
    this.row = to % SKY_H
    if (this.row === 0) this.finish()
    return this.row === 0
  }

  private pack(from: number, to: number) {
    const at = from * SKY_W * 4
    packHalf(this.data, at, to * SKY_W * 4 - at, this.texture.image.data as unknown as Uint16Array, at)
  }

  private finish() {
    skyIrradiance(this.data, this.light)
    this.texture.needsUpdate = true
  }
}
