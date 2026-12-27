import { hash01, Rng } from '@gf/core'
import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { CleanElevation } from '../src/geo/clean.ts'
import { ElevationTiles } from '../src/geo/elevation.ts'
import { createFetcher } from '../src/geo/fetcher.ts'
import { mercToGeo, mercU, mercV, pixelSize, zoomFor } from '../src/geo/mercator.ts'
import { decodePng, encodePng } from '../src/geo/png.ts'
import { bicubic, blur, components, distanceTo, fillPits, maskOf, nearest } from '../src/geo/raster.ts'
import { drainage, gather, riverWidth, runoff } from '../src/geo/streams.ts'
import { surveyOf } from './geo-island.ts'

const W = 61
const H = 47
const cells = W * H
const spots = (share: number, seed: number) => maskOf(cells, (i) => hash01(i, seed) < share)

describe('grids', () => {
  it('measure the distance to the nearest mark exactly', () => {
    for (const share of [0.3, 0.01, 0.0007]) {
      const mask = spots(share, 3)
      const marks = Array.from(mask.keys()).filter((i) => mask[i])
      const d = distanceTo(mask, W, H)
      const at = nearest(mask, W, H)
      for (let i = 0; i < cells; i += 7) {
        const true_ = Math.min(...marks.map((m) => Math.hypot((m % W) - (i % W), Math.floor(m / W) - Math.floor(i / W))))
        expect(d[i]).toBeCloseTo(true_, 3)
        expect(Math.hypot((at[i] % W) - (i % W), Math.floor(at[i] / W) - Math.floor(i / W))).toBeCloseTo(true_, 9)
      }
    }
    expect(nearest(new Uint8Array(cells), W, H)[5]).toBe(-1)
  })
  it('blur without shifting or losing anything', () => {
    const a = new Float32Array(cells)
    a[20 * W + 30] = 100
    const b = blur(a, W, H, 3)
    expect(b.reduce((x, y) => x + y)).toBeCloseTo(100, 2)
    expect(b.indexOf(Math.max(...b))).toBe(20 * W + 30)
    expect(blur(new Float32Array(cells).fill(7), W, H, 5)[0]).toBeCloseTo(7, 4)
  })
  it('group touching cells', () => {
    const rows = ['##..#', '.#...', '...##', '#..#.']
    const mask = Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0))
    expect(components(mask, 5, 4).sizes.slice(1).sort()).toEqual([1, 1, 3, 3])
    expect(
      components(
        Uint8Array.from('#.#.#.#.#', (c) => (c === '#' ? 1 : 0)),
        3,
        3,
        true,
      ).sizes.slice(1),
    ).toEqual([5])
  })
  it('fill holes but leave valleys', () => {
    const n = 80
    const hole = Float32Array.from({ length: n * n }, (_, i) => (Math.hypot((i % n) - 40, Math.floor(i / n) - 40) < 5 ? -30 : 10))
    expect(Math.min(...fillPits(hole, n, n, 16))).toBe(10)
    const valley = Float32Array.from({ length: n * n }, (_, i) => (Math.abs((i % n) - 40) < 5 ? -30 : 10))
    expect(fillPits(valley, n, n, 16)).toEqual(valley)
  })
  it('read between samples without overshooting a straight slope', () => {
    const ramp = Float32Array.from({ length: cells }, (_, i) => (i % W) * 2 + Math.floor(i / W) * 3)
    expect(bicubic(ramp, W, H, 10.25, 20.75)).toBeCloseTo(10.25 * 2 + 20.75 * 3, 4)
    const rough = Float32Array.from({ length: cells }, (_, i) => hash01(i, 1))
    expect(bicubic(rough, W, H, 10, 20)).toBeCloseTo(rough[20 * W + 10], 5)
  })
})

describe('water running downhill', () => {
  const n = 64
  it('gathers in the valley and leaves at the bottom', () => {
    // A valley along x = 32 that falls southward, with a hollow in it.
    const h = Float32Array.from(
      { length: n * n },
      (_, i) => Math.abs((i % n) - 32) * 2 + (n - Math.floor(i / n)) * 0.5 - (i === 30 * n + 32 ? 6 : 0),
    )
    const d = drainage(h, n, new Uint8Array(n * n))
    const total = gather(d, new Float32Array(n * n).fill(1))
    expect(d.filled[30 * n + 32]).toBeGreaterThan(h[30 * n + 32])
    expect(total[60 * n + 32]).toBeGreaterThan(55 * 55)
    // Nothing runs in circles: every drop leaves over the edge.
    let out = 0
    for (let i = 0; i < d.to.length; i++) if (d.to[i] < 0) out += total[i]
    expect(out).toBe(n * n)
  })
  it('makes rivers of a believable size', () => {
    // The Thames in London carries about 66 cubic meters a second and was over 100 m wide before it was walled in.
    expect(riverWidth(66)).toBeGreaterThan(60)
    expect(riverWidth(66)).toBeLessThan(140)
    expect(riverWidth(0.05)).toBeLessThan(5)
    // Of 1100 mm in New England about half runs off. In a desert nothing does.
    expect(runoff(1100, 9)).toBeGreaterThan(400)
    expect(runoff(1100, 9)).toBeLessThan(700)
    expect(runoff(80, 25)).toBeLessThan(5)
  })
})

describe('map tiles', () => {
  it('convert there and back', () => {
    for (const [lat, lon] of [
      [62.1, 7.1],
      [-54.8, -68.3],
      [0, 179.9],
    ]) {
      const g = mercToGeo(mercU(lon), mercV(lat))
      expect(g.lat).toBeCloseTo(lat, 10)
      expect(g.lon).toBeCloseTo(lon, 10)
    }
    expect(pixelSize(0, 0)).toBeCloseTo(156543.03, 1)
    expect(pixelSize(zoomFor(10, 45), 45)).toBeLessThan(10.5)
  })
  it('decode every way a PNG can store its rows', () => {
    const [width, height] = [9, 5]
    const rng = new Rng(4)
    for (const channels of [1, 3, 4]) {
      const data = Uint8Array.from({ length: width * height * channels }, () => rng.int(0, 255))
      expect(decodePng(encodePng({ width, height, channels, data })).data).toEqual(data)
      // The five filters of the PNG standard, one per row.
      const png = encodePng({ width, height, channels, data })
      const stride = width * channels
      const raw = new Uint8Array((stride + 1) * height)
      const px = (x: number, y: number) => (x < 0 || y < 0 ? 0 : data[y * stride + x])
      for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = y
        for (let x = 0; x < stride; x++) {
          const [a, b, c] = [px(x - channels, y), px(x, y - 1), x < channels ? 0 : px(x - channels, y - 1)]
          const p = a + b - c
          const paeth =
            Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c
          raw[y * (stride + 1) + 1 + x] = px(x, y) - [0, a, b, (a + b) >> 1, paeth][y]
        }
      }
      const body = zlibSync(raw)
      const file = new Uint8Array(33 + 12 + body.length + 12)
      file.set(png.subarray(0, 33))
      new DataView(file.buffer).setUint32(33, body.length)
      file.set([0x49, 0x44, 0x41, 0x54], 37)
      file.set(body, 41)
      file.set(png.subarray(png.length - 12), 45 + body.length)
      expect(decodePng(file).data).toEqual(data)
    }
    expect(() => decodePng(new Uint8Array(50))).toThrow('Not a PNG')
  })
  it('lose the mistakes of the surveys and nothing else', async () => {
    // Hills with a hairline ridge, a wild value, and two surveys that disagree by two meters.
    const z = 12
    const [x0, y0] = [Math.floor(mercU(10) * 256 * 2 ** z), Math.floor(mercV(50) * 256 * 2 ** z)]
    const [tx, ty] = [Math.floor(x0 / 256), Math.floor(y0 / 256)]
    const hills = (x: number, y: number) => 200 + 30 * Math.sin(x / 37) * Math.cos(y / 29)
    const get = surveyOf((_, __, zoom, x, y) => {
      const k = 2 ** (z - zoom)
      const h = hills((x + 0.5) * k, (y + 0.5) * k)
      if (zoom !== z) return h
      const [u, v] = [x - tx * 256, y - ty * 256]
      return h + (v === 60 ? 1.5 : 0) + (u === 100 && v === 150 ? -400 : 0) + (u > 180 ? 2 : 0)
    })
    const raw = new ElevationTiles({ fetch: get })
    const [before, after] = await Promise.all([raw.get(z, tx, ty), new CleanElevation(raw).get(z, tx, ty)])
    const truth = (i: number) => hills(tx * 256 + (i % 256) + 0.5, ty * 256 + Math.floor(i / 256) + 0.5)
    const i = (u: number, v: number) => v * 256 + u
    expect(before[i(100, 150)]).toBeLessThan(-100)
    expect(after[i(100, 150)]).toBeCloseTo(truth(i(100, 150)), 0)
    expect(Math.abs(before[i(50, 60)] - truth(i(50, 60)))).toBeGreaterThan(1.4)
    expect(Math.abs(after[i(50, 60)] - truth(i(50, 60)))).toBeLessThan(0.3)
    // The step is still two meters high, but nobody would notice it any more.
    const jump = (h: Float32Array) => h[i(181, 120)] - h[i(180, 120)] - (truth(i(181, 120)) - truth(i(180, 120)))
    expect(jump(before)).toBeCloseTo(2, 1)
    expect(Math.abs(jump(after))).toBeLessThan(0.4)
    expect(after[i(20, 200)]).toBe(before[i(20, 200)])
  })
})

describe('downloads', () => {
  const answer = (status: number, text = 'x') => new Response(status === 200 ? text : null, { status })
  it('ask once for many callers and never too many at once', async () => {
    let active = 0
    let most = 0
    let asked = 0
    const get = createFetcher({
      parallel: 3,
      cache: null,
      fetch: async () => {
        asked++
        most = Math.max(most, ++active)
        await new Promise((r) => setTimeout(r, 2))
        active--
        return answer(200)
      },
    })
    await Promise.all(Array.from({ length: 20 }, (_, i) => get(`tile-${i % 10}`)))
    expect(asked).toBe(10)
    expect(most).toBe(3)
  })
  it('try again after a failure, and report files that do not exist', async () => {
    let asked = 0
    const shaky = createFetcher({ cache: null, fetch: async () => (++asked < 2 ? answer(503) : answer(200, 'land')) })
    expect(new TextDecoder().decode((await shaky('a')) as Uint8Array)).toBe('land')
    expect(asked).toBe(2)
    expect(await createFetcher({ cache: null, fetch: async () => answer(404) })('b')).toBeNull()
    await expect(createFetcher({ cache: null, retries: 0, fetch: async () => answer(500) })('c')).rejects.toThrow('500')
  })
  it('let one caller give up without spoiling it for the others', async () => {
    const get = createFetcher({ cache: null, fetch: () => new Promise((r) => setTimeout(() => r(answer(200)), 5)) })
    const stop = new AbortController()
    const [a, b] = [get('tile', stop.signal), get('tile')]
    stop.abort()
    await expect(a).rejects.toThrow()
    expect(await b).toHaveLength(1)
  })
})
