import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

export interface ShapeRecord {
  fields: Record<string, string | number | null>
  /** Rings, lines, or single points, each a flat list of longitude and latitude. */
  parts: number[][]
}

/** Read a zipped ESRI shapefile: geometry from .shp, attributes from .dbf. */
export function readShapefile(zipPath: string): ShapeRecord[] {
  const files = unzipSync(new Uint8Array(readFileSync(zipPath)), { filter: (f) => /\.(shp|dbf)$/.test(f.name) })
  const find = (ext: string) => {
    const name = Object.keys(files).find((n) => n.endsWith(ext))
    if (!name) throw new Error(`${zipPath} has no ${ext} file`)
    return files[name]
  }
  const rows = readDbf(find('.dbf'))
  return readShp(find('.shp')).map((parts, i) => ({ fields: rows[i], parts }))
}

function readShp(b: Uint8Array): number[][][] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const out: number[][][] = []
  for (let p = 100; p < b.length; ) {
    const bytes = v.getInt32(p + 4) * 2
    const at = p + 8
    const type = v.getInt32(at, true) % 10
    const parts: number[][] = []
    if (type === 1) parts.push([v.getFloat64(at + 4, true), v.getFloat64(at + 12, true)])
    else if (type === 3 || type === 5) {
      const n = v.getInt32(at + 36, true)
      const points = v.getInt32(at + 40, true)
      const start = at + 44 + n * 4
      for (let i = 0; i < n; i++) {
        const from = v.getInt32(at + 44 + i * 4, true)
        const to = i + 1 < n ? v.getInt32(at + 48 + i * 4, true) : points
        const line: number[] = []
        for (let k = from; k < to; k++) line.push(v.getFloat64(start + k * 16, true), v.getFloat64(start + k * 16 + 8, true))
        parts.push(line)
      }
    }
    out.push(parts)
    p = at + bytes
  }
  return out
}

function readDbf(b: Uint8Array): Record<string, string | number | null>[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const text = new TextDecoder('utf-8')
  const ascii = (from: number, to: number) => text.decode(b.subarray(from, to)).replace(/\0.*$/s, '').trim()
  const count = v.getUint32(4, true)
  const head = v.getUint16(8, true)
  const size = v.getUint16(10, true)
  const fields: { name: string; type: string; length: number }[] = []
  for (let p = 32; b[p] !== 0x0d; p += 32) fields.push({ name: ascii(p, p + 11), type: String.fromCharCode(b[p + 11]), length: b[p + 16] })
  const rows: Record<string, string | number | null>[] = []
  for (let i = 0; i < count; i++) {
    let p = head + i * size + 1
    const row: Record<string, string | number | null> = {}
    for (const f of fields) {
      const raw = ascii(p, p + f.length)
      row[f.name] = f.type === 'N' || f.type === 'F' ? (raw === '' || raw.startsWith('*') ? null : Number(raw)) : raw || null
      p += f.length
    }
    rows.push(row)
  }
  return rows
}
