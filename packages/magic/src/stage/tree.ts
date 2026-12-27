import { clamp, type Entity, hash01, lerp, smoothstep } from '@gf/core'
import type { StaticHandle } from '@gf/physics'
import type { Effect } from '@gf/vfx'
import { ash, embers, smoke } from '@gf/vfx/library/index'
import { CatmullRomCurve3, Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import type { Magic } from '../cast/service.ts'
import { type Grown, type Growth, RootBuilder, rootMaterial } from './roots.ts'

/** Meters, before scaling. */
export const TREE = { height: 37, crown: 17, trunk: 2.1 }
/** Share of the growth at which the trunk is as thick as it gets, and people around it have been thrown clear. */
const RISEN = 0.3

const UP = new Vector3(0, 1, 0)

/**
 * A tree the size of a cathedral, woven from the same roots as the bridges.
 * Every strand begins as a root, climbs the trunk, and ends as a limb. It
 * stands until it burns or someone cuts it down.
 */
export class GreatTree implements Grown {
  readonly magic: Magic
  readonly by: Entity
  readonly at: Vector3
  readonly scale: number
  /** Seconds until it is fully grown. */
  readonly takes: number
  mesh: THREE.Mesh | null = null
  done = false
  age = 0
  private readonly growth: Growth = { front: 0, char: 0, gone: 0 }
  private trunk: StaticHandle | null = null
  private burning = 0
  private fires: Effect[] = []
  private falling: { axis: Vector3; time: number; from: Quaternion } | null = null

  constructor(magic: Magic, by: Entity, at: Vector3, seed: number, scale = 1, takes = 1.5) {
    this.magic = magic
    this.by = by
    this.at = at.clone()
    this.scale = scale
    this.takes = takes
    const render = magic.game.maybe('render')
    if (!render) return
    const mesh = new THREE.Mesh(treeGeometry(seed, scale < SMALL), rootMaterial(magic))
    mesh.name = 'magic:great-tree'
    mesh.position.copy(at)
    mesh.scale.setScalar(scale)
    mesh.rotation.y = hash01(seed, 77) * Math.PI * 2
    mesh.castShadow = mesh.receiveShadow = true
    mesh.userData.growth = this.growth
    render.add(mesh)
    this.mesh = mesh
  }

  /** Middle of the crown. */
  get heart(): Vector3 {
    return this.at.clone().addScaledVector(UP, TREE.height * 0.76 * this.scale)
  }

  step(dt: number) {
    this.age += dt
    const g = this.growth
    // Bursts out of the ground, then slows as the crown spreads.
    const t = Math.min(1, this.age / this.takes)
    g.front = 1.12 * (1 - (1 - t) ** 2.1)
    const physics = this.magic.game.maybe('physics')
    if (physics && !this.trunk && !this.falling && g.front > RISEN && g.gone === 0) {
      const half = TREE.height * 0.27 * this.scale
      this.trunk = physics.addStatic(
        { kind: 'cylinder', radius: TREE.trunk * this.scale, halfHeight: half },
        this.at.clone().addScaledVector(UP, half),
        null,
        { surface: 'wood' },
      )
    }
    if (this.falling) this.topple(dt)
    if (!this.burning) return
    this.burning += dt
    g.char = smoothstep(0.5, 5, this.burning)
    g.gone = clamp((this.burning - 5) / 3.5, 0, 1)
    if (g.gone > 0.45) this.drop()
    if (g.gone >= 1) this.remove()
  }

  near(p: Vector3): number {
    const high = p.y - this.at.y
    const off = Math.hypot(p.x - this.at.x, p.z - this.at.z)
    const thick = high < 3 * this.scale ? 4 : TREE.trunk
    return Math.hypot(Math.max(0, off - thick * this.scale), Math.max(0, high - TREE.height * this.scale, -high))
  }

  /** Fire climbs it from the bottom, takes the leaves first, and brings it down. */
  burn() {
    if (this.burning || this.growth.front < 0.5) return
    this.burning = 0.001
    const { vfx } = this.magic
    const forever = Number.POSITIVE_INFINITY
    for (let i = 0; i < 7; i++) {
      const crown = i > 1
      const a = i * 2.4
      const r = crown ? TREE.crown * 0.55 : 0
      const at = this.at
        .clone()
        .add(
          new Vector3(Math.cos(a) * r, crown ? TREE.height * (0.62 + 0.05 * (i % 3)) : 5 + i * 9, Math.sin(a) * r).multiplyScalar(
            this.scale,
          ),
        )
      const fx = vfx.spawn({ at, palette: 'fire', seconds: forever, scale: this.scale })
      fx.flames({
        count: crown ? 16 : 10,
        radius: crown ? 5.5 : 1.8,
        height: [
          [0, 0],
          [0.5, crown ? 6.5 : 7],
          [1, 0],
        ],
        girth: 0.7,
        ground: false,
        enter: 0.7 + i * 0.3,
        exit: 1.2,
      })
      if (i % 2) fx.stream(embers, 26, forever, { spread: 9, size: 2.2, speed: 1.4 })
      if (i === 3 || i === 0)
        fx.light({
          bright: [
            [0, 0],
            [0.5, 2],
            [1, 0],
          ],
          reach: 38 * this.scale,
          flicker: 0.5,
          enter: 1.2,
          exit: 1,
          priority: 1,
        }).stream(smoke, 5, forever, { palette: 'smoke', size: 5, spread: 8, at: [0, 5, 0] })
      this.fires.push(fx)
    }
  }

  cut(at: Vector3, normal: Vector3, extent: number, from: Vector3): boolean {
    if (this.falling || this.done || Math.hypot(at.x - this.at.x, at.z - this.at.z) > extent + TREE.trunk * this.scale) return false
    if (Math.abs(normal.y) > 0.15) {
      const high = at.y - (normal.x * (this.at.x - at.x) + normal.z * (this.at.z - at.z)) / normal.y - this.at.y
      if (high < -4 || high > TREE.height * 0.6 * this.scale) return false
    }
    this.fell(new Vector3().subVectors(this.at, from).setY(0))
    return true
  }

  /** Bring it down, away from a blow. */
  fell(toward: Vector3) {
    if (this.falling || this.done) return
    if (toward.lengthSq() < 1e-6) toward.set(1, 0, 0)
    this.drop()
    this.falling = {
      axis: new Vector3().crossVectors(UP, toward.normalize()).normalize(),
      time: 0,
      from: this.mesh?.quaternion.clone() ?? new Quaternion(),
    }
    this.magic.game.events.emit('sound', { name: 'tree/crack', at: this.at.clone(), volume: 1, pitch: 0.6 })
  }

  private topple(_dt: number) {
    const f = this.falling as NonNullable<typeof this.falling>
    const was = f.time
    f.time += this.magic.game.time.fixedDt
    // It hesitates, and then nothing can stop it.
    const angle = Math.min(1.5, 0.02 * (Math.exp(f.time * 1.75) - 1))
    this.mesh?.quaternion.setFromAxisAngle(f.axis, angle).multiply(f.from)
    const lands = Math.log(1.5 / 0.02 + 1) / 1.75
    if (was < lands && f.time >= lands) {
      const way = new Vector3().crossVectors(f.axis, UP)
      for (let i = 1; i <= 4; i++) {
        const p = this.at.clone().addScaledVector(way, TREE.height * 0.24 * i * this.scale)
        p.y = this.magic.surfaceAt(p.x, p.z, p.y + 8)
        this.magic.game.events.emit('world:impact', {
          at: p,
          radius: (3 + i) * this.scale,
          power: 26,
          element: 'nature',
          source: this.by,
          direction: way.clone(),
        })
        this.magic.vfx
          .spawn({ at: p, palette: 'dust', scale: this.scale, seconds: 2.4 })
          .billow({
            form: 'ring',
            count: 16,
            spread: [
              [0, 1],
              [1, 9, 'expoOut'],
            ],
            size: [
              [0, 1],
              [1, 3.4],
            ],
            rise: 1.4,
            life: 2.2,
            erode: [
              [0, 0.1],
              [1, 1],
            ],
          })
          .shake(0.5, 0.6)
      }
      this.magic.game.events.emit('sound', { name: 'tree/fall', at: this.at.clone().addScaledVector(way, 14), volume: 1, pitch: 0.7 })
    }
    this.growth.gone = clamp((f.time - lands - 4) / 3, 0, 1)
    if (this.growth.gone >= 1) this.remove()
  }

  private drop() {
    this.trunk?.remove()
    this.trunk = null
    for (const f of this.fires) f.stop(1.2)
    if (this.fires.length)
      this.magic.vfx.spawn({ at: this.heart, palette: 'ash', scale: this.scale, seconds: 5 }).burst(ash, 80, { spread: 24, size: 2 })
    this.fires = []
  }

  remove() {
    if (this.done) return
    this.done = true
    this.drop()
    // The geometry is shared by every tree with the same seed, so it stays.
    this.mesh?.removeFromParent()
  }
}

const grown = new Map<string, THREE.BufferGeometry>()
/** Trees below this scale use the light mesh. */
const SMALL = 0.5

/** Two trees are enough: they're turned, scaled, and seen from every side. */
export const TREES = [11, 29]

/** Builds the tree for a seed, once. It takes long enough to drop a frame, so the spell prepares these while the game loads. */
export function treeGeometry(seed: number, small = false): THREE.BufferGeometry {
  const key = `${seed}:${small}`
  const old = grown.get(key)
  if (old) return old
  // A sapling fills a tenth of the screen a great tree does, so it gets a fifth of the triangles.
  const [rings, around, sprays, spread] = small ? [16, 5, 9, 2] : [46, 8, 40, 1]
  const h = (a: number, b = 0) => hash01(a, b, seed)
  const roots = new RootBuilder()
  const { height, crown } = TREE
  /** Where along a strand it stops being a root, and where the limb leaves the trunk. */
  const foot = 0.3
  const fork = 0.62
  const strands = 11
  const tips: { at: Vector3; when: number; size: number }[] = []
  const v = new Vector3()

  for (let i = 0; i < strands; i++) {
    const inner = i % 4 === 3
    const turn = (i / strands) * Math.PI * 2 + (h(i, 1) - 0.5) * 0.4
    const polar = (r: number, y: number, a: number) => new Vector3(Math.cos(turn + a) * r, y, Math.sin(turn + a) * r)
    const wide = inner ? crown * (0.2 + 0.2 * h(i, 2)) : crown * (0.62 + 0.3 * h(i, 2))
    const high = inner ? height * (0.86 + 0.1 * h(i, 3)) : height * (0.56 + 0.26 * h(i, 3))
    const path = new CatmullRomCurve3([
      polar(9.5 + h(i, 4) * 5, -0.9, -0.5 + h(i, 5) * 0.5),
      polar(7, 0.1 + h(i, 6) * 0.35, -0.25 + h(i, 7) * 0.2),
      polar(4.1, 0.9 + h(i, 8) * 0.5, -0.05),
      polar(2.15, 3.4, 0.2),
      polar(1.55, 8.5, 0.62),
      polar(1.4, height * 0.36, 1.05),
      polar(inner ? 1.2 : 2.2, height * 0.46, 1.35),
      polar(lerp(1.6, wide, 0.42), lerp(height * 0.46, high, 0.58), 1.5),
      polar(wide * 0.8, lerp(height * 0.46, high, 0.9), 1.58 + (h(i, 9) - 0.5) * 0.3),
      polar(wide, high, 1.62 + (h(i, 9) - 0.5) * 0.5),
    ])
    const length = path.getLength()
    const when = (t: number) => (t < foot ? (foot - t) * 0.9 : ((t - foot) / (1 - foot)) * 0.72)
    const girth = (t: number) =>
      t < foot
        ? lerp(0.1, 0.92, smoothstep(0, foot, t))
        : t < fork
          ? lerp(0.92, 0.66, (t - foot) / (fork - foot))
          : lerp(0.66, 0.09, ((t - fork) / (1 - fork)) ** 0.8)
    roots.strand({ at: (t, out) => path.getPointAt(clamp(t, 0, 1), out), radius: girth, when, length, rings, around, seed: seed + i })
    tips.push({ at: path.getPointAt(1), when: when(1), size: 1.1 })

    // Boughs leave each limb, reach outward, and droop a little at the end.
    const boughs = inner ? 4 : 5
    for (let j = 0; j < boughs; j++) {
      const t = lerp(fork + 0.1, 0.94, (j + h(i, j + 20) * 0.7) / boughs)
      const from = path.getPointAt(t)
      const dir = path.getTangentAt(t)
      const a = h(i, j + 30) * Math.PI * 2
      const away = new Vector3(from.x, 0, from.z).normalize()
      dir
        .multiplyScalar(0.5)
        .add(v.set(Math.cos(a) * 0.75, 0.35 + h(i, j + 40) * 0.5, Math.sin(a) * 0.75))
        .addScaledVector(away, 0.55)
        .normalize()
      const reach = lerp(3.6, 6.8, h(i, j + 50)) * (inner ? 0.8 : 1)
      const mid = from.clone().addScaledVector(dir, reach * 0.55)
      mid.y += 0.5
      const end = from.clone().addScaledVector(dir, reach)
      const bough = new CatmullRomCurve3([from, mid, end])
      const start = when(t)
      roots.strand({
        at: (u, out) => bough.getPoint(clamp(u, 0, 1), out),
        radius: (u) => lerp(girth(t) * 0.62, 0.05, u),
        when: (u) => start + u * 0.13,
        length: reach,
        rings: small ? 3 : 8,
        around: small ? 4 : 6,
        seed: seed + i * 7 + j,
      })
      tips.push({ at: end, when: start + 0.13, size: 0.75 + h(i, j + 60) * 0.5 })
    }
  }

  // Foliage gathers in clumps with gaps between them, so limbs and sky show through.
  const middle = new Vector3(0, height * 0.66, 0)
  const out = new Vector3()
  const light = new Vector3()
  const away = new Vector3()
  tips.forEach((tip, k) => {
    const wide = 3.1 * tip.size
    const count = Math.round(sprays * tip.size)
    away.subVectors(tip.at, middle).normalize()
    for (let i = 0; i < count; i++) {
      // Evenly over a flattened dome, a few beneath it.
      const y = 1 - ((i + 0.5) / count) * 1.35
      const a = i * 2.39996 + h(k, 5) * 6
      const r = Math.sqrt(Math.max(0, 1 - y * y))
      out.set(Math.cos(a) * r, y, Math.sin(a) * r)
      const deep = 0.62 + 0.38 * h(i, k + 200)
      const at = tip.at.clone().add(v.set(out.x * wide * deep, out.y * wide * 0.62 * deep, out.z * wide * deep))
      light.copy(out).multiplyScalar(0.75).addScaledVector(away, 0.45).add(UP.clone().multiplyScalar(0.25)).normalize()
      // Stems lie over the surface of the clump and hang down at its rim.
      out.set(out.x + (h(i, k + 300) - 0.5) * 0.9, 0.15 - 0.55 * (1 - y), out.z + (h(i, k + 301) - 0.5) * 0.9).normalize()
      const when = tip.when + 0.03 + 0.1 * h(i, k + 400)
      const blossom = h(i, k + 500) < 0.09
      roots.spray(
        at,
        out.clone(),
        light.clone(),
        lerp(1.5, 2.5, h(i, k + 600)) * (blossom ? 0.55 : 1) * spread,
        Math.min(0.98, when + (blossom ? 0.06 : 0)),
        clamp(0.18 + 0.42 * (y * 0.5 + 0.5) + 0.25 * Math.max(0, away.y) + 0.22 * h(i, k + 700), 0, 1),
        blossom,
      )
    }
  })
  const g = roots.build()
  grown.set(key, g)
  return g
}
