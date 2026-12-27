import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { Environment, sunAndMoonAt } from '../src/environment.ts'
import { noiseAtCpu } from '../src/noise-texture.ts'
import { ImageSky } from '../src/sky/image-sky.ts'
import { paintSun } from '../src/sky/panorama.ts'

const zero = new THREE.Vector3()
const lum = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
/** Brightness of a gray card on the ground as the camera shows it. */
const card = (e: Environment) =>
  (0.18 / Math.PI) * (lum(e.ambient) + e.keyIntensity * lum(e.keyColor) * Math.max(0, e.keyDirection.y)) * e.exposure

function at(hour: number, change: (e: Environment) => void = () => {}): Environment {
  const e = new Environment()
  const { sun, moon } = sunAndMoonAt(hour)
  e.sunDirection.copy(sun)
  e.moonDirection.copy(moon)
  change(e)
  e.rebuildSky()
  e.update(0.016, zero)
  return e
}

describe('the day', () => {
  it('puts the sun at its highest at noon and below the ground at midnight', () => {
    const heights = [0, 6.5, 12, 17.5].map((h) => sunAndMoonAt(h).sun.y)
    expect(heights[2]).toBeGreaterThan(heights[1])
    expect(heights[2]).toBeGreaterThan(heights[3])
    expect(heights[0]).toBeLessThan(-0.5)
    expect(sunAndMoonAt(0).moon.y).toBeGreaterThan(0.3)
  })

  it('looks darker as night falls, but never black', () => {
    const [noon, dusk, night] = [12, 18, 0].map((h) => card(at(h)))
    expect(dusk).toBeLessThan(noon)
    expect(night).toBeLessThan(noon * 0.45)
    expect(night).toBeGreaterThan(noon * 0.03)
  })

  it('takes color from the picture only at night', () => {
    expect(at(12).darkness).toBe(0)
    expect(at(0).darkness).toBeGreaterThan(0.8)
  })

  it('reddens the sun near the horizon', () => {
    const noon = at(12).keyColor
    const evening = at(17.6).keyColor
    expect(evening.b / evening.r).toBeLessThan((noon.b / noon.r) * 0.7)
  })

  it('keeps light above the horizon so shadows stay finite', () => {
    const e = at(12, (x) => x.sunDirection.set(1, -0.03, 0).normalize())
    expect(e.keyDirection.y).toBeGreaterThan(0)
  })
})

describe('weather', () => {
  it('trades sunlight for even gray light under a closed sky', () => {
    const clear = at(12, (e) => (e.clouds.cover = 0.2))
    const gray = at(12, (e) => (e.clouds.cover = 1))
    expect(gray.keyIntensity).toBeLessThan(clear.keyIntensity * 0.2)
    expect(gray.u.cloudShade.value).toBeCloseTo(0, 5)
    const blue = (e: Environment) => e.ambient.b / e.ambient.r
    expect(blue(gray)).toBeLessThan(blue(clear))
  })

  it('lets less light through a storm than through plain cloud', () => {
    const plain = at(12, (e) => Object.assign(e.clouds, { cover: 1, density: 1 }))
    const storm = at(12, (e) => Object.assign(e.clouds, { cover: 1, density: 2.4 }))
    expect(lum(storm.ambient)).toBeLessThan(lum(plain.ambient) * 0.5)
  })

  it('moves clouds by travel, so a change of wind speed never makes them jump', () => {
    const e = at(12)
    e.wind.speed = 5
    for (let i = 0; i < 100; i++) e.update(0.1, zero)
    const before = e.u.windOffset.value.x
    e.wind.speed = 50
    e.update(0.1, zero)
    expect(Math.abs(e.u.windOffset.value.x - before)).toBeLessThanOrEqual(5.001)
  })

  it('opens in a gap between clouds, so the ground at the start is sunlit around noon', () => {
    // The same lookup as the shader: where the line from the ground to the sun meets the cloud layer.
    const shade = (e: Environment) => {
      const { keyDir, cloudHeight, cloudTile, cloudCover, windOffset } = e.u
      const reach = (cloudHeight.value + cloudTile.value * 0.02) / keyDir.value.y
      const u = (keyDir.value.x * reach - windOffset.value.x * 4) / cloudTile.value
      const v = (keyDir.value.z * reach - windOffset.value.y * 4) / cloudTile.value
      const edge = 0.74 + (0.2 - 0.74) * cloudCover.value
      return (noiseAtCpu(u, v, 0) * 0.62 + noiseAtCpu(u * 2 + 0.37, v * 2 + 0.37, 1) * 0.38 - edge) / 0.2
    }
    for (const hour of [10, 11, 12, 13, 14]) expect(shade(at(hour))).toBeLessThan(0)
  })

  it('keeps the cloud pattern on a power of two, so it lines up when the origin moves', () => {
    for (const scale of [900, 2600, 7000]) {
      const e = at(12, (x) => (x.clouds.scale = scale))
      expect(Math.log2(e.u.cloudTile.value) % 1).toBe(0)
    }
  })
})

describe('a picture as the sky', () => {
  const picture = () => {
    const p = { width: 128, height: 64, data: new Float32Array(128 * 64 * 3).fill(0.4) }
    paintSun(p, [0.5, 0.5, Math.SQRT1_2], [40, 32, 22])
    return p
  }
  const lit = (options = {}) =>
    at(12, (e) => {
      e.image = new ImageSky(picture(), options)
    })

  it('takes the direction and color of the light from the picture', () => {
    const e = lit()
    expect(e.keyDirection.dot(new THREE.Vector3(0.5, 0.5, Math.SQRT1_2))).toBeGreaterThan(0.999)
    expect(e.keyColor.r).toBeGreaterThan(e.keyColor.b * 1.4)
  })

  it('turns the light along with the picture', () => {
    const e = lit({ rotation: Math.PI / 2 })
    expect(e.keyDirection.x).toBeCloseTo(-Math.SQRT1_2, 1)
    expect(e.keyDirection.y).toBeCloseTo(0.5, 1)
    expect(e.keyDirection.z).toBeCloseTo(0.5, 1)
  })

  it('scales any file to the brightness asked for', () => {
    const full = lit({ brightness: 1 })
    const dim = lit({ brightness: 0.1 })
    expect(dim.keyIntensity / full.keyIntensity).toBeCloseTo(0.1, 3)
    expect(lum(dim.ambient) / lum(full.ambient)).toBeCloseTo(0.1, 2)
    expect(dim.exposure).toBeGreaterThan(full.exposure)
  })
})
