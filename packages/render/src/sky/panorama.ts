import { clamp, hypot } from '@gf/core'
import type { RGB } from './atmosphere.ts'

/**
 * A picture of the light arriving from every direction, in linear values with
 * no upper limit. This is what HDRI files hold. Row 0 is straight up and the
 * middle column faces +X, which is how other three.js apps show them.
 */
export interface Panorama {
  width: number
  height: number
  /** Three floats per pixel. */
  data: Float32Array
}

export interface PanoramaSun {
  /** Unit vector toward it. */
  direction: [number, number, number]
  /** Light it casts on a surface facing it. */
  light: RGB
  /** Pixels near it that are brighter than this belong to it, and the rest is sky. */
  limit: number
  /** Angular radius in radians. */
  radius: number
}

/** The sun can't be told from the glow around it beyond this angle, so the rest counts as sky. */
export const SUN_REACH = (12 * Math.PI) / 180

const brightness = (d: Float32Array, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]

/** Direction through the center of a pixel. */
export function panoramaDirection(p: { width: number; height: number }, x: number, y: number, out: [number, number, number] = [0, 0, 0]) {
  const a = ((x + 0.5) / p.width - 0.5) * Math.PI * 2
  const el = (0.5 - (y + 0.5) / p.height) * Math.PI
  out[0] = Math.cos(a) * Math.cos(el)
  out[1] = Math.sin(el)
  out[2] = Math.sin(a) * Math.cos(el)
  return out
}

/** Share of the full sphere that a pixel in row `y` covers, in steradians. Rows near the poles cover less. */
export function pixelArea(p: { width: number; height: number }, y: number): number {
  const top = (0.5 - y / p.height) * Math.PI
  const bottom = (0.5 - (y + 1) / p.height) * Math.PI
  return ((Math.PI * 2) / p.width) * (Math.sin(top) - Math.sin(bottom))
}

/**
 * Find the sun or another dominant light in a panorama. Picks the brightest
 * spot, then everything around it that stands far above the average sky.
 * Returns null when no single light stands out, as on an overcast day.
 */
export function findSun(p: Panorama): PanoramaSun | null {
  const { width, height, data } = p
  // Average into cells of about a degree, so one hot pixel can't pass for a sun.
  const cw = Math.min(360, width)
  const ch = Math.min(180, height)
  const cells = new Float32Array(cw * ch)
  const counts = new Float32Array(cw * ch)
  let total = 0
  for (let y = 0; y < height; y++) {
    const area = pixelArea(p, y)
    const cy = Math.floor((y * ch) / height) * cw
    for (let x = 0; x < width; x++) {
      const l = brightness(data, (y * width + x) * 3)
      const c = cy + Math.floor((x * cw) / width)
      cells[c] += l
      counts[c]++
      if (y < height / 2) total += l * area
    }
  }
  let best = 0
  let at = 0
  for (let i = 0; i < cells.length; i++) {
    const v = cells[i] / counts[i]
    if (v > best) {
      best = v
      at = i
    }
  }
  const mean = total / (Math.PI * 2)
  const seed = panoramaDirection({ width: cw, height: ch }, at % cw, Math.floor(at / cw))
  const d: [number, number, number] = [0, 0, 0]

  // The sun itself lifts the average, so measure the sky again without it.
  let limit = mean * 8
  for (let pass = 0; pass < 3; pass++) {
    let sky = 0
    for (let y = 0; y < height / 2; y++) {
      const area = pixelArea(p, y)
      for (let x = 0; x < width; x++) sky += Math.min(limit, brightness(data, (y * width + x) * 3)) * area
    }
    limit = Math.max(1e-6, (sky / (Math.PI * 2)) * 8)
  }

  const light: RGB = [0, 0, 0]
  const sum: [number, number, number] = [0, 0, 0]
  let size = 0
  let level = 0
  const near = Math.cos(SUN_REACH)
  for (let y = 0; y < height; y++) {
    const area = pixelArea(p, y)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const l = brightness(data, i)
      if (y < height / 2) level += Math.min(limit, l) * area * Math.sin((0.5 - (y + 0.5) / height) * Math.PI)
      if (l <= limit) continue
      panoramaDirection(p, x, y, d)
      if (d[0] * seed[0] + d[1] * seed[1] + d[2] * seed[2] < near) continue
      const above = 1 - limit / l
      for (let c = 0; c < 3; c++) {
        light[c] += data[i + c] * above * area
        sum[c] += d[c] * (l - limit) * area
      }
      size += area
    }
  }
  const strength = 0.2126 * light[0] + 0.7152 * light[1] + 0.0722 * light[2]
  if (strength < 0.06 * (level + strength)) return null
  const n = hypot(sum[0], sum[1], sum[2])
  return { direction: [sum[0] / n, sum[1] / n, sum[2] / n], light, limit, radius: Math.sqrt(size / Math.PI) }
}

/** A smaller copy, averaged so no light is lost. Needs whole-number ratios to be exact. */
export function shrink(p: Panorama, width: number, height: number, limit = Infinity, sun?: ArrayLike<number>): Panorama {
  const out = new Float32Array(width * height * 3)
  const weight = new Float32Array(width * height)
  const near = Math.cos(SUN_REACH)
  const d: [number, number, number] = [0, 0, 0]
  for (let y = 0; y < p.height; y++) {
    const oy = Math.floor((y * height) / p.height) * width
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 3
      const o = oy + Math.floor((x * width) / p.width)
      let k = 1
      if (sun && limit !== Infinity) {
        const l = brightness(p.data, i)
        if (l > limit) {
          panoramaDirection(p, x, y, d)
          if (d[0] * sun[0] + d[1] * sun[1] + d[2] * sun[2] > near) k = limit / l
        }
      }
      for (let c = 0; c < 3; c++) out[o * 3 + c] += p.data[i + c] * k
      weight[o]++
    }
  }
  for (let i = 0; i < weight.length; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] /= Math.max(1, weight[i])
  return { width, height, data: out }
}

/** Look up a direction, smoothly between pixels. */
export function samplePanorama(p: Panorama, azimuth: number, elevation: number, out: RGB = [0, 0, 0]): RGB {
  const x = (azimuth / (Math.PI * 2) + 0.5) * p.width - 0.5
  const y = clamp((0.5 - elevation / Math.PI) * p.height - 0.5, 0, p.height - 1)
  const x0 = Math.floor(x)
  const y0 = Math.min(p.height - 2, Math.floor(y))
  const fx = x - x0
  const fy = y - y0
  const xa = ((x0 % p.width) + p.width) % p.width
  const xb = (xa + 1) % p.width
  for (let c = 0; c < 3; c++) {
    const a = p.data[(y0 * p.width + xa) * 3 + c] * (1 - fx) + p.data[(y0 * p.width + xb) * 3 + c] * fx
    const b = p.data[((y0 + 1) * p.width + xa) * 3 + c] * (1 - fx) + p.data[((y0 + 1) * p.width + xb) * 3 + c] * fx
    out[c] = a * (1 - fy) + b * fy
  }
  return out
}

/** Read a Radiance `.hdr` file. */
export function readHdr(bytes: Uint8Array): Panorama {
  let at = 0
  const line = () => {
    let s = ''
    while (at < bytes.length && bytes[at] !== 10) s += String.fromCharCode(bytes[at++])
    at++
    return s.trim()
  }
  if (!line().startsWith('#?')) throw new Error('Not a Radiance .hdr file')
  let gain = 1
  for (let l = line(); l !== ''; l = line()) {
    if (at >= bytes.length) throw new Error('This .hdr file has no picture in it')
    if (l.startsWith('FORMAT=') && !l.includes('32-bit_rle_rgbe')) throw new Error(`Unsupported .hdr format: ${l}`)
    if (l.startsWith('EXPOSURE=')) gain /= Number(l.slice(9)) || 1
  }
  const size = /^-Y (\d+) \+X (\d+)$/.exec(line())
  if (!size) throw new Error('Only upright .hdr files are supported')
  const height = Number(size[1])
  const width = Number(size[2])
  const data = new Float32Array(width * height * 3)
  const row = new Uint8Array(width * 4)
  for (let y = 0; y < height; y++) {
    const packed = width >= 8 && width < 32768 && bytes[at] === 2 && bytes[at + 1] === 2 && (bytes[at + 2] << 8) + bytes[at + 3] === width
    if (packed) {
      at += 4
      // Each channel is stored on its own, as runs of one value and stretches of different ones.
      for (let c = 0; c < 4; c++) {
        for (let x = 0; x < width; ) {
          const n = bytes[at++]
          if (n === undefined) throw new Error('This .hdr file is cut short')
          if (n > 128) {
            const v = bytes[at++]
            for (let k = 0; k < n - 128; k++) row[x++ * 4 + c] = v
          } else for (let k = 0; k < n; k++) row[x++ * 4 + c] = bytes[at++]
        }
      }
    } else {
      if (at + width * 4 > bytes.length) throw new Error('This .hdr file is cut short')
      row.set(bytes.subarray(at, at + width * 4))
      at += width * 4
    }
    for (let x = 0; x < width; x++) {
      const e = row[x * 4 + 3]
      const f = e === 0 ? 0 : 2 ** (e - 136) * gain
      const o = (y * width + x) * 3
      data[o] = row[x * 4] * f
      data[o + 1] = row[x * 4 + 1] * f
      data[o + 2] = row[x * 4 + 2] * f
    }
  }
  return { width, height, data }
}

/** Write a Radiance `.hdr` file that Blender, Photoshop, and other engines can open. */
export function writeHdr(p: Panorama): Uint8Array<ArrayBuffer> {
  const { width, height, data } = p
  const head = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`)
  const packed = width >= 8 && width < 32768
  const out = new Uint8Array(head.length + height * (4 + width * 4 + Math.ceil(width / 128) * 4 + 8))
  out.set(head)
  let at = head.length
  const row = new Uint8Array(width * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const top = Math.max(data[i], data[i + 1], data[i + 2])
      if (!(top > 1e-32)) {
        row.fill(0, x * 4, x * 4 + 4)
        continue
      }
      let e = Math.floor(Math.log2(top)) + 1
      if (Math.round((top / 2 ** e) * 256) > 255) e++
      const f = 256 / 2 ** e
      for (let c = 0; c < 3; c++) row[x * 4 + c] = clamp(Math.round(data[i + c] * f), 0, 255)
      row[x * 4 + 3] = clamp(e + 128, 0, 255)
    }
    if (!packed) {
      out.set(row, at)
      at += row.length
      continue
    }
    out[at++] = 2
    out[at++] = 2
    out[at++] = width >> 8
    out[at++] = width & 255
    for (let c = 0; c < 4; c++) {
      for (let x = 0; x < width; ) {
        let run = 1
        while (x + run < width && run < 127 && row[(x + run) * 4 + c] === row[x * 4 + c]) run++
        if (run > 3) {
          out[at++] = 128 + run
          out[at++] = row[x * 4 + c]
          x += run
          continue
        }
        // Take different values until the next run worth packing.
        let n = run
        while (x + n < width && n < 128) {
          const v = row[(x + n) * 4 + c]
          if (x + n + 3 < width && row[(x + n + 1) * 4 + c] === v && row[(x + n + 2) * 4 + c] === v && row[(x + n + 3) * 4 + c] === v) break
          n++
        }
        out[at++] = n
        for (let k = 0; k < n; k++) out[at++] = row[(x + k) * 4 + c]
        x += n
      }
    }
  }
  return out.slice(0, at)
}

/** Three floats in four bytes: 9 bits each and a shared exponent. Half the memory of 16-bit floats. */
export function packRgb9e5(r: number, g: number, b: number): number {
  const lim = (v: number) => (v > 0 ? Math.min(v, 65408) : 0)
  const R = lim(r)
  const G = lim(g)
  const B = lim(b)
  const top = Math.max(R, G, B)
  if (top === 0) return 0
  let e = Math.max(-16, Math.floor(Math.log2(top))) + 16
  let d = 2 ** (e - 24)
  if (Math.floor(top / d + 0.5) === 512) {
    d *= 2
    e++
  }
  return ((Math.floor(R / d + 0.5) | (Math.floor(G / d + 0.5) << 9) | (Math.floor(B / d + 0.5) << 18)) + e * 2 ** 27) >>> 0
}

/** Add the sun as a small bright spot that holds exactly `light`, so whoever opens the file gets the right shadows. */
export function paintSun(p: Panorama, direction: ArrayLike<number>, light: RGB, radius = 0.012) {
  const near = Math.cos(radius)
  const d: [number, number, number] = [0, 0, 0]
  const hits: number[] = []
  let area = 0
  for (let y = 0; y < p.height; y++) {
    const el = (0.5 - (y + 0.5) / p.height) * Math.PI
    if (Math.abs(el - Math.asin(clamp(direction[1], -1, 1))) > radius + Math.PI / p.height) continue
    for (let x = 0; x < p.width; x++) {
      panoramaDirection(p, x, y, d)
      if (d[0] * direction[0] + d[1] * direction[1] + d[2] * direction[2] < near) continue
      hits.push((y * p.width + x) * 3)
      area += pixelArea(p, y)
    }
  }
  for (const i of hits) for (let c = 0; c < 3; c++) p.data[i + c] += light[c] / area
}
