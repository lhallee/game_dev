import { clamp, saturate, smoothstep } from '@gf/core'
import { Vector2, Vector3 } from 'three'
import type { LandStore } from '../terrain/store.ts'
import { TouchRipples } from './touch.ts'
import { WaveField } from './waves.ts'

/** The water at one place and moment. */
export interface WaterSurface {
  /** Height of the surface with its waves. */
  height: number
  /** Height at rest. */
  level: number
  /** Meters from the resting surface down to the ground. */
  depth: number
  normal: Vector3
  /** How fast the water moves, in m/s along X and Z. */
  flow: Vector2
  /** 0 is open water and 1 is ice thick enough to stand on. */
  ice: number
}

/** Fine noise in 0..1 that shaders read too. Channel 0 or 1. */
export type NoiseRead = (u: number, v: number, channel: 0 | 1) => number

/** What the water needs to know from the rest of the game. Every part is optional, so it runs without a screen. */
export interface WaterSenses {
  /** 0..1: how much open water the wind crosses before it gets here. */
  exposure?(x: number, z: number): number
  /** 0..1: frost on the ground or water, from magic. */
  frost?(x: number, z: number): number
  /** Is there any in an area? Saves asking about every spot of it. */
  frosty?(minX: number, minZ: number, maxX: number, maxZ: number): boolean
  noise?: NoiseRead
}

/** Less frost than this does nothing to water. */
export const FROSTY = 0.05
/** Ice at or above this holds a person. */
export const SOLID_ICE = 0.5

/**
 * Oceans, lakes, and rivers, as something a game can ask about: how high the
 * surface is right now, which way it flows, and whether it holds your weight.
 */
export class Water {
  readonly waves = new WaveField()
  readonly touch = new TouchRipples()
  /**
   * How deep the cold has gone, 0..1. Ponds and shallows freeze first, then
   * lakes, then rivers, and the open sea last. Set it from the climate.
   */
  frozen = 0
  readonly store: LandStore
  /** @internal */
  _senses: WaterSenses = {}

  constructor(store: LandStore) {
    this.store = store
  }

  /** The water at a point, or null where the ground is dry. Heights include waves, matching what is drawn. */
  surfaceAt(x: number, z: number, out: WaterSurface = newSurface()): WaterSurface | null {
    const level = this.store.waterAt(x, z)
    if (level === null) return null
    out.level = level
    out.depth = level - this.store.heightAt(x, z)
    this.store.flowAt(x, z, out.flow)
    out.ice = this.iceFor(x, z, out.depth, out.flow.length())
    const calm = 1 - smoothstep(0, 0.4, out.ice)
    const y = this.waves.heightAt(x, z, this.exposureAt(x, z, level) * calm, out.depth, slope)
    out.height = level + y
    out.normal.set(-slope.x, 1, -slope.y).normalize()
    return out
  }

  /** How exposed a spot is to waves, 0..1. */
  exposureAt(x: number, z: number, level: number): number {
    // Without a map of the wind's path, assume that lakes are sheltered and the sea isn't.
    return this._senses.exposure?.(x, z) ?? (Math.abs(level) < 0.5 ? 1 : 0.25)
  }

  /** Thickness of the ice, 0..1. At `SOLID_ICE` and above you can walk on it. */
  iceAt(x: number, z: number): number {
    if (!this.mayFreeze(x, z)) return 0
    const level = this.store.waterAt(x, z)
    if (level === null) return 0
    return this.iceFor(x, z, level - this.store.heightAt(x, z), this.store.flowAt(x, z, flow).length())
  }

  /** A quick no for the usual case, so that asking about ice costs nothing in summer. */
  mayFreeze(x: number, z: number): boolean {
    return this.frozen > 0 || (this._senses.frost?.(x, z) ?? 0) > FROSTY
  }

  /** Is there frost from magic anywhere in an area? */
  isFrosty(minX: number, minZ: number, maxX: number, maxZ: number): boolean {
    const { frost, frosty } = this._senses
    return frosty ? frosty(minX, minZ, maxX, maxZ) : frost !== undefined
  }

  /** The shader's `iceCover` does the same math. */
  private iceFor(x: number, z: number, depth: number, speed: number): number {
    const noise = this._senses.noise
    const broad = noise ? noise(x / 64, z / 64, 0) : 0.5
    const fine = noise ? noise(x / 8, z / 8, 1) : 0.5
    let ice = 0
    if (this.frozen > 0) {
      const level = this.store.waterAt(x, z) ?? 0
      const resist =
        saturate(depth / 14) * 0.45 + saturate(speed / 2.5) * 0.5 + this.exposureAt(x, z, level) * 0.75 + broad * 0.5 + fine * 0.12
      ice = smoothstep(0, 0.22, this.frozen * 2.1 - 0.35 - resist)
    }
    const frost = this._senses.frost?.(x, z) ?? 0
    return Math.max(ice, smoothstep(0.22, 0.46, frost + (fine - 0.5) * 0.2))
  }

  /** Is this point under the surface, waves included? */
  isUnder(x: number, y: number, z: number): boolean {
    const s = this.surfaceAt(x, z, under)
    return s !== null && y < s.height
  }

  /** Disturb the surface near the player. `strength` 0.1 is a footstep and 1 is a boulder. */
  splash(x: number, z: number, radius: number, strength: number) {
    this.touch.press(x, z, radius, clamp(strength, -1, 1) * 0.35, Math.max(0, strength - 0.08) * 0.9)
  }
}

export const newSurface = (): WaterSurface => ({ height: 0, level: 0, depth: 0, normal: new Vector3(0, 1, 0), flow: new Vector2(), ice: 0 })

const slope = new Vector2()
const flow = new Vector2()
const under = newSurface()
