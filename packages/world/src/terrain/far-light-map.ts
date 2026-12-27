import type { RenderService } from '@gf/render'
import { horizonDrop } from '@gf/render'
import { max, mix, type N, positionWorld, saturate, smoothstep, texture, uniform, vec2 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { DRY } from '../source.ts'
import type { LightJob, LightResult } from './far-light.ts'
import { CELLS, heightOnGrid, VERTS } from './grid.ts'
import { landPool } from './pool.ts'
import type { LandNode } from './quadtree.ts'

const CELL = 256

const SIDE = CELL + 1

/** One square of precomputed light around the camera. */
class LightMap {
  readonly size: number
  readonly center: N = uniform(new THREE.Vector2())
  readonly heights = new Float32Array(SIDE ** 2)
  readonly wet = new Uint8Array(SIDE ** 2)
  exposure: Uint8Array | null = null
  /** World position of the -X, -Z corner that `heights` describe. */
  x = Number.NaN
  z = Number.NaN
  sky: Uint8Array | null = null
  /** The corner that the texture shows. */
  shownX = Number.NaN
  shownZ = Number.NaN
  private readonly sheet: Sheet
  private readonly row: number

  constructor(size: number, sheet: Sheet, row: number) {
    this.size = size
    this.sheet = sheet
    this.row = row
  }

  show(r: LightResult, x: number, z: number) {
    const { half } = this.sheet
    const f = THREE.DataUtils.toHalfFloat
    if (r.sky) this.sky = r.sky
    if (r.exposure) this.exposure = r.exposure
    let k = this.row * SIDE * SIDE * 4
    for (let i = 0; i < r.shadow.length; i++, k += 4) {
      half[k] = f(Math.max(-60_000, Math.min(60_000, r.shadow[i])))
      half[k + 1] = f(r.soft[i])
      half[k + 2] = f(this.sky ? this.sky[i] / 255 : 1)
      half[k + 3] = f(this.exposure ? this.exposure[i] / 255 : 0)
    }
    this.sheet.texture.needsUpdate = true
    this.shownX = x
    this.shownZ = z
  }

  /** Red is the height of the shadow's edge, green its softness, blue how open the sky is, alpha how exposed water is. */
  read(xz: N): { value: N; inside: N } {
    const uv = xz.sub(this.center).div(this.size).add(0.5)
    const d = uv.sub(0.5).abs()
    const texel = uv
      .clamp(0, 1)
      .mul(CELL)
      .add(0.5)
      .add(vec2(0, this.row * SIDE))
      .div(vec2(SIDE, SIDE * 2))
    return { value: texture(this.sheet.texture, texel).level(0), inside: smoothstep(0.5, 0.44, max(d.x, d.y)) }
  }
}

/** Both maps in one texture, because a shader may only use sixteen. */
class Sheet {
  readonly half = new Uint16Array(new ArrayBuffer(SIDE * SIDE * 2 * 8))
  readonly texture: THREE.DataTexture
  constructor() {
    // Until the first result, everything is lit and open.
    const [low, one] = [THREE.DataUtils.toHalfFloat(-60_000), THREE.DataUtils.toHalfFloat(1)]
    for (let i = 0; i < this.half.length; i += 4) this.half.set([low, one, one, 0], i)
    this.texture = new THREE.DataTexture(this.half, SIDE, SIDE * 2, THREE.RGBAFormat, THREE.HalfFloatType)
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter
    this.texture.needsUpdate = true
  }
}

/**
 * Shade cast by mountains, over 60 km of land. Shadow maps end a few hundred
 * meters out; this carries on to the horizon, so valleys fall dark at dusk
 * while the peaks still glow. It dims the sun itself, so every material sees it.
 */
export class FarLight {
  private readonly render: RenderService
  private readonly sheet = new Sheet()
  private readonly near = new LightMap(6144, this.sheet, 0)
  private readonly wide = new LightMap(65_536, this.sheet, 1)
  private readonly dir = new THREE.Vector3()
  private readonly shown = new THREE.Vector3(0, -1, 0)
  private readonly wind = new THREE.Vector2(1, 0)
  private busy = false
  private wait = 0
  private seen = -1

  constructor(render: RenderService) {
    this.render = render
    const sun = render.sun as unknown as { colorNode: N | null }
    if (sun.colorNode) sun.colorNode = sun.colorNode.mul(this.sunAt(positionWorld))
  }

  /** How much of the sun reaches a point in shader world space, 0..1. */
  sunAt(pos: N): N {
    const eye = this.render.environment.u.eye
    const y = pos.y.add(horizonDrop(pos.xz.sub(eye.xz)))
    const lit = (m: LightMap) => {
      const r = m.read(pos.xz)
      return { lit: smoothstep(r.value.y.negate(), r.value.y, y.sub(r.value.x)), inside: r.inside }
    }
    const [a, b] = [lit(this.near), lit(this.wide)]
    return mix(mix(1, b.lit, b.inside), a.lit, a.inside)
  }

  /** How much of the sky is visible from the ground at a point, 0..1. */
  openSky(xz: N): N {
    const [a, b] = [this.near.read(xz), this.wide.read(xz)]
    return saturate(mix(mix(1, b.value.z, b.inside), a.value.z, a.inside))
  }

  /** How exposed to the wind water is at a point in shader world space, 0..1. */
  exposure(xz: N): N {
    const [a, b] = [this.near.read(xz), this.wide.read(xz)]
    return mix(mix(1, b.value.w, b.inside), a.value.w, a.inside)
  }

  /** The same at a world position, for floating things. */
  exposureAt(x: number, z: number): number {
    for (const m of [this.near, this.wide]) {
      const e = m.exposure
      const fx = ((x - m.shownX) / m.size) * CELL
      const fz = ((z - m.shownZ) / m.size) * CELL
      if (!e || !(fx > 8 && fz > 8 && fx < CELL - 8 && fz < CELL - 8)) continue
      const i = Math.floor(fx)
      const j = Math.floor(fz)
      const k = j * SIDE + i
      const [u, v] = [fx - i, fz - j]
      return ((e[k] * (1 - u) + e[k + 1] * u) * (1 - v) + (e[k + SIDE] * (1 - u) + e[k + SIDE + 1] * u) * v) / 255
    }
    return 1
  }

  /** Follow the camera and the sun. `tiles` must cover the ground around the camera. */
  update(dt: number, tiles: LandNode[], loaded: number) {
    const o = this.render.root.position
    for (const m of [this.near, this.wide]) {
      if (!Number.isNaN(m.shownX)) m.center.value.set(m.shownX + m.size / 2 + o.x, m.shownZ + m.size / 2 + o.z)
    }
    this.wait -= dt
    if (this.busy || this.wait > 0) return
    const p = this.render.view.position
    const env = this.render.environment
    this.dir.copy(env.keyDirection)
    const moved = [this.near, this.wide].some((m) => {
      const [x, z] = corner(m, p)
      return x !== m.x || z !== m.z
    })
    const blown = Math.abs(env.wind.direction.angle() - this.wind.angle()) > 0.35
    const turned = blown || this.dir.angleTo(this.shown) > 0.006
    if (!moved && !turned && this.seen === loaded) return
    // New tiles sharpen the picture, but there's no hurry unless something else changed too.
    this.wait = moved || turned ? 0.25 : 1.2
    void this.compute(tiles, moved || this.seen !== loaded, p)
    this.seen = loaded
  }

  private async compute(tiles: LandNode[], land: boolean, p: THREE.Vector3) {
    this.busy = true
    try {
      const sun: [number, number, number] = [this.dir.x, this.dir.y, this.dir.z]
      this.shown.copy(this.dir)
      this.wind.copy(this.render.environment.wind.direction)
      const wind: [number, number] = [this.wind.x, this.wind.y]
      const maps = [this.wide, this.near]
      if (land)
        for (const m of maps) {
          ;[m.x, m.z] = corner(m, p)
          fill(m, tiles)
          // Spread the work over frames.
          await new Promise((r) => setTimeout(r, 0))
        }
      let outer: LightJob['outer'] = null
      for (const m of maps) {
        const [x, z] = [m.x, m.z]
        const water = { wet: m.wet, wind, outer: m === this.near ? this.wide.exposure : null }
        const r = await landPool().light({ heights: m.heights, cells: CELL, size: m.size, x, z, sun, outer, sky: land || !m.sky, water })
        m.show(r, x, z)
        outer = { heights: m.heights, cells: CELL, size: m.size, x, z, shadow: r.shadow }
      }
    } catch (e) {
      console.warn('Land: could not compute mountain shadows.', e)
    } finally {
      this.busy = false
    }
  }

  /** Resolves when the light matches the land in view. */
  async settled(tiles: LandNode[], loaded: number) {
    while (this.busy) await new Promise((r) => setTimeout(r, 5))
    this.wait = 0
    this.seen = -2
    this.update(0, tiles, loaded)
    while (this.busy) await new Promise((r) => setTimeout(r, 5))
    this.update(0, tiles, loaded)
  }

  dispose() {
    this.sheet.texture.dispose()
  }
}

/** Snapped, so a map only changes when the camera has gone some way. */
function corner(m: LightMap, p: THREE.Vector3): [number, number] {
  const s = m.size / 8
  return [Math.round(p.x / s) * s - m.size / 2, Math.round(p.z / s) * s - m.size / 2]
}

/** Copy the heights of loaded tiles into a map. */
function fill(m: LightMap, tiles: LandNode[]) {
  const n = CELL + 1
  const s = m.size / CELL
  for (const t of tiles) {
    if (!t.data) continue
    const i0 = Math.max(0, Math.ceil((t.x - m.x) / s))
    const i1 = Math.min(CELL, Math.floor((t.x + t.size - m.x) / s))
    const j0 = Math.max(0, Math.ceil((t.z - m.z) / s))
    const j1 = Math.min(CELL, Math.floor((t.z + t.size - m.z) / s))
    const k = CELLS / t.size
    const { heights, water } = t.data
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const [fx, fz] = [(m.x + i * s - t.x) * k, (m.z + j * s - t.z) * k]
        const y = heightOnGrid(heights, VERTS, fx, fz)
        const at = j * n + i
        const level = water ? water[Math.round(fz) * VERTS + Math.round(fx)] : DRY
        // Light falls on the water's surface, not on the bed below it.
        m.wet[at] = level > y ? 1 : 0
        m.heights[at] = Math.max(y, level)
      }
  }
}
