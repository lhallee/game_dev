import { deflateSync } from 'node:zlib'
import { heat, mixdown, spectrogram } from '../../packages/audio/src/synth/analyze.ts'

/** A picture in memory, just capable enough to draw charts of sound. */
export class Picture {
  readonly width: number
  readonly height: number
  readonly data: Uint8Array
  constructor(width: number, height: number, background: [number, number, number] = [14, 15, 24]) {
    this.width = width
    this.height = height
    this.data = new Uint8Array(width * height * 3)
    for (let i = 0; i < this.data.length; i++) this.data[i] = background[i % 3]
  }
  set(x: number, y: number, c: readonly [number, number, number]) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    const i = (Math.floor(y) * this.width + Math.floor(x)) * 3
    this.data[i] = c[0]
    this.data[i + 1] = c[1]
    this.data[i + 2] = c[2]
  }
  rect(x: number, y: number, w: number, h: number, c: readonly [number, number, number]) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c)
  }
  text(x: number, y: number, s: string, c: readonly [number, number, number] = [214, 218, 232]) {
    let cx = x
    for (const ch of s.toLowerCase()) {
      const rows = font[ch] ?? font['?']
      rows.forEach((bits, j) => {
        for (let i = 0; i < 5; i++) if (bits & (16 >> i)) this.set(cx + i, y + j, c)
      })
      cx += 6
    }
  }
  png(): Buffer {
    const raw = Buffer.alloc((this.width * 3 + 1) * this.height)
    for (let y = 0; y < this.height; y++) {
      raw[y * (this.width * 3 + 1)] = 0
      Buffer.from(this.data.buffer, y * this.width * 3, this.width * 3).copy(raw, y * (this.width * 3 + 1) + 1)
    }
    const chunk = (type: string, body: Buffer) => {
      const out = Buffer.alloc(body.length + 12)
      out.writeUInt32BE(body.length, 0)
      out.write(type, 4, 'ascii')
      body.copy(out, 8)
      out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length)
      return out
    }
    const head = Buffer.alloc(13)
    head.writeUInt32BE(this.width, 0)
    head.writeUInt32BE(this.height, 4)
    head[8] = 8
    head[9] = 2
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', head),
      chunk('IDAT', deflateSync(raw, { level: 6 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  }
}

function crc(b: Buffer): number {
  let c = ~0
  for (const x of b) {
    c ^= x
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

/** Draw one sound: name, waveform, and spectrogram with pitch rising upward. */
export function drawSound(
  p: Picture,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  channels: readonly Float32Array[],
  rate: number,
  note = '',
) {
  const mono = mixdown(channels)
  p.text(x + 2, y + 2, label)
  if (note) p.text(x + w - note.length * 6 - 2, y + 2, note, [128, 136, 164])
  const top = y + 13
  const waveH = Math.round((h - 14) * 0.26)
  p.rect(x, top, w, waveH, [22, 24, 38])
  let peak = 1e-6
  for (const v of mono) peak = Math.max(peak, Math.abs(v))
  for (let i = 0; i < w; i++) {
    const a = Math.floor((i / w) * mono.length)
    const b = Math.max(a + 1, Math.floor(((i + 1) / w) * mono.length))
    let lo = 0
    let hi = 0
    for (let k = a; k < b; k++) {
      lo = Math.min(lo, mono[k])
      hi = Math.max(hi, mono[k])
    }
    const mid = top + waveH / 2
    for (let j = Math.round(mid - (hi / peak) * (waveH / 2 - 1)); j <= mid - (lo / peak) * (waveH / 2 - 1); j++)
      p.set(x + i, j, [126, 196, 232])
  }
  const specY = top + waveH + 2
  const rows = h - 14 - waveH - 2
  const s = spectrogram(mono, w, rows, rate)
  let max = -200
  for (const v of s.data) max = Math.max(max, v)
  for (let r = 0; r < rows; r++) for (let c = 0; c < w; c++) p.set(x + c, specY + rows - 1 - r, heat((s.data[r * w + c] - max + 72) / 72))
  // Grid lines at 100 Hz, 1 kHz, and 10 kHz.
  for (const hz of [100, 1000, 10000]) {
    const r = Math.round((Math.log(hz / s.minHz) / Math.log(s.maxHz / s.minHz)) * rows)
    for (let c = 0; c < w; c += 6) p.set(x + c, specY + rows - 1 - r, [150, 160, 190])
  }
}

/** 16-bit WAV, for anyone who wants to listen. */
export function wav(channels: readonly Float32Array[], rate: number): Buffer {
  const n = channels[0].length
  const c = channels.length
  const b = Buffer.alloc(44 + n * c * 2)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(36 + n * c * 2, 4)
  b.write('WAVEfmt ', 8, 'ascii')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20)
  b.writeUInt16LE(c, 22)
  b.writeUInt32LE(rate, 24)
  b.writeUInt32LE(rate * c * 2, 28)
  b.writeUInt16LE(c * 2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii')
  b.writeUInt32LE(n * c * 2, 40)
  for (let i = 0; i < n; i++)
    for (let k = 0; k < c; k++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, channels[k][i])) * 32767), 44 + (i * c + k) * 2)
  return b
}

// A 5x7 pixel font. Each number is one row of five bits.
const font: Record<string, number[]> = Object.fromEntries(
  `a:0,0,14,1,15,17,15 b:16,16,30,17,17,17,30 c:0,0,14,16,16,17,14 d:1,1,15,17,17,17,15 e:0,0,14,17,31,16,14 f:6,9,8,28,8,8,8 g:0,15,17,17,15,1,14 h:16,16,22,25,17,17,17 i:4,0,12,4,4,4,14 j:2,0,6,2,2,18,12 k:16,16,18,20,24,20,18 l:12,4,4,4,4,4,14 m:0,0,26,21,21,17,17 n:0,0,22,25,17,17,17 o:0,0,14,17,17,17,14 p:0,0,30,17,30,16,16 q:0,0,13,19,15,1,1 r:0,0,22,25,16,16,16 s:0,0,14,16,14,1,30 t:8,8,28,8,8,9,6 u:0,0,17,17,17,19,13 v:0,0,17,17,17,10,4 w:0,0,17,17,21,21,10 x:0,0,17,10,4,10,17 y:0,0,17,17,15,1,14 z:0,0,31,2,4,8,31 0:14,17,19,21,25,17,14 1:4,12,4,4,4,4,14 2:14,17,1,2,4,8,31 3:31,2,4,2,1,17,14 4:2,6,10,18,31,2,2 5:31,16,30,1,1,17,14 6:6,8,16,30,17,17,14 7:31,1,2,4,8,8,8 8:14,17,17,14,17,17,14 9:14,17,17,15,1,2,12 /:0,1,2,4,8,16,0 -:0,0,0,31,0,0,0 .:0,0,0,0,0,12,12 ?:14,17,1,2,4,0,4 #:10,10,31,10,31,10,10 +:0,4,4,31,4,4,0 (:2,4,8,8,8,4,2 ):8,4,2,2,2,4,8 _:0,0,0,0,0,0,31`
    .split(' ')
    .map((e) => [e[0], e.slice(2).split(',').map(Number)]),
)
font[':'] = [0, 12, 12, 0, 12, 12, 0]
font[' '] = [0, 0, 0, 0, 0, 0, 0]
font[','] = [0, 0, 0, 0, 12, 4, 8]
