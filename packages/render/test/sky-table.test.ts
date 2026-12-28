import * as THREE from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { Environment, sunAndMoonAt } from '../src/environment.ts'
import { Atmosphere, SKY_H, SKY_W, skyIrradiance } from '../src/sky/atmosphere.ts'
import { SkyTable } from '../src/sky/table.ts'

const air = new Atmosphere()
const zero = new THREE.Vector3()
const height = (degrees: number) => Math.sin(degrees * THREE.MathUtils.DEG2RAD)

/** Counts the rows that are built, and tells how many there were since it was last asked. */
function counted(on: Atmosphere) {
  const build = on.buildSky.bind(on)
  let rows = 0
  on.buildSky = (sky, sine, km, from = 0, to = SKY_H) => {
    rows += to - from
    build(sky, sine, km, from, to)
  }
  return () => {
    const n = rows
    rows = 0
    return n
  }
}

describe('a table of the sky', () => {
  it('holds the numbers that three would write for the graphics card', () => {
    const t = new SkyTable()
    const values = Float32Array.from({ length: SKY_W * SKY_H * 4 }, (_, i) => (i % 97 === 0 ? 0 : 10 ** (-9 + (i % 1531) / 100)))
    t.copy((data) => data.set(values))
    const packed = t.texture.image.data as unknown as Uint16Array
    let wrong = 0
    for (let i = 0; i < values.length; i++) if (packed[i] !== THREE.DataUtils.toHalfFloat(Math.min(values[i], 65504))) wrong++
    expect(wrong).toBe(0)
  })

  it('is as bright as the sky it was built from', () => {
    const t = new SkyTable()
    t.jump(air, height(40), 0)
    expect(t.light).toEqual(skyIrradiance(t.data))
    // Air scatters blue light the most.
    expect(t.light[2]).toBeGreaterThan(t.light[0] * 2)
  })

  it('follows a slow sun a few rows at a time, and rests when it stands still', () => {
    const own = new Atmosphere()
    const rows = counted(own)
    const t = new SkyTable()
    t.jump(own, height(30), 0)
    rows()
    expect(t.follow(own, height(30), 0)).toBe(false)
    expect(rows()).toBe(0)
    const before = t.texture.version
    let frames = 1
    while (!t.follow(own, height(30.1), 0)) {
      frames++
      expect(rows()).toBeLessThanOrEqual(4)
      expect(t.texture.version).toBe(before)
    }
    expect(frames).toBe(24)
    expect(t.texture.version).toBe(before + 1)
    const whole = new SkyTable()
    whole.jump(own, height(30.1), 0)
    expect(t.data).toEqual(whole.data)
  })

  it('hurries while the day flies by, so that the light never jumps', () => {
    const t = new SkyTable()
    t.jump(air, height(60), 0)
    let last = t.light[2]
    const steps: number[] = []
    // From high in the sky to a low ten degrees in four seconds.
    for (let frame = 0; frame < 240; frame++)
      if (t.follow(air, height(60 - frame * 0.21), 0)) {
        steps.push(last / t.light[2])
        last = t.light[2]
      }
    expect(steps.length).toBeGreaterThan(35)
    // At the pace of a slow day it would be a tenth and more each time.
    expect(Math.max(...steps)).toBeLessThan(1.06)
  })
})

describe('the sky at night', () => {
  it('never builds more than a few rows in a frame, with both the sun and the moon moving', () => {
    const e = new Environment()
    const rows = counted(e.atmosphere)
    const go = (hour: number) => {
      const { sun, moon } = sunAndMoonAt(hour)
      e.sunDirection.copy(sun)
      e.moonDirection.copy(moon)
    }
    go(18)
    e.rebuildSky()
    expect(rows()).toBe(SKY_H * 2)
    let most = 0
    for (let frame = 0; frame < 600; frame++) {
      // A day in half an hour.
      go(18 + (frame / 60) * (24 / 1800))
      e.update(1 / 60, zero)
      most = Math.max(most, rows())
    }
    expect(most).toBeGreaterThan(0)
    expect(most).toBeLessThanOrEqual(8)
  })
})
