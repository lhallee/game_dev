import { clamp, type Entity, hash01, hypot, lerp } from '@gf/core'
import type { StaticHandle } from '@gf/physics'
import type { Effect } from '@gf/vfx'
import { CatmullRomCurve3, Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import type { Magic } from '../cast/service.ts'
import { type Grown, type Growth, RootBuilder, rootMaterial } from './roots.ts'

/** Half the width people can walk on, in meters. */
const HALF = 1.15
/** Meters per second that roots grow. */
const PACE = 17
/** Meters between the flowers that light the way. */
const LANTERNS = 3.4
/** Every so many of them casts light on the wood. The others only glow. */
const CASTS = 3

/**
 * A walkway of braided roots between two places. It grows from the first end
 * to the second, carries weight as it goes, and stays until fire takes it.
 */
export class RootBridge implements Grown {
  readonly magic: Magic
  readonly by: Entity
  readonly from: Vector3
  readonly to: Vector3
  readonly length: number
  readonly path: CatmullRomCurve3
  mesh: THREE.Mesh | null = null
  /** Seconds until it has grown across. */
  readonly takes: number
  done = false
  private readonly growth: Growth = { front: 0, char: 0, gone: 0 }
  private readonly steps: { at: Vector3; turn: Quaternion; half: number; t: number }[] = []
  private readonly boards: StaticHandle[] = []
  private burning = 0
  private fire: Effect[] = []
  private readonly lamps: { at: Vector3; t: number }[] = []
  private lit: Effect[] = []

  constructor(magic: Magic, by: Entity, from: Vector3, to: Vector3, seed: number, width = 1) {
    this.magic = magic
    this.by = by
    this.from = from.clone()
    this.to = to.clone()
    const flat = hypot(to.x - from.x, to.z - from.z)
    // A gentle arch that clears whatever is between, and meets the ground at both ends.
    const rise = 0.35 + flat * 0.075
    const at = (t: number, up: number) => new Vector3().lerpVectors(from, to, t).setY(lerp(from.y, to.y, t) + up)
    this.path = new CatmullRomCurve3([
      at(-0.03, -0.45),
      at(0, -0.08),
      at(0.25, rise * 0.74),
      at(0.5, rise),
      at(0.75, rise * 0.74),
      at(1, -0.08),
      at(1.03, -0.45),
    ])
    this.length = this.path.getLength()
    this.takes = this.length / PACE
    const n = Math.max(3, Math.round(this.length / 1.5))
    const a = new Vector3()
    const b = new Vector3()
    for (let i = 0; i < n; i++) {
      this.path.getPointAt(i / n, a)
      this.path.getPointAt((i + 1) / n, b)
      const dir = b.clone().sub(a)
      const half = dir.length() / 2
      const turn = new Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(b, a, Y))
      this.steps.push({ at: a.clone().lerp(b, 0.5), turn, half, t: (i + 0.5) / n })
    }
    lanternsOf(this.length).forEach(({ t }, i) => {
      if (i % CASTS === 1) this.lamps.push({ at: this.path.getPointAt(t).setY(this.path.getPointAt(t).y + 1.3), t })
    })
    const render = magic.game.maybe('render')
    if (!render) return
    const mesh = new THREE.Mesh(braid(this.path, this.length, seed, width), rootMaterial(magic))
    mesh.name = 'magic:root-bridge'
    mesh.position.copy(from)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.growth = this.growth
    render.add(mesh)
    this.mesh = mesh
  }

  step(dt: number) {
    const g = this.growth
    g.front = Math.min(1.12, g.front + dt / this.takes)
    const physics = this.magic.game.maybe('physics')
    while (physics && this.boards.length < this.steps.length && this.steps[this.boards.length].t < g.front && !this.burning) {
      const s = this.steps[this.boards.length]
      this.boards.push(
        physics.addStatic({ kind: 'box', half: [HALF, 0.16, s.half + 0.06] }, s.at.clone().setY(s.at.y - 0.1), s.turn, { surface: 'wood' }),
      )
    }
    while (!this.burning && this.lit.length < this.lamps.length && this.lamps[this.lit.length].t < g.front - 0.08) {
      const fx = this.magic.vfx.spawn({ at: this.lamps[this.lit.length].at, palette: 'gold', seconds: Number.POSITIVE_INFINITY, scale: 1 })
      this.lit.push(fx.light({ bright: 0.28, reach: 8, priority: 0, enter: 0.7, exit: 0.5 }))
    }
    if (!this.burning) return
    this.burning += dt
    g.char = clamp(this.burning / 2.5, 0, 1)
    g.gone = clamp((this.burning - 3.2) / 2, 0, 1)
    if (g.gone > 0.3) this.drop()
    if (g.gone >= 1) this.remove()
  }

  /** Distance from its path, for fire and blades. */
  near(p: Vector3): number {
    let best = Number.POSITIVE_INFINITY
    for (const s of this.steps) best = Math.min(best, s.at.distanceTo(p))
    return best
  }

  /** Fire runs along it from end to end. Then it falls. */
  burn() {
    if (this.burning || this.growth.front < 0.2) return
    this.burning = 0.001
    this.darken()
    for (let i = 0; i < this.steps.length; i += 2) {
      const s = this.steps[i]
      const fx = this.magic.vfx.spawn({ at: s.at, palette: 'fire', seconds: Number.POSITIVE_INFINITY, scale: 1 })
      fx.flames({
        count: 9,
        radius: 1.1,
        height: [
          [0, 0],
          [0.5, 1.7],
          [1, 0],
        ],
        ground: false,
        enter: 0.5 + i * 0.05,
      })
      if (i % 4 === 0) fx.light({ at: [0, 1.7, 0], bright: 0.9, reach: 9, flicker: 0.5, enter: 0.5 })
      this.fire.push(fx)
    }
  }

  private darken() {
    for (const f of this.lit) f.stop(0.5)
    this.lit = []
  }

  private drop() {
    this.darken()
    for (const b of this.boards) b.remove()
    this.boards.length = 0
    this.steps.length = 0
    for (const f of this.fire) f.stop(0.8)
    this.fire = []
  }

  remove() {
    if (this.done) return
    this.done = true
    this.drop()
    this.mesh?.removeFromParent()
    this.mesh?.geometry.dispose()
  }
}

const Y = new Vector3(0, 1, 0)

/** Where lantern flowers grow, by share of the way: left and right in turn. */
function lanternsOf(length: number): { t: number; side: number }[] {
  const n = Math.max(3, Math.round(length / LANTERNS))
  return Array.from({ length: n }, (_, i) => ({ t: (i + 0.5) / n, side: i % 2 ? 1 : -1 }))
}

interface Strand {
  /** Where it runs beside the path, and how far above it, by share of the way. */
  side: (t: number, m: number) => number
  up: (t: number, m: number) => number
  radius: number
  leaves: number
}

/** Roots woven along a path: a deck to walk on, rails that arch beside it, and loose ends hanging below. */
function braid(path: CatmullRomCurve3, length: number, seed: number, width: number): THREE.BufferGeometry {
  const h = (a: number, b = 0) => hash01(a, b, seed)
  const strands: Strand[] = []
  const deck = 7
  for (let i = 0; i < deck; i++) {
    const s = (i / (deck - 1) - 0.5) * 2 * HALF * 0.92
    const p = h(i, 1) * 6.28
    const w = 0.5 + h(i, 2) * 0.35
    strands.push({
      side: (_t, m) => (s + Math.sin(m * w + p) * 0.17) * width,
      up: (_t, m) => -0.19 + Math.cos(m * w * 1.3 + p) * 0.045,
      radius: 0.19 + h(i, 3) * 0.07,
      leaves: 0.25,
    })
  }
  for (const e of [-1, 1])
    for (let j = 0; j < 3; j++) {
      const p = h(j + 10, e + 2) * 6.28
      const wave = 0.62 + h(j, e + 7) * 0.25
      // Rails leave the deck, arch up, and come back down to it.
      strands.push({
        side: (_t, m) => e * (HALF + 0.12 + Math.sin(m * wave + p) * 0.12) * width,
        up: (t, m) => lerp(-0.2, 0.36 + j * 0.2 + Math.sin(m * wave * 1.4 + p) * 0.24, Math.min(1, t * 9, (1 - t) * 9)),
        radius: 0.12 - j * 0.022,
        leaves: 1,
      })
    }
  for (let j = 0; j < 4; j++) {
    const p = h(j, 20) * 6.28
    strands.push({
      side: (_t, m) => Math.sin(m * 0.42 + p) * 0.8 * width,
      up: (t, m) => -0.42 - Math.abs(Math.sin(m * 0.33 + p)) * 0.5 * Math.min(1, t * 6, (1 - t) * 6),
      radius: 0.15 + h(j, 21) * 0.08,
      leaves: 0.2,
    })
  }
  const roots = new RootBuilder()
  const base = new Vector3()
  const along = new Vector3()
  const side = new Vector3()
  const up = new Vector3()
  // The mesh stands where the walkway begins.
  const start = path.points[1].clone()
  start.y += 0.08
  const center = (s: Strand, t: number, out: Vector3) => {
    const k = clamp(t, 0, 1)
    path.getPointAt(k, base)
    path.getTangentAt(k, along)
    side.crossVectors(along, Y).normalize()
    up.crossVectors(side, along).normalize()
    const m = k * length
    return out.copy(base).addScaledVector(side, s.side(k, m)).addScaledVector(up, s.up(k, m)).sub(start)
  }
  const c = new Vector3()
  const out = new Vector3()
  strands.forEach((s, si) => {
    const lag = h(si, 30) * 0.05
    roots.strand({
      at: (t, p) => center(s, t, p),
      // Thick where it grips the ground at either end.
      radius: (t) => s.radius * (1 + 0.9 * Math.max(0, 1 - Math.min(t, 1 - t) * 14)),
      when: (t) => t * 0.94 + lag,
      length,
      rings: Math.max(12, Math.round(length / 0.34)),
      seed: seed + si,
    })
    // Leaves along the thinner roots.
    const count = Math.round(length * 5.5 * s.leaves)
    for (let l = 0; l < count; l++) {
      const t = h(l, si + 70)
      center(s, t, c)
      const q = h(l, si + 71) * 6.28
      const size = 0.09 + 0.12 * h(l, si + 72)
      out
        .copy(side)
        .multiplyScalar(Math.cos(q))
        .addScaledVector(up, Math.abs(Math.sin(q)) * 0.9 + 0.2)
        .normalize()
      c.addScaledVector(out, s.radius * 0.9)
      out.multiplyScalar(size * 1.5).addScaledVector(along, (h(l, si + 73) - 0.5) * size * 2)
      roots.leaf(c.clone(), out.clone(), size, t * 0.94 + 0.07 + h(l, si + 74) * 0.08, h(l, si + 75))
    }
  })
  // Lanterns bow the way the bridge leads, and a little outward, clear of whoever walks here.
  const lean = new Vector3()
  lanternsOf(length).forEach(({ t, side: e }, i) => {
    const rail = strands[deck + (e < 0 ? 0 : 3) + 1]
    center(rail, t, c)
    lean
      .copy(along)
      .addScaledVector(side, e * 0.55)
      .setY(0)
      .normalize()
    roots.lantern(c.clone(), lean.clone(), 0.85 + h(i, 90) * 0.4, t * 0.94 + 0.07, seed + 200 + i)
  })
  return roots.build()
}
