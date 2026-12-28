/**
 * Draws generated models to a PNG in about a second, without a browser or GPU.
 * Use it to judge shapes and proportions while writing a recipe; use the
 * gallery's model sheet to judge materials and light.
 *
 *   node packages/procgen/test/preview.ts props --only barrel,cart --out .shots/barrel.png
 *
 * Options: --only a,b  --seed 1  --lod 1|2  --columns n  --yaw 0.5  --pitch 0.3  --zoom 1  --gap 1.1
 *          --width 1600 --height 900  --real (keep true sizes)  --cut 1.6 (hide everything above, in meters)
 *          --length 9 (props that come in lengths: fences, bridges)
 *          --grip (weapons: same scale, centered on the hand, to see hilts)
 *          --sheath (weapons: each blade bare, put away, and its scabbard alone)
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { deflateSync } from 'node:zlib'
import { Matrix4, Vector3 } from 'three'
import { readArgs } from '../../../tools/lib/help.ts'
import type { Model } from '../src/geo/model.ts'

/** Rough colors of the surfaces, only for this preview. */
const colors: Record<string, string> = {
  wood: '#a5794c',
  'wood-dark': '#5f4029',
  'wood-weathered': '#8d8577',
  planks: '#97704a',
  'end-grain': '#b8905f',
  shingles: '#7d6a56',
  thatch: '#b79a5b',
  steel: '#b8bec6',
  iron: '#5b5d63',
  gold: '#d9a441',
  bronze: '#a8763e',
  plate: '#8d9299',
  paint: '#d8d8d8',
  leather: '#a9805c',
  hide: '#b79873',
  fur: '#8a6d4f',
  linen: '#d9cfba',
  wool: '#d6cbb6',
  silk: '#e6dccb',
  rope: '#b39a6b',
  paper: '#ece3cd',
  bone: '#e2d6b8',
  skin: '#d2a182',
  scales: '#7f9b93',
  'scales-fine': '#7f9b93',
  straw: '#cfae62',
  wicker: '#a98352',
  'bark-oak': '#6d5a47',
  'bark-pine': '#85583d',
  'bark-birch': '#ded8cb',
  'bark-dead': '#9a8b78',
  'bark-sheet': '#8a6b4d',
  stone: '#96928a',
  fieldstone: '#8f8a80',
  'cut-stone': '#a8a296',
  brick: '#99543f',
  plaster: '#e2d8c2',
  daub: '#c9ad84',
  adobe: '#c79a6d',
  slate: '#5d6670',
  'clay-tile': '#b2603f',
  marble: '#e4e0d8',
  basalt: '#4d4f54',
  sandstone: '#cdaa78',
  crystal: '#a9d5e6',
  ice: '#cfe6ee',
  glass: '#b8ccd0',
  ceramic: '#e6dfcf',
  concrete: '#a3a19c',
  rubber: '#2e2e30',
  asphalt: '#4a4a4c',
  window: '#e8c98a',
  ash: '#7a7672',
  moss: '#6d8040',
  dirt: '#7b5e45',
  pool: '#4d7078',
}
const shiny = new Set(['steel', 'iron', 'gold', 'bronze', 'plate', 'crystal', 'glass', 'ceramic', 'silk'])
const linear = (hex: string) => [1, 3, 5].map((i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)

export interface PreviewItem {
  model: Model
  /** Where to draw it. */
  matrix: Matrix4
  lod?: number
  /** Don't mark the inside in magenta. */
  both?: boolean
}

export interface PreviewView {
  width: number
  height: number
  eye: [number, number, number]
  target: [number, number, number]
  fov: number
  /** Hide everything above this height, in world meters. */
  cut?: number
  ground?: boolean
  /** Direction to the sun. */
  sun?: [number, number, number]
  /** Only this close to the target casts shadows, to keep them sharp in large scenes. Meters. */
  reach?: number
}

export function drawPreview(items: PreviewItem[], view: PreviewView): Buffer {
  const [W, H] = [view.width * 2, view.height * 2]
  const sun = new Vector3(...(view.sun ?? [-0.55, 0.72, 0.5])).normalize()
  const eye = new Vector3(...view.eye)
  const forward = new Vector3(...view.target).sub(eye).normalize()
  const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize()
  const up = new Vector3().crossVectors(right, forward)
  const focal = H / 2 / Math.tan((view.fov * Math.PI) / 360)

  // Flatten the scene to world-space triangles.
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const mat: number[] = []
  const both: boolean[] = []
  const p = new Vector3()
  for (const { model, matrix, lod, both: open } of items) {
    const shape = lod ? (model.lods[lod - 1] ?? model) : model
    const g = shape.geometry
    const a = g.attributes
    const index = g.index?.array as ArrayLike<number>
    const base = shape.surfaces.map((s) => linear(colors[s] ?? '#888888'))
    const turn = new Matrix4().extractRotation(matrix)
    for (let i = 0; i < index.length; i++) {
      const v = index[i]
      p.fromBufferAttribute(a.position as never, v).applyMatrix4(matrix)
      pos.push(p.x, p.y, p.z)
      p.fromBufferAttribute(a.normal as never, v).applyMatrix4(turn)
      nor.push(p.x, p.y, p.z)
      const s = shape.surfaces[a.layer.getX(v)]
      const c = base[a.layer.getX(v)]
      const ao = a.shade.getX(v)
      const wear = a.shade.getY(v)
      const light = a.shade.getW(v)
      const k = shiny.has(s) ? 1 : 0
      for (let j = 0; j < 3; j++) {
        const t = a.tint.getComponent(v, j) ** 2
        col.push(c[j] * t * (1 + wear * 0.25))
      }
      mat.push(ao, k, light)
      if (i % 3 === 0) both.push(open ?? false)
    }
  }
  if (view.ground !== false) {
    const g = 60
    for (const [x, z] of [
      [-g, -g],
      [-g, g],
      [g, g],
      [-g, -g],
      [g, g],
      [g, -g],
    ]) {
      pos.push(x, 0, z)
      nor.push(0, 1, 0)
      col.push(0.29, 0.28, 0.26)
      mat.push(1, 0, 0)
    }
  }
  const count = pos.length / 9

  // Shadows: depth along the sun, over the bounds of everything but the ground.
  const S = 2048
  const sx = new Vector3(0, 1, 0).cross(sun).normalize()
  const sy = new Vector3().crossVectors(sun, sx)
  const solid = count - (view.ground === false ? 0 : 2)
  let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9]
  const project = (i: number) => {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]]
    return [x * sx.x + y * sx.y + z * sx.z, x * sy.x + y * sy.y + z * sy.z, x * sun.x + y * sun.y + z * sun.z]
  }
  const middle = new Vector3(...view.target)
  const far = (i: number) => view.reach !== undefined && Math.hypot(pos[i] - middle.x, pos[i + 2] - middle.z) > view.reach
  for (let i = 0; i < solid * 9; i += 3) {
    if (far(i)) continue
    const [x, y] = project(i)
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  const unit = (S - 4) / Math.max(x1 - x0, y1 - y0, 1e-6)
  const shadow = new Float32Array(S * S).fill(-1e9)
  const raster = (
    w: number,
    h: number,
    [ax, ay]: number[],
    [bx, by]: number[],
    [cx, cy]: number[],
    put: (at: number, u: number, v: number, w: number) => void,
  ) => {
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    if (Math.abs(area) < 1e-9) return
    const [lx, hx] = [Math.max(0, Math.floor(Math.min(ax, bx, cx))), Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)))]
    const [ly, hy] = [Math.max(0, Math.floor(Math.min(ay, by, cy))), Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)))]
    for (let y = ly; y <= hy; y++)
      for (let x = lx; x <= hx; x++) {
        const [px, py] = [x + 0.5, y + 0.5]
        const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area
        const v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area
        const q = 1 - u - v
        if (u < -1e-6 || v < -1e-6 || q < -1e-6) continue
        put(y * w + x, u, v, q)
      }
  }
  const hidden = (t: number) => view.cut !== undefined && t < solid && Math.min(pos[t * 9 + 1], pos[t * 9 + 4], pos[t * 9 + 7]) > view.cut
  for (let t = 0; t < solid; t++) {
    if (hidden(t)) continue
    const c = [0, 3, 6].map((k) => {
      const q = project(t * 9 + k)
      return [(q[0] - x0) * unit + 2, (q[1] - y0) * unit + 2, q[2]]
    })
    raster(S, S, c[0], c[1], c[2], (at, u, v, w) => {
      const d = u * c[0][2] + v * c[1][2] + w * c[2][2]
      if (d > shadow[at]) shadow[at] = d
    })
  }

  // Draw front to back is not needed: keep the nearest triangle for each pixel, then shade once.
  const depth = new Float32Array(W * H).fill(0)
  const owner = new Int32Array(W * H).fill(-1)
  const bary = new Float32Array(W * H * 2)
  const view3 = (i: number) => {
    const [x, y, z] = [pos[i] - eye.x, pos[i + 1] - eye.y, pos[i + 2] - eye.z]
    return [x * right.x + y * right.y + z * right.z, x * up.x + y * up.y + z * up.z, x * forward.x + y * forward.y + z * forward.z]
  }
  const near = 0.05
  for (let t = 0; t < count; t++) {
    if (hidden(t)) continue
    // Clip against the near plane, keeping barycentrics of the original triangle.
    let poly = [0, 3, 6].map((k, i) => ({ v: view3(t * 9 + k), b: [i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0] }))
    if (poly.every((q) => q.v[2] < near)) continue
    if (poly.some((q) => q.v[2] < near)) {
      const out: typeof poly = []
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length]
        if (a.v[2] >= near) out.push(a)
        if (a.v[2] >= near !== b.v[2] >= near) {
          const k = (near - a.v[2]) / (b.v[2] - a.v[2])
          out.push({ v: a.v.map((q, j) => q + (b.v[j] - q) * k), b: a.b.map((q, j) => q + (b.b[j] - q) * k) })
        }
      })
      poly = out
    }
    const s = poly.map((q) => [W / 2 + (q.v[0] / q.v[2]) * focal, H / 2 - (q.v[1] / q.v[2]) * focal, 1 / q.v[2]])
    // Where two sheets lie back to back, the one facing us wins.
    const back = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1]) > 0
    if (back) for (const q of s) q[2] *= 0.9999
    for (let k = 1; k + 1 < poly.length; k++) {
      const [A, B, C] = [0, k, k + 1]
      raster(W, H, s[A], s[B], s[C], (at, u, v, w) => {
        const iz = u * s[A][2] + v * s[B][2] + w * s[C][2]
        if (iz <= depth[at]) return
        depth[at] = iz
        owner[at] = t
        const m = (j: number) => (u * s[A][2] * poly[A].b[j] + v * s[B][2] * poly[B].b[j] + w * s[C][2] * poly[C].b[j]) / iz
        bary[at * 2] = m(0)
        bary[at * 2 + 1] = m(1)
      })
    }
  }

  const pixels = new Float32Array(W * H * 3)
  const n = new Vector3()
  const eyeDir = new Vector3()
  for (let at = 0; at < W * H; at++) {
    const t = owner[at]
    if (t < 0) {
      const k = Math.floor(at / W) / H
      pixels.set([0.42 + 0.2 * k, 0.52 + 0.14 * k, 0.66 + 0.04 * k], at * 3)
      continue
    }
    const [u, v] = [bary[at * 2], bary[at * 2 + 1]]
    const w = 1 - u - v
    const o = t * 9
    const mix = (a: number[], j: number) => a[o + j] * u + a[o + 3 + j] * v + a[o + 6 + j] * w
    p.set(mix(pos, 0), mix(pos, 1), mix(pos, 2))
    n.set(mix(nor, 0), mix(nor, 1), mix(nor, 2)).normalize()
    eyeDir.subVectors(eye, p).normalize()
    if (both[t] && n.dot(eyeDir) < 0) n.negate()
    // The inside of a mesh shows up in magenta so holes and flipped faces stand out.
    const e1 = [pos[o + 3] - pos[o], pos[o + 4] - pos[o + 1], pos[o + 5] - pos[o + 2]]
    const e2 = [pos[o + 6] - pos[o], pos[o + 7] - pos[o + 1], pos[o + 8] - pos[o + 2]]
    const face =
      (e1[1] * e2[2] - e1[2] * e2[1]) * eyeDir.x + (e1[2] * e2[0] - e1[0] * e2[2]) * eyeDir.y + (e1[0] * e2[1] - e1[1] * e2[0]) * eyeDir.z
    if (face < 0 && !both[t]) {
      pixels.set([0.8, 0.05, 0.6], at * 3)
      continue
    }
    let lit = Math.max(0, n.dot(sun))
    if (lit > 0) {
      const q = [p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012]
      const fx = (q[0] * sx.x + q[1] * sx.y + q[2] * sx.z - x0) * unit + 2
      const fy = (q[0] * sy.x + q[1] * sy.y + q[2] * sy.z - y0) * unit + 2
      const fd = q[0] * sun.x + q[1] * sun.y + q[2] * sun.z
      let open = 0
      for (const [dx, dy] of [
        [-0.7, -0.7],
        [0.7, -0.7],
        [-0.7, 0.7],
        [0.7, 0.7],
      ]) {
        const [ix, iy] = [Math.floor(fx + dx), Math.floor(fy + dy)]
        if (ix < 0 || iy < 0 || ix >= S || iy >= S || shadow[iy * S + ix] < fd + 2 / unit) open++
      }
      lit *= open / 4
    }
    const m = (j: number) => mat[t * 9 + j] * u + mat[t * 9 + 3 + j] * v + mat[t * 9 + 6 + j] * w
    const [ao, metal, light] = [m(0), m(1), m(2)]
    const sky = 0.5 + 0.5 * n.y
    const r = new Vector3().copy(eyeDir).negate().reflect(n)
    const mirror =
      metal > 0.5 ? 0.2 + 0.5 * Math.min(1, Math.max(0, r.y * 2.5 + 0.5)) + 0.6 * Math.max(0, r.y) + Math.max(0, r.dot(sun)) ** 24 * 4 : 0
    const amb = [0.2 + 0.24 * sky, 0.2 + 0.28 * sky, 0.2 + 0.36 * sky]
    const warm = [2.35, 2.15, 1.85]
    for (let j = 0; j < 3; j++) {
      const c = mix(col, j)
      const diffuse = c * (amb[j] * ao + (lit * warm[j]) / 1.4)
      const out = metal > 0.5 ? diffuse * 0.4 + c * mirror * (0.4 + 0.6 * ao) * 0.8 : diffuse
      pixels[at * 3 + j] = out + (light > 0 ? c * light * 1.6 : 0)
    }
  }

  // Average down, tone map, and write.
  const raw = Buffer.alloc((view.width * 3 + 1) * view.height)
  for (let y = 0; y < view.height; y++)
    for (let x = 0; x < view.width; x++)
      for (let j = 0; j < 3; j++) {
        let s = 0
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const c = pixels[((y * 2 + dy) * W + x * 2 + dx) * 3 + j]
          s += c / (1 + c * 0.35)
        }
        raw[y * (view.width * 3 + 1) + 1 + x * 3 + j] = Math.min(255, ((s / 4) * 1.12) ** (1 / 2.2) * 255)
      }
  return png(view.width, view.height, raw)
}

function png(width: number, height: number, raw: Buffer): Buffer {
  const table = Array.from({ length: 256 }, (_, i) => {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    let c = 0xffffffff
    for (const b of body) c = table[(c ^ b) & 255] ^ (c >>> 8)
    const [size, crc] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0)
    return Buffer.concat([size, body, crc])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function main() {
  const { values: o, positionals } = readArgs({
    allowPositionals: true,
    strict: false,
    options: { only: { type: 'string' }, real: { type: 'boolean' } },
  }) as { values: Record<string, string | boolean | undefined>; positionals: string[] }
  // `parseArgs` leaves the values of unknown options as positionals, so read them by hand.
  const args = process.argv.slice(2)
  const opt = (name: string, fallback: number) => (args.includes(`--${name}`) ? Number(args[args.indexOf(`--${name}`) + 1]) : fallback)
  const text = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined)
  const kind = positionals[0] ?? 'props'
  const only = text('only')?.split(',')
  const seed = opt('seed', 1)
  const wanted = (n: string) => !only || only.includes(n)
  let models: [string, Model][]
  /** What is drawn along with a model, in the same place: the sword in its scabbard. */
  const inside = new Map<Model, Model>()
  let yaw = Math.PI + 0.5
  let gap = 1.12
  if (kind === 'rocks') {
    const { rocks } = await import('../src/rocks.ts')
    models = rocks.kinds.filter(wanted).map((k) => [k, rocks.make({ kind: k, seed })])
  } else if (kind === 'weapons') {
    const { weapons } = await import('../src/weapons/index.ts')
    yaw = -Math.PI / 2 + 0.25
    gap = 0.44
    models = weapons.types.filter(wanted).flatMap((type) =>
      weapons
        .styles(type)
        .filter((style) => !text('style') || text('style')?.split(',').includes(style))
        .flatMap((style): [string, Model][] => {
          const options = { type, style, seed, ornament: args.includes('--ornament') ? opt('ornament', 0.5) : undefined }
          const bare: [string, Model] = [`${type}/${style}`, weapons.make(options)]
          const sheath = args.includes('--sheath') ? weapons.sheath(options) : null
          if (!sheath) return args.includes('--sheath') ? [] : [bare]
          inside.set(sheath, bare[1])
          return [bare, ['put away', sheath], ['scabbard', { ...sheath }]]
        }),
    )
  } else if (kind === 'buildings') {
    const { buildings } = await import('../src/buildings/index.ts')
    models = buildings.styles.filter(wanted).map((style) => [style, buildings.make({ style, seed })])
  } else {
    const { props } = await import('../src/props/index.ts')
    models = props
      .names()
      .filter(wanted)
      .flatMap((n) =>
        (props.describe(n).variants ?? ['']).map((v): [string, Model] => [
          n,
          props.make(n, { seed, length: opt('length', 0) || undefined, ...(v ? { variant: v } : {}) }),
        ]),
      )
  }
  const [width, height] = [opt('width', 1600), opt('height', 900)]
  gap = opt('gap', gap)
  const columns = opt('columns', Math.ceil(Math.sqrt((models.length * 1.75) / Math.min(1, gap))))
  const rows = Math.ceil(models.length / columns)
  const real = Boolean(o.real)
  const size = (m: Model) => (m.geometry.boundingBox as NonNullable<typeof m.geometry.boundingBox>).getSize(new Vector3())
  const largest = Math.max(...models.map(([, m]) => size(m).length() * 0.8))
  const step = real ? largest : 1
  const wall = kind === 'weapons'
  const hilt = args.includes('--grip')
  const items = models.flatMap(([name, model], i): PreviewItem[] => {
    const s = size(model)
    // A scabbard is as large as next to the weapon it's for.
    const k = real ? 1 : inside.size ? 0.95 / largest : 1 / Math.max(s.x, s.y, s.z)
    const box = model.geometry.boundingBox as NonNullable<typeof model.geometry.boundingBox>
    const row = Math.floor(i / columns)
    const inRow = Math.min(columns, models.length - row * columns)
    // Weapons hang on a wall in rows; everything else stands on the ground.
    const q = hilt ? 2.6 : k
    const matrix = new Matrix4()
      .makeTranslation(
        ((i % columns) - (inRow - 1) / 2) * gap * step,
        wall ? (hilt ? 0.44 : inside.size ? 0.1 : -((box.min.y + box.max.y) / 2) * k + 0.5) - row * 1.12 : 0,
        wall ? 0 : -row * step * 1.25,
      )
      .multiply(new Matrix4().makeRotationY((name.startsWith('shield') ? Math.PI + 0.35 : yaw) + opt('yaw', 0)))
      .multiply(new Matrix4().makeScale(q, q, q))
    return [model, inside.get(model)].filter((m) => m !== undefined).map((m) => ({ model: m, matrix, lod: opt('lod', 0) }))
  })
  const pitch = opt('pitch', wall ? 0.04 : 0.34)
  const wide = Math.max(
    columns * gap * step * 1.06,
    (height / width) * 1.2 * step,
    ((wall ? rows * 1.13 : rows * 0.62 + 0.62) * step * width) / height,
  )
  const d = ((wide / 2 / Math.tan((30 * Math.PI) / 360)) * (height / width) + (wall ? 0 : (rows - 1) * step * 0.6)) / opt('zoom', 1)
  const mid = wall ? 0 : -((rows - 1) / 2) * step * 1.25
  const target: [number, number, number] = [0, wall ? 0.5 - ((rows - 1) / 2) * 1.12 : step * (rows > 1 ? 0.35 : 0.42), mid]
  const image = drawPreview(items, {
    width,
    height,
    eye: [0, target[1] + Math.sin(pitch) * d, mid + Math.cos(pitch) * d],
    target,
    fov: 30,
    ground: !wall,
    cut: args.includes('--cut') ? opt('cut', 2) : undefined,
  })
  const out = text('out') ?? '.shots/preview.png'
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, image)
  console.log(`${out}: ${models.map(([n], i) => `${i % columns === 0 ? `\n  row ${Math.floor(i / columns) + 1}: ` : ''}${n}`).join('  ')}`)
}

if (process.argv[1]?.endsWith('preview.ts')) await main()
