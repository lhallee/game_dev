import { hypot } from '@gf/core'
import type { Builder, PartOptions } from '../geo/builder.ts'
import { arch, rect, type V2, type V3 } from '../geo/shapes.ts'
import type { BuildContext } from './define.ts'
import { archRise, materialOf, type Opening, painted, type Run } from './walls.ts'

// Doors and windows, in wall space around the bottom middle of their opening.

/** The outline of an opening, from its bottom left, up and around to its bottom right. */
function outline(p: { w: number; h: number; style: Opening['style'] }, grow = 0, n = 10): V2[] {
  const w = p.w + grow * 2
  const h = p.h + grow
  if (!p.style.top || p.style.top === 'flat')
    return [
      [-w / 2, 0],
      [-w / 2, h],
      [w / 2, h],
      [w / 2, 0],
    ]
  const line = arch(w, h, n, p.style.top === 'pointed' ? 0.55 : 0)
  // `arch` runs around from the bottom; put the open side at the ends.
  const left = line.filter((q) => q[0] < -1e-6).sort((a, d) => a[1] - d[1])
  const right = line.filter((q) => q[0] > 1e-6).sort((a, d) => d[1] - a[1])
  return [...left, ...line.filter((q) => Math.abs(q[0]) <= 1e-6 && q[1] > 0.01).slice(0, 1), ...right]
}

export function opening(b: Builder, c: BuildContext, run: Run, p: Opening, wallThick: number, inside: boolean) {
  b.group({ at: [p.x, p.y, 0] }, () => {
    if (p.style.kind === 'door') door(b, c, p, wallThick, inside)
    else if (p.style.kind === 'window') window(b, c, p, wallThick, inside)
    else if (p.style.kind === 'slit') slit(b, p, wallThick)
    if (p.style.hood && run.height - p.y - p.h > 0.55) hood(b, c, p)
    if (p.style.balcony && run.floor > 0) balcony(b, c, p)
  })
}

/** Trim around an opening, standing proud of the wall. */
function casing(b: Builder, c: BuildContext, p: Opening, thick: number, sill: boolean) {
  const { style } = p
  const kind = style.frame ?? 'timber'
  if (kind === 'none') return
  if (kind === 'stone') {
    stones(b, c, p, sill)
    return
  }
  const wide = kind === 'thin' ? 0.05 : 0.105
  const out = kind === 'thin' ? 0.012 : 0.028
  const look: PartOptions = { ...painted(c.pick('trim', style.frameTint, '#ffffff')), bevel: 0.007 }
  const deep = Math.min(thick + out, 0.16)
  const z = out - deep / 2
  if (style.top && style.top !== 'flat') {
    const path = outline(p, wide * 0.3).map((q): V3 => [q[0], q[1], z])
    b.sweep(path, rect(wide, deep), { up: [0, 0, 1], ...look, crease: 30 })
  } else {
    for (const s of [-1, 1]) b.box([wide, p.h, deep], { at: [(s * (p.w - wide * 0.4)) / 2, p.h / 2, z], ...look })
    b.box([p.w + wide * 1.5, wide * 1.15, deep + 0.012], { at: [0, p.h + wide * 0.35, z + 0.006], ...look })
  }
  if (sill) b.box([p.w + wide * 1.9, 0.055, deep + 0.07], { at: [0, -0.02, z + 0.045], ...look })
}

/** Dressed stones around an opening. */
function stones(b: Builder, c: BuildContext, p: Opening, sill: boolean) {
  const tones = ['#ffffff', '#efe8da', '#ddd6ca']
  const look = (): PartOptions => ({ surface: 'stone', tint: c.rng.pick(tones), bevel: 0.016 })
  const rise = archRise(p)
  const spring = p.h - rise
  const wide = 0.2
  const n = Math.max(1, Math.round(spring / 0.32))
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++) {
      const w = wide * (i % 2 ? 1.35 : 0.95)
      const o = look()
      b.box([w, spring / n - 0.01, 0.26], { at: [s * (p.w / 2 + w / 2 - 0.02), ((i + 0.5) * spring) / n, -0.09], ...o })
    }
  if (rise > 0) {
    const inner = outline(p, 0, 12).filter((q) => q[1] >= spring - 1e-3)
    const outer = outline(p, 0.24, 12).filter((q) => q[1] >= spring - 1e-3)
    // Wedges between matching points on two arches.
    const along = (line: V2[], t: number): V2 => {
      const k = t * (line.length - 1)
      const i = Math.min(line.length - 2, Math.floor(k))
      return [line[i][0] + (line[i + 1][0] - line[i][0]) * (k - i), line[i][1] + (line[i + 1][1] - line[i][1]) * (k - i)]
    }
    const count = Math.max(5, Math.round((p.w + rise) / 0.2) | 1)
    for (let i = 0; i < count; i++) {
      const [t0, t1] = [(i + 0.03) / count, (i + 0.97) / count]
      const key = i === (count - 1) / 2 ? 0.05 : 0
      const lift = (q: V2): V2 => [q[0], q[1] + key]
      b.extrude([along(inner, t0), lift(along(outer, t0)), lift(along(outer, t1)), along(inner, t1)], 0.26 + key, {
        at: [0, 0, -0.09],
        ...look(),
      })
    }
  } else b.box([p.w + 0.44, 0.26, 0.28], { at: [0, p.h + 0.12, -0.09], ...look() })
  if (sill) b.box([p.w + 0.3, 0.11, 0.34], { at: [0, -0.045, -0.05], ...look() })
}

function window(b: Builder, c: BuildContext, p: Opening, thick: number, inside: boolean) {
  const { style, w, h } = p
  const fill = style.fill ?? 'leaded'
  const arched = Boolean(style.top && style.top !== 'flat')
  b.piece(style.frame === 'stone' ? 'stone' : 'wood', () => casing(b, c, p, thick, true))
  const roll = c.rng.float()
  const [open, planted, set] = [c.rng.float(), c.rng.float(), c.rng.int(0, 9999)]
  // Some rooms are dark and some have more candles than others.
  const lamp = set % 7 === 0 ? 0 : c.lamps * (0.8 + (set % 5) * 0.08)
  const z = -Math.min(thick * 0.5, 0.11)
  if (fill !== 'none')
    b.piece(fill === 'paper' ? 'cloth' : fill === 'bars' ? 'metal' : 'glass', () => {
      const look: PartOptions = { ...painted(c.pick('trim', style.frameTint, '#ffffff')), bevel: 0.004 }
      if (fill === 'bars') {
        const n = Math.max(2, Math.round(w / 0.13))
        for (let i = 1; i < n; i++)
          b.box([0.022, h, 0.022], { at: [-w / 2 + (w * i) / n, h / 2, z], turn: Math.PI / 4, surface: 'iron', bevel: 0.003 })
        return
      }
      const pane = fill === 'paper' ? 'paper' : fill === 'leaded' ? 'window' : 'glass'
      const glass: PartOptions = { surface: pane, bevel: 0, lamp, tint: fill === 'glass' ? '#dfeaea' : '#ffffff', even: true }
      if (arched) b.extrude([...outline(p)].reverse(), 0.012, { at: [0, 0, z], ...glass })
      else b.box([w, h, 0.012], { at: [0, h / 2, z], ...glass })
      const [nx, ny] = style.panes ?? [2, 2]
      const bar = Math.min(0.045, w * 0.06)
      for (const s of [-1, 1])
        b.box([bar, arched ? h - archRise(p) : h, 0.04], { at: [s * (w / 2 - bar / 2), (arched ? h - archRise(p) : h) / 2, z], ...look })
      b.box([w, bar, 0.04], { at: [0, bar / 2, z], ...look })
      if (!arched) b.box([w, bar, 0.04], { at: [0, h - bar / 2, z], ...look })
      for (let i = 1; i < nx; i++) {
        const x = -w / 2 + (w * i) / nx
        const tall = arched ? topAt(p, x) : h
        b.box([i * 2 === nx ? 0.04 : 0.024, tall, 0.032], { at: [x, tall / 2, z], ...look, bevel: 0.003 })
      }
      for (let i = 1; i < ny; i++) {
        const y = (h * i) / ny
        const wide = arched ? widthAt(p, y) : w
        if (wide > 0.05) b.box([wide, 0.024, 0.03], { at: [0, y, z], ...look, bevel: 0.003 })
      }
    })
  if (inside) b.piece('wood', () => b.box([w + 0.16, 0.035, 0.12], { at: [0, -0.01, -thick - 0.02], surface: 'wood', bevel: 0.006 }))
  if (roll < (style.shutters ?? 0) && !arched) {
    for (const s of [-1, 1]) {
      const swing = open < 0.12 ? 0 : s * (Math.PI - 0.06 - open * 0.25)
      const wide = w / 2 - 0.004
      b.piece('wood', () =>
        b.group({ at: [(s * w) / 2, 0, 0.036], turn: -swing }, () =>
          shutter(b, -s * wide * 0.5, wide, h, c.pick('shutter', style.shutterTint, '#ffffff')),
        ),
      )
    }
  }
  if (planted < (style.box ?? 0)) flowers(b, w, set)
  b.anchor('window', [0, h / 2, 0], { dir: [0, 0, 1], size: [w, h] })
}

/** How high an arched opening is at `x`, and how wide it is at `y`. */
const topAt = (p: Opening, x: number) => {
  const line = outline(p, 0, 12)
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, d] = [line[i], line[i + 1]]
    if ((a[0] <= x && d[0] >= x) || (d[0] <= x && a[0] >= x))
      if (Math.abs(d[0] - a[0]) > 1e-6) return a[1] + ((x - a[0]) / (d[0] - a[0])) * (d[1] - a[1])
  }
  return p.h
}
const widthAt = (p: Opening, y: number) => {
  const line = outline(p, 0, 12)
  let wide = 0
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, d] = [line[i], line[i + 1]]
    if ((a[1] - y) * (d[1] - y) <= 0 && Math.abs(d[1] - a[1]) > 1e-6)
      wide = Math.max(wide, Math.abs(a[0] + ((y - a[1]) / (d[1] - a[1])) * (d[0] - a[0])))
  }
  return wide * 2
}

function shutter(b: Builder, x: number, w: number, h: number, tint: string) {
  const look: PartOptions = { ...painted(tint), bevel: 0.004 }
  const n = 3
  for (let i = 0; i < n; i++) b.box([w / n - 0.004, h, 0.018], { at: [x - w / 2 + (w * (i + 0.5)) / n, h / 2, 0], ...look })
  for (const y of [0.17, 0.83]) b.box([w - 0.02, 0.07, 0.018], { at: [x, h * y, 0.016], ...look })
  for (const y of [0.17, 0.83]) b.box([w * 0.7, 0.022, 0.005], { at: [x - w * 0.12, h * y, 0.027], surface: 'iron', bevel: 0.001 })
}

/** A planted box under a window. */
function flowers(b: Builder, w: number, seed: number) {
  const tones = [
    ['#c4524a', '#e9d9c0'],
    ['#e0b23f', '#d9774a'],
    ['#8f6fb0', '#e6dcea'],
    ['#d98aa0', '#f3e6da'],
  ][seed % 4]
  b.piece('wood', () => {
    b.box([w * 0.94, 0.15, 0.17], { at: [0, -0.15, 0.12], surface: 'wood', top: [1.04, 1.12] })
    for (const s of [-1, 1]) b.beam([s * w * 0.32, -0.36, 0.02], [s * w * 0.32, -0.2, 0.16], 0.035, 0.035)
    if (b.level === 2) return
    b.ball(0.12, { at: [0, -0.05, 0.12], scale: [(w * 0.9) / 0.24, 0.85, 0.85], surface: 'moss', segments: 9 })
    const n = Math.round(w * 26)
    for (let i = 0; i < n; i++) {
      const x = b.rng.range(-0.46, 0.46) * w
      const a = b.rng.range(-0.3, 2.4)
      const r = b.rng.range(0.022, 0.038)
      // A little cup of petals facing out. There are hundreds on a street, so each is five triangles.
      const cup: V2[] = [
        [r, 0],
        [0, r * 0.55],
      ]
      b.lathe(cup, {
        at: [x, -0.05 + Math.sin(a) * 0.115, 0.12 + Math.cos(a) * 0.12],
        turn: [Math.PI / 2 - a, 0, x * 1.5],
        surface: 'silk',
        tint: tones[i % 2],
        segments: 5,
        caps: false,
      })
    }
  })
}

/** A narrow defensive opening: only dressed stone around it. */
function slit(b: Builder, p: Opening, thick: number) {
  b.piece('stone', () => {
    for (const s of [-1, 1]) b.box([0.16, p.h + 0.1, 0.12], { at: [s * (p.w / 2 + 0.07), p.h / 2, -0.03], surface: 'stone', bevel: 0.014 })
    b.box([p.w + 0.36, 0.15, 0.13], { at: [0, p.h + 0.08, -0.03], surface: 'stone', bevel: 0.014 })
    b.box([p.w + 0.36, 0.12, 0.14], { at: [0, -0.05, -0.025], surface: 'stone', bevel: 0.014 })
    b.box([p.w + 0.02, p.h, 0.03], { at: [0, p.h / 2, -Math.max(0.1, thick * 0.8)], surface: 'basalt', tint: '#2b2a2c', bevel: 0 })
  })
  b.anchor('window', [0, p.h / 2, 0], { dir: [0, 0, 1], size: [p.w, p.h] })
}

function door(b: Builder, c: BuildContext, p: Opening, thick: number, _inside: boolean) {
  const { style, w, h } = p
  const fill = style.fill ?? 'boards'
  const stone = style.frame === 'stone'
  b.piece(stone ? 'stone' : 'wood', () => {
    casing(b, c, p, thick, false)
    // The threshold.
    b.box([w + 0.06, 0.05, thick + 0.12], { at: [0, 0.012, -thick / 2 + 0.05], surface: stone ? 'stone' : 'wood', bevel: 0.01 })
  })
  b.anchor('door', [0, 0, 0], { dir: [0, 0, 1], size: [w, h] })
  b.anchor('interact', [w * 0.32, h * 0.48, 0.5], { dir: [0, 0, -1], name: 'door' })
  if (fill === 'none' || fill === 'screen') return
  if (fill === 'curtain') {
    b.piece('cloth', () => {
      b.tube(
        [
          [-w / 2 - 0.08, h - 0.05, 0.05],
          [w / 2 + 0.08, h - 0.05, 0.05],
        ],
        0.018,
        { surface: 'wood' },
      )
      const n = 6
      const m = b.level ? 6 : 16
      b.sheet(
        Array.from({ length: n + 1 }, (_, i) =>
          Array.from({ length: m + 1 }, (_, j): V3 => {
            const u = j / m
            return [(u - 0.5) * w * 1.04, (h - 0.06) * (1 - i / n) + 0.03, 0.05 + Math.sin(u * 19) * 0.022 * (0.4 + i / n)]
          }),
        ),
        { surface: 'hide', tint: c.pick('door', style.fillTint, '#ffffff'), sway: 0.05 },
      )
    })
    return
  }
  if (c.doors === 'none') return
  const tint = c.pick('door', style.fillTint, '#ffffff')
  const pair = fill === 'double' || w > 1.5
  const z = -Math.min(thick * 0.55, 0.12)
  const swing = c.doors === 'open' ? 1.75 : 0
  for (const s of pair ? [-1, 1] : [1]) {
    const wide = pair ? w / 2 - 0.006 : w - 0.012
    b.piece(materialOf(fill === 'slab' ? 'steel' : 'wood'), () =>
      b.group({ at: [(s * w) / 2, 0.035, z], turn: s * swing }, () => leaf(b, p, -s * wide, wide, h - 0.045, fill, tint, s, pair)),
    )
  }
}

/** One door panel. The hinge is at x = 0 and it reaches to `x`. */
function leaf(b: Builder, p: Opening, x: number, w: number, h: number, fill: string, tint: string, s: number, pair: boolean) {
  const arched = Boolean(p.style.top && p.style.top !== 'flat')
  const mid = x / 2
  const look: PartOptions = { ...painted(tint), bevel: 0.006 }
  // Where this panel's local x falls in the whole opening, to follow an arch.
  const top = (u: number) => (arched ? Math.min(h, topAt(p, (s * p.w) / 2 + u) - 0.05) : h)
  if (fill === 'slab') {
    b.box([w, h, 0.05], { at: [mid, h / 2, 0], surface: 'plate', tint, bevel: 0.008, keep: true })
    b.box([w * 0.3, h * 0.24, 0.056], { at: [mid, h * 0.7, 0], surface: 'glass', bevel: 0.004 })
    b.tube(
      [
        [x * 0.86, h * 0.4, 0.06],
        [x * 0.86, h * 0.58, 0.06],
      ],
      0.013,
      { surface: 'steel' },
    )
    return
  }
  const n = b.level === 2 ? 1 : Math.max(3, Math.round(w / 0.17))
  look.keep = b.level === 2
  for (let i = 0; i < n; i++) {
    const u = (x * (i + 0.5)) / n
    const [ua, ub] = [(x * i) / n, (x * (i + 1)) / n]
    if (arched) {
      const [ta, tb] = [top(ua), top(ub)]
      const [l, r] = ua < ub ? [ua, ub] : [ub, ua]
      const [tl, tr] = ua < ub ? [ta, tb] : [tb, ta]
      b.extrude(
        [
          [l + 0.002, 0],
          [r - 0.002, 0],
          [r - 0.002, tr],
          [(l + r) / 2, Math.max(top(u), (tl + tr) / 2)],
          [l + 0.002, tl],
        ],
        0.042,
        look,
      )
    } else b.box([w / n - 0.004, h, 0.042], { at: [u, h / 2, 0], ...look })
  }
  if (fill === 'panels') {
    // Raised panels between rails.
    for (const y of [0.05, 0.42, 0.93]) b.box([w, 0.13, 0.026], { at: [mid, h * y + 0.03, 0.03], ...look })
    for (const k of [0.07, 0.93]) b.box([0.11, h, 0.028], { at: [x * k, h / 2, 0.03], ...look })
  } else {
    // Iron straps reach across from the hinge.
    for (const y of [0.17, 0.76]) {
      b.box([w * 0.82, 0.045, 0.008], { at: [x * 0.43, h * y, 0.025], surface: 'iron', bevel: 0.002 })
      b.extrude(
        [
          [0, -0.045],
          [0.07, 0],
          [0, 0.045],
          [-0.03, 0],
        ].map(([q, r]): V2 => [q * Math.sign(x), r]),
        0.008,
        { at: [x * 0.84, h * y, 0.025], surface: 'iron', bevel: 0.002 },
      )
      for (const k of [0.12, 0.42, 0.7]) b.stud([x * k, h * y, 0.029], [0, 0, 1], 0.011)
    }
    for (const y of [0.17, 0.76]) b.box([w * 0.94, 0.13, 0.024], { at: [mid, h * y, -0.03], ...look })
  }
  b.ring(0.05, 0.0075, {
    at: [x * (pair ? 0.9 : 0.87), h * 0.47, 0.04],
    turn: [Math.PI / 2 - 0.1, 0, 0],
    surface: 'iron',
    segments: 14,
    sides: 6,
  })
  b.box([0.055, 0.075, 0.008], { at: [x * (pair ? 0.9 : 0.87), h * 0.47 + 0.05, 0.026], surface: 'iron', bevel: 0.002 })
}

/** A little roof on brackets. */
function hood(b: Builder, c: BuildContext, p: Opening) {
  const [w, deep] = [p.w + 0.7, 0.75]
  const y = p.h + 0.24
  const look: PartOptions = painted(c.pick('trim', p.style.frameTint, '#ffffff'))
  for (const s of [-1, 1])
    b.piece('wood', () => {
      b.beam([s * (w / 2 - 0.12), y - 0.02, 0], [s * (w / 2 - 0.12), y - 0.02, deep - 0.08], 0.08, 0.08, look)
      const n = b.level ? 3 : 7
      b.sweep(
        Array.from({ length: n + 1 }, (_, i): V3 => {
          const a = ((i / n) * Math.PI) / 2
          return [s * (w / 2 - 0.12), y - 0.6 + Math.sin(a) * 0.56, 0.03 + (1 - Math.cos(a)) * (deep - 0.2)]
        }),
        rect(0.07, 0.08),
        { up: [1, 0, 0], ...look },
      )
    })
  b.piece('wood', () => {
    const rows = b.level ? 1 : 3
    for (let i = 0; i < rows; i++)
      b.box([w + 0.1, 0.03, deep / rows + 0.12], {
        at: [0, y + 0.27 - ((i + 0.5) / rows) * 0.25, ((i + 0.5) / rows) * deep],
        turn: [0.3, 0, 0],
        surface: 'shingles',
        bevel: 0.006,
      })
  })
}

/** A platform with a railing, on brackets. */
export function balcony(b: Builder, c: BuildContext, p: Opening) {
  const [w, deep] = [p.w + 1.1, 0.95]
  const look: PartOptions = { ...painted(c.pick('trim', p.style.frameTint, '#ffffff')), bevel: 0.008 }
  for (const s of [-1, 1])
    b.piece('wood', () => {
      b.beam([s * (w / 2 - 0.15), -0.16, -0.05], [s * (w / 2 - 0.15), -0.16, deep], 0.1, 0.13, look)
      b.beam([s * (w / 2 - 0.15), -0.75, 0.03], [s * (w / 2 - 0.15), -0.2, deep * 0.72], 0.08, 0.09, look)
    })
  b.piece('wood', () => {
    const n = 5
    for (let i = 0; i < n; i++) b.box([w, 0.035, deep / n - 0.006], { at: [0, -0.075, (deep * (i + 0.5)) / n], ...look })
  })
  b.piece('wood', () =>
    railing(
      b,
      [
        [-w / 2 + 0.05, -0.06, 0.05],
        [-w / 2 + 0.05, -0.06, deep - 0.05],
        [w / 2 - 0.05, -0.06, deep - 0.05],
        [w / 2 - 0.05, -0.06, 0.05],
      ],
      0.92,
      look,
    ),
  )
  b.collide({ kind: 'box', half: [w / 2, 0.06, deep / 2] }, { at: [0, -0.1, deep / 2], surface: 'wood' })
}

/** Posts, a handrail, and balusters through the given points. */
export function railing(b: Builder, path: V3[], h: number, look: PartOptions, gap = 0.17) {
  path.forEach(([x, y, z], i) => {
    if (i < path.length) b.box([0.08, h + 0.06, 0.08], { at: [x, y, z], from: 'base', ...look })
  })
  for (let i = 0; i + 1 < path.length; i++) {
    const [a, d] = [path[i], path[i + 1]]
    const up = (p: V3, y: number): V3 => [p[0], p[1] + y, p[2]]
    b.beam(up(a, h - 0.02), up(d, h - 0.02), 0.09, 0.05, { front: [0, 1, 0], ...look })
    b.beam(up(a, 0.12), up(d, 0.12), 0.05, 0.05, { front: [0, 1, 0], ...look })
    const l = hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2])
    const n = Math.max(1, Math.round(l / gap))
    for (let k = 1; k < n; k++) {
      const t = k / n
      const q: V3 = [a[0] + (d[0] - a[0]) * t, a[1] + (d[1] - a[1]) * t + 0.12, a[2] + (d[2] - a[2]) * t]
      b.box([0.032, h - 0.15, 0.032], { at: q, from: 'base', ...look, bevel: 0.004 })
    }
  }
}

/** An open wooden stair, for floors high above the ground. */
export function stair(b: Builder, w: number, h: number, look: PartOptions) {
  const n = Math.round(h / 0.2)
  const run = n * 0.24
  for (const s of [-1, 1])
    b.piece('wood', () => b.beam([(s * w) / 2, h - 0.12, -0.02], [(s * w) / 2, -0.1, run], 0.055, 0.22, { front: [0, 1, 0], ...look }), {
      anchored: true,
    })
  for (let i = 0; i < n; i++)
    b.piece('wood', () => b.box([w - 0.05, 0.045, 0.27], { at: [0, h - ((i + 1) * h) / n + 0.03, (i + 0.62) * 0.24], ...look }))
  for (const s of [-1, 1])
    b.piece(
      'wood',
      () => {
        b.box([0.075, 1.0, 0.075], { at: [s * (w / 2 + 0.03), 0, run - 0.1], from: 'base', ...look })
        b.beam([s * (w / 2 + 0.03), h + 0.86, 0.02], [s * (w / 2 + 0.03), 0.93, run - 0.1], 0.06, 0.06, { front: [0, 1, 0], ...look })
      },
      { anchored: true },
    )
  b.collide(
    { kind: 'hull', points: new Float32Array([-1, 1].flatMap((s) => [(s * w) / 2, h, 0, (s * w) / 2, -0.1, 0, (s * w) / 2, 0, run])) },
    { surface: 'wood' },
  )
}

/** Steps down to the ground in front of a door whose floor is `h` up. */
export function steps(b: Builder, w: number, h: number, surface: string, tint = '#ffffff') {
  const n = Math.max(1, Math.round(h / 0.19))
  for (let i = 0; i < n; i++) {
    const y = h - ((i + 1) * h) / n
    b.piece(
      materialOf(surface),
      () =>
        b.box([w + 0.3 + i * 0.14, h / n + y, 0.32], {
          at: [0, 0, 0.16 + i * 0.3],
          from: 'base',
          surface,
          tint,
          bevel: 0.022,
          loose: 0.006,
        }),
      { anchored: true },
    )
  }
  b.collide({ kind: 'box', half: [w / 2 + 0.2, h / 2, 0.02 + n * 0.15] }, { at: [0, h / 2 - h / n / 2, n * 0.15], surface })
}
