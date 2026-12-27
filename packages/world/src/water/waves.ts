import { damp, mod, smoothstep } from '@gf/core'
import { Vector2, Vector3 } from 'three'

/** Wavelength in meters, steepness, and how far the wave's heading differs from the wind's, in radians. */
export const WAVES: readonly (readonly [length: number, steep: number, turn: number])[] = [
  [71, 0.075, 0.1],
  [47, 0.08, -0.32],
  [31, 0.085, 0.44],
  [19.7, 0.09, -0.12],
  [12.9, 0.09, 0.67],
  [8.3, 0.085, -0.71],
  [5.3, 0.08, 0.25],
  [3.4, 0.075, -0.45],
]
const TAU = Math.PI * 2
/** Real gravity, because people know how fast real waves move. */
const G = 9.81

/** Waves shorter than the water is deep don't feel the bottom. Others shrink as it rises. */
export const feelsBottom = (length: number) => length * 0.09 + 0.2

export interface WindLike {
  /** The way the wind blows toward, along world X and Z. */
  direction: { x: number; y: number }
  /** m/s */
  speed: number
}

/**
 * Swell driven by the wind. The CPU and the shader add up the same waves, so a
 * boat sits exactly on the one you see. Long waves need open water: callers
 * pass how exposed a spot is and how deep, and the waves shrink to match.
 */
export class WaveField {
  /** Overall height, from the wind. 1 is a strong breeze over open sea. */
  power = 0
  /** Extra multiplier for games that want a calmer or wilder sea. */
  scale = 1
  /** Direction the waves travel, in radians from +X toward +Z. */
  heading = Number.NaN
  time = 0
  readonly dirs = WAVES.map(() => new Vector2(1, 0))
  readonly numbers = WAVES.map(([l]) => TAU / l)
  readonly speeds = WAVES.map(([l]) => Math.sqrt((G * TAU) / l))
  readonly amps = new Array<number>(WAVES.length).fill(0)
  private readonly phases = new Array<number>(WAVES.length).fill(0)
  private strength = 0

  advance(dt: number, wind: WindLike) {
    this.time += dt
    const angle = Math.atan2(wind.direction.y, wind.direction.x)
    if (Number.isNaN(this.heading)) {
      this.turnTo(angle)
      this.strength = 1
    }
    // Turning the waves would slide them across the map, so let them die down first and rise from the new side.
    const off = Math.abs(mod(angle - this.heading + Math.PI, TAU) - Math.PI)
    this.strength = damp(this.strength, off > 0.45 ? 0 : 1, 0.25, dt)
    if (off > 0.45 && this.strength < 0.02) this.turnTo(angle)
    this.power = smoothstep(0, 15, wind.speed) * 1.5 * this.strength * this.scale
    WAVES.forEach(([length, steep], i) => {
      // Light wind only raises short waves.
      const grown = smoothstep(length * 0.05, length * 0.05 + 7, wind.speed * 1.6)
      this.amps[i] = (steep / this.numbers[i]) * (0.12 + grown) * this.power
      this.phases[i] = this.phase(i, 0)
    })
  }

  private turnTo(angle: number) {
    this.heading = angle
    for (const [i, [, , turn]] of WAVES.entries()) this.dirs[i].set(Math.cos(angle + turn), Math.sin(angle + turn))
  }

  /** Phase of a wave at the world origin, `ahead` seconds from now. */
  phase(i: number, ahead: number) {
    return mod(-this.speeds[i] * (this.time + ahead), TAU)
  }

  /**
   * How water that rests at a point has moved. `exposure` is 0 for a sheltered
   * pond and 1 for open sea. `depth` is in meters. Slopes go into `slope`.
   */
  move(x: number, z: number, exposure: number, depth: number, out: Vector3, slope?: Vector2): Vector3 {
    out.set(0, 0, 0)
    slope?.set(0, 0)
    if (depth <= 0 || exposure <= 0) return out
    for (let i = 0; i < WAVES.length; i++) {
      const k = this.numbers[i]
      const d = this.dirs[i]
      const a = this.amps[i] * exposure * Math.min(1, depth / feelsBottom(WAVES[i][0]))
      const p = k * (d.x * x + d.y * z) + this.phases[i]
      const c = Math.cos(p) * a
      out.x += d.x * c
      out.z += d.y * c
      out.y += Math.sin(p) * a
      if (slope) {
        slope.x += d.x * c * k
        slope.y += d.y * c * k
      }
    }
    return out
  }

  /** Height of the surface above its resting level, straight above a point. */
  heightAt(x: number, z: number, exposure: number, depth: number, slope?: Vector2): number {
    // Waves carry water sideways, so find the water that is over this point now.
    let rx = x
    let rz = z
    for (let i = 0; i < 3; i++) {
      this.move(rx, rz, exposure, depth, scratch)
      rx = x - scratch.x
      rz = z - scratch.z
    }
    return this.move(rx, rz, exposure, depth, scratch, slope).y
  }
}

const scratch = new Vector3()
