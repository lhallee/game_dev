import { unzlibSync, zlibSync } from 'fflate'

/**
 * A small PNG codec. Browsers adjust colors while they decode an image, which ruins
 * heights stored as colors, and Node can't decode images at all. This gives the
 * same exact bytes everywhere.
 */
export interface Pixels {
  width: number
  height: number
  /** Bytes per pixel: 1 gray, 2 gray and alpha, 3 RGB, 4 RGBA. */
  channels: number
  data: Uint8Array
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 }

/** Decode an 8-bit, non-interlaced PNG without a palette. That covers every elevation tile service. */
export function decodePng(bytes: Uint8Array): Pixels {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47) throw new Error('Not a PNG file')
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  const channels = CHANNELS[bytes[25]]
  if (bytes[24] !== 8 || !channels || bytes[28] !== 0)
    throw new Error(`Unsupported PNG: depth ${bytes[24]}, color type ${bytes[25]}, interlace ${bytes[28]}`)
  const parts: Uint8Array[] = []
  for (let p = 8; p + 8 <= bytes.length; ) {
    const length = view.getUint32(p)
    if (view.getUint32(p + 4) === 0x49444154) parts.push(bytes.subarray(p + 8, p + 8 + length))
    p += 12 + length
  }
  const raw = unzlibSync(join(parts), { out: new Uint8Array((width * channels + 1) * height) })
  const stride = width * channels
  const data = new Uint8Array(stride * height)
  for (let y = 0, s = 0; y < height; y++) {
    const filter = raw[s++]
    const row = y * stride
    const up = row - stride
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? data[row + x - channels] : 0
      const b = y > 0 ? data[up + x] : 0
      let predicted = 0
      if (filter === 1) predicted = a
      else if (filter === 2) predicted = b
      else if (filter === 3) predicted = (a + b) >> 1
      else if (filter === 4) {
        const c = x >= channels && y > 0 ? data[up + x - channels] : 0
        const pa = Math.abs(b - c)
        const pb = Math.abs(a - c)
        const pc = Math.abs(a + b - 2 * c)
        predicted = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      data[row + x] = raw[s++] + predicted
    }
  }
  return { width, height, channels, data }
}

/** Encode pixels as a PNG, for previews and exported maps. */
export function encodePng(p: Pixels): Uint8Array {
  const stride = p.width * p.channels
  const raw = new Uint8Array((stride + 1) * p.height)
  for (let y = 0; y < p.height; y++) {
    // Storing each row as its difference from the one above packs smooth images well.
    raw[y * (stride + 1)] = y > 0 ? 2 : 0
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x
      raw[y * (stride + 1) + 1 + x] = p.data[i] - (y > 0 ? p.data[i - stride] : 0)
    }
  }
  const header = new Uint8Array(13)
  const hv = new DataView(header.buffer)
  hv.setUint32(0, p.width)
  hv.setUint32(4, p.height)
  header[8] = 8
  header[9] = { 1: 0, 2: 4, 3: 2, 4: 6 }[p.channels] as number
  return join([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlibSync(raw, { level: 7 })),
    chunk('IEND', new Uint8Array(0)),
  ])
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(body.length + 12)
  const v = new DataView(out.buffer)
  v.setUint32(0, body.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(body, 8)
  v.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)))
  return out
}

let table: Uint32Array | null = null
function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      table[n] = c
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function join(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
