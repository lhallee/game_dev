import { describe, expect, it } from 'vitest'
import type { RGB } from '../src/sky/atmosphere.ts'
import {
  findSun,
  type Panorama,
  packRgb9e5,
  paintSun,
  panoramaDirection,
  pixelArea,
  readHdr,
  samplePanorama,
  shrink,
  writeHdr,
} from '../src/sky/panorama.ts'

const make = (width: number, f: (d: number[], x: number, y: number) => RGB): Panorama => {
  const height = width >> 1
  const data = new Float32Array(width * height * 3)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(f(panoramaDirection({ width, height }, x, y), x, y), (y * width + x) * 3)
  return { width, height, data }
}
const unit = (v: number[]) => v.map((x) => x / Math.hypot(...v)) as [number, number, number]
const degrees = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI
const daySky = make(512, (d) => (d[1] > 0 ? [0.4 + d[1] * 0.1, 0.6, 1] : [0.2, 0.18, 0.15]))

describe('panorama', () => {
  it('covers the whole sphere exactly once', () => {
    let sum = 0
    for (let y = 0; y < 64; y++) sum += pixelArea({ width: 128, height: 64 }, y) * 128
    expect(sum).toBeCloseTo(Math.PI * 4, 6)
  })

  it('finds the sun, its strength, and its color', () => {
    const p = shrink(daySky, 512, 256)
    const at = unit([-0.5, 0.4, 0.7])
    paintSun(p, at, [4, 3.4, 2.2])
    const sun = findSun(p)
    expect(sun).not.toBeNull()
    if (!sun) return
    expect(degrees(sun.direction, at)).toBeLessThan(0.3)
    expect(sun.light[0]).toBeCloseTo(4, 1)
    expect(sun.light[1]).toBeCloseTo(3.4, 1)
    expect(sun.light[2]).toBeCloseTo(2.2, 1)
  })

  it('finds a sun that sits on the wrap-around seam', () => {
    const p = shrink(daySky, 512, 256)
    const at = unit([-1, 0.12, 0.0001])
    paintSun(p, at, [2, 1, 0.4])
    const sun = findSun(p)
    expect(sun && degrees(sun.direction, at)).toBeLessThan(0.3)
  })

  it('says there is no sun on an overcast day', () => {
    expect(findSun(make(256, (d) => [0.5 + d[1] * 0.4, 0.5 + d[1] * 0.4, 0.55 + d[1] * 0.4]))).toBeNull()
  })

  it('splits light between sun and sky without losing any', () => {
    const p = shrink(daySky, 512, 256)
    paintSun(p, unit([0.3, 0.8, -0.2]), [5, 5, 5])
    const sun = findSun(p)
    if (!sun) throw new Error('no sun')
    const total = (q: Panorama) => {
      let s = 0
      for (let y = 0; y < q.height; y++) for (let x = 0; x < q.width; x++) s += q.data[(y * q.width + x) * 3 + 1] * pixelArea(q, y)
      return s
    }
    expect(total(shrink(p, 512, 256, sun.limit, sun.direction)) + sun.light[1]).toBeCloseTo(total(p), 2)
  })

  it('looks up directions smoothly across the seam', () => {
    const p = make(64, (_d, x) => [x === 0 ? 1 : x === 63 ? 3 : 0, 0, 0])
    expect(samplePanorama(p, Math.PI, 0)[0]).toBeCloseTo(2, 5)
    expect(samplePanorama(p, -Math.PI, 0)[0]).toBeCloseTo(2, 5)
  })
})

describe('hdr files', () => {
  const close = (a: Panorama, b: Panorama) => {
    expect(b.width).toBe(a.width)
    expect(b.height).toBe(a.height)
    for (let i = 0; i < a.data.length; i += 3) {
      const top = Math.max(a.data[i], a.data[i + 1], a.data[i + 2])
      for (let c = 0; c < 3; c++)
        if (Math.abs(a.data[i + c] - b.data[i + c]) > top / 200)
          throw new Error(`pixel ${i / 3} channel ${c}: ${a.data[i + c]} became ${b.data[i + c]}`)
    }
  }
  it('survive a round trip, from starlight to the sun', () => {
    let n = 1
    const noise = () => {
      n = (n * 16807) % 2147483647
      return n / 2147483647
    }
    const p = make(256, (d) => (d[1] > 0.5 ? [0.5, 0.5, 0.5] : [noise() * 1e-3, noise() * 60000, noise()]))
    close(p, readHdr(writeHdr(p)))
  })
  it('pack flat areas small', () => {
    const p = make(512, () => [0.25, 0.5, 1])
    expect(writeHdr(p).length).toBeLessThan(512 * 256 * 0.2)
    close(p, readHdr(writeHdr(p)))
  })
  it('work when too narrow to pack', () => {
    const p = make(4, (_d, x, y) => [x + 1, y + 1, 0.5])
    close(p, readHdr(writeHdr(p)))
  })
  it('explain what is wrong with a bad file', () => {
    expect(() => readHdr(new TextEncoder().encode('hello'))).toThrow('Not a Radiance')
    const good = writeHdr(make(64, (d) => [d[0] + 1, d[1] + 1, 1]))
    expect(() => readHdr(good.slice(0, good.length >> 1))).toThrow('cut short')
  })
})

describe('packRgb9e5', () => {
  const unpack = (v: number) => {
    const f = 2 ** ((v >>> 27) - 24)
    return [(v & 511) * f, ((v >>> 9) & 511) * f, ((v >>> 18) & 511) * f]
  }
  it('keeps every color within half a percent of its brightest channel', () => {
    for (const c of [
      [1, 1, 1],
      [0.001, 0.0004, 0.0007],
      [65000, 100, 3],
      [0.9999, 0.5, 0.25],
      [511.9, 2, 0],
    ]) {
      const u = unpack(packRgb9e5(c[0], c[1], c[2]))
      for (let i = 0; i < 3; i++) expect(Math.abs(u[i] - c[i])).toBeLessThanOrEqual(Math.max(...c) * 0.005)
    }
  })
  it('handles black, negative, and huge values', () => {
    expect(packRgb9e5(0, 0, 0)).toBe(0)
    expect(unpack(packRgb9e5(-1, 1e9, Number.NaN))[0]).toBe(0)
    expect(unpack(packRgb9e5(-1, 1e9, Number.NaN))[1]).toBeGreaterThan(65000)
  })
})
