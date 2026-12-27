import * as THREE from 'three/webgpu'
import { asin, atan, clamp, dFdx, dFdy, dot, length, log2, luminance, max, min, type N, select, texture, uniform, vec2 } from '../tsl.ts'
import { SKY_H, SKY_W, skyRowElevation } from './atmosphere.ts'
import { findSun, type Panorama, type PanoramaSun, packRgb9e5, readHdr, SUN_REACH, samplePanorama, shrink } from './panorama.ts'

export interface ImageSkyOptions {
  /** Turns the picture around the vertical axis, in radians. */
  rotation?: number
  /**
   * How bright the scene is next to a clear noon: 1 is noon, 0.2 is dusk, 0.01
   * is moonlight. Files use arbitrary units, so this is how they get a real
   * one. Pass `null` to trust the file's own values.
   */
  brightness?: number | null
  /** Where the sky starts above the trees and hills in the picture, in degrees. Fog takes its color from here. */
  horizon?: number
  /** Larger pictures are shrunk to this width. 4096 takes 43 MB of video memory. */
  maxWidth?: number
}

/**
 * An HDRI panorama used as the sky and as the scene's light. The sun is found
 * in the picture and becomes the real sun, with real shadows; the rest lights
 * the scene from all around and colors the fog.
 *
 *     render.setSky(await ImageSky.load('/sky/dusk.hdr', { brightness: 0.3 }))
 */
export class ImageSky {
  readonly sun: PanoramaSun | null
  readonly texture: THREE.DataTexture
  readonly options: Required<Omit<ImageSkyOptions, 'brightness'>> & { brightness: number | null }
  /** Multiplies every value in the picture. The environment sets it from `brightness`. */
  gain = 1
  private readonly u = { gain: uniform(1), turn: uniform(0), limit: uniform(1e9), sun: uniform(new THREE.Vector3(0, 1, 0)) }
  private readonly small: Panorama

  constructor(picture: Panorama, options: ImageSkyOptions = {}) {
    this.options = { rotation: 0, brightness: 1, horizon: 2, maxWidth: 4096, ...options }
    let p = picture
    while (p.width > this.options.maxWidth) p = shrink(p, p.width >> 1, p.height >> 1)
    this.sun = findSun(p)
    this.small = shrink(p, Math.min(128, p.width), Math.min(512, p.height), this.sun?.limit, this.sun?.direction)
    this.texture = makeTexture(p)
    if (this.sun) {
      this.u.limit.value = this.sun.limit
      ;(this.u.sun.value as THREE.Vector3).fromArray(this.sun.direction)
    }
  }

  static async load(url: string, options?: ImageSkyOptions): Promise<ImageSky> {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Could not load the sky ${url}: ${res.status} ${res.statusText}`)
    return new ImageSky(readHdr(new Uint8Array(await res.arrayBuffer())), options)
  }

  /** Where the picture's sun is in the world, after turning. */
  sunDirection(out: THREE.Vector3): THREE.Vector3 {
    if (this.sun) out.fromArray(this.sun.direction)
    else out.set(0.3, 0.9, 0.3).normalize()
    const { x, z } = out
    const c = Math.cos(this.options.rotation)
    const s = Math.sin(this.options.rotation)
    return out.set(x * c - z * s, out.y, x * s + z * c)
  }

  /** @internal Fill the sky table that fog and ambient light read. Columns go all the way around, starting opposite the sun. */
  _fillTable(out: Float32Array, sunDirection: THREE.Vector3) {
    const base = Math.atan2(sunDirection.z, sunDirection.x) - this.options.rotation
    const lowest = (this.options.horizon * Math.PI) / 180
    const c: [number, number, number] = [0, 0, 0]
    for (let y = 0; y < SKY_H; y++) {
      const el = Math.max(lowest, skyRowElevation(y))
      for (let x = 0; x < SKY_W; x++) {
        samplePanorama(this.small, base + ((x / (SKY_W - 1)) * 2 - 1) * Math.PI, el, c)
        const i = (y * SKY_W + x) * 4
        out[i] = c[0] * this.gain
        out[i + 1] = c[1] * this.gain
        out[i + 2] = c[2] * this.gain
        out[i + 3] = 1
      }
    }
  }

  /** @internal */
  _update() {
    this.u.gain.value = this.gain
    this.u.turn.value = this.options.rotation / (Math.PI * 2)
  }

  /** Light from a direction. Leave the sun out when lighting from the picture, because the real sun already gives that light. */
  color(dir: N, sun: boolean): N {
    const { u } = this
    const at = vec2(
      atan(dir.z, dir.x)
        .div(Math.PI * 2)
        .add(0.5)
        .sub(u.turn),
      asin(clamp(dir.y, -1, 1))
        .div(-Math.PI)
        .add(0.5),
    )
    // Pick the detail level from how fast the direction changes. Taking it from `at` would draw a line where the picture wraps around.
    const spread = max(length(dFdx(dir)), length(dFdy(dir)))
    const level = max(log2(max(spread.mul(this.texture.image.width / (Math.PI * 2)), 1e-6)), 0)
    const c = texture(this.texture).sample(at).level(level).rgb
    if (sun) return c.mul(u.gain)
    const turned = vec2(dir.x, dir.z)
    const a = u.turn.mul(-Math.PI * 2)
    const ca = a.cos()
    const sa = a.sin()
    const near = dot(vec2(turned.x.mul(ca).sub(turned.y.mul(sa)), turned.x.mul(sa).add(turned.y.mul(ca))), u.sun.xz).add(dir.y.mul(u.sun.y))
    const dim = min(u.limit.div(max(luminance(c), 1e-6)), 1)
    return c.mul(select(near.greaterThan(Math.cos(SUN_REACH)), dim, 1)).mul(u.gain)
  }

  dispose() {
    this.texture.dispose()
  }
}

function makeTexture(p: Panorama): THREE.DataTexture {
  const levels: { data: Uint32Array; width: number; height: number }[] = []
  for (let q = p; ; q = shrink(q, Math.max(1, q.width >> 1), Math.max(1, q.height >> 1))) {
    const data = new Uint32Array(q.width * q.height)
    for (let i = 0; i < data.length; i++) data[i] = packRgb9e5(q.data[i * 3], q.data[i * 3 + 1], q.data[i * 3 + 2])
    levels.push({ data, width: q.width, height: q.height })
    if (q.width === 1 && q.height === 1) break
  }
  const t = new THREE.DataTexture(levels[0].data as any, p.width, p.height, THREE.RGBFormat, THREE.UnsignedInt5999Type)
  t.mipmaps = levels as any
  t.wrapS = THREE.RepeatWrapping
  t.wrapT = THREE.ClampToEdgeWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.colorSpace = THREE.LinearSRGBColorSpace
  t.generateMipmaps = false
  t.name = 'Panorama'
  t.needsUpdate = true
  return t
}
