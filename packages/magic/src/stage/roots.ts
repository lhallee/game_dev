import { hash01 } from '@gf/core'
import { applyMaps } from '@gf/procgen'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  attribute,
  float,
  mix,
  normalGeometry,
  positionGeometry,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from '@gf/render/tsl'
import { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import type { Magic } from '../cast/service.ts'

/** How far something grown by a spell has come. Set it as `mesh.userData.growth`. */
export interface Growth {
  /** How much of it has arrived, 0..1 and a little beyond. */
  front: number
  char: number
  /** Eaten away, 0..1. */
  gone: number
}

/** Something spells grew that stays until fire or a blade takes it. */
export interface Grown {
  readonly done: boolean
  step(dt: number): void
  /** Meters from its wood to a point. */
  near(p: Vector3): number
  burn(): void
  remove(): void
  /** A flat cut went through the area. Fall, if it went through this. */
  cut?(at: Vector3, normal: Vector3, extent: number, from: Vector3): boolean
}

export interface StrandOptions {
  /** Middle of the strand at `t`, 0..1. */
  at: (t: number, out: Vector3) => Vector3
  radius: (t: number) => number
  /** When each part arrives, on the scale of `Growth.front`. */
  when: (t: number) => number
  /** Meters, for the texture. */
  length: number
  rings: number
  around?: number
  seed: number
}

/** What a quad of foliage is. The fraction above it is its shade, dark to light. */
const LEAF = 1
const SPRAY = 2
const BLOSSOM = 3
const LANTERN = 4

/** Outline of a lantern flower: radius, and how far below its stalk, in meters. */
const BELL = [
  [0.02, 0],
  [0.1, 0.05],
  [0.155, 0.17],
  [0.14, 0.29],
  [0.105, 0.36],
  [0.15, 0.42],
] as const

const c = new Vector3()
const d = new Vector3()
const a = new Vector3()
const b = new Vector3()
const n = new Vector3()

/** Collects roots, limbs, and leaves into one mesh that can grow, glow, and burn. */
export class RootBuilder {
  private readonly pos: number[] = []
  private readonly normal: number[] = []
  private readonly map: number[] = []
  /** Where each point grows out from, and when it arrives. */
  private readonly root: number[] = []
  private readonly kind: number[] = []
  private readonly index: number[] = []

  /** A round root or limb. */
  strand(o: StrandOptions) {
    const { rings, around = 8, seed } = o
    const first = this.pos.length / 3
    a.set(0, 0, 0)
    for (let r = 0; r <= rings; r++) {
      const t = r / rings
      o.at(t, c)
      o.at(Math.min(1, t + 0.5 / rings), d)
      if (t >= 1)
        d.copy(c)
          .multiplyScalar(2)
          .sub(o.at(1 - 0.5 / rings, b))
      d.sub(c)
      if (d.lengthSq() < 1e-9) d.set(0, 1, 0)
      d.normalize()
      // Carry the last ring's sideways direction along, so the tube never twists shut.
      if (a.lengthSq() < 0.5) a.crossVectors(d, Math.abs(d.y) > 0.9 ? X : Y)
      a.addScaledVector(d, -a.dot(d)).normalize()
      b.crossVectors(a, d).normalize()
      // Knuckles and thin stretches.
      const radius = o.radius(t) * (0.86 + 0.28 * hash01(Math.floor(r / 3), seed + 50))
      const when = o.when(t)
      for (let j = 0; j <= around; j++) {
        const q = (j / around) * Math.PI * 2
        n.copy(a).multiplyScalar(Math.cos(q)).addScaledVector(b, Math.sin(q))
        const rad = radius * (1 + 0.1 * Math.sin(q * 3 + t * 26 + seed))
        this.pos.push(c.x + n.x * rad, c.y + n.y * rad, c.z + n.z * rad)
        this.normal.push(n.x, n.y, n.z)
        this.map.push((j / around) * o.radius(0.4) * Math.PI * 2, t * o.length)
        this.root.push(c.x, c.y, c.z, when)
        this.kind.push(0)
      }
    }
    for (let r = 0; r < rings; r++)
      for (let j = 0; j < around; j++) {
        const k = first + r * (around + 1) + j
        this.index.push(k, k + around + 1, k + 1, k + 1, k + around + 1, k + around + 2)
      }
  }

  /** One small leaf standing on a root. `out` points away from the wood. */
  leaf(foot: Vector3, out: Vector3, size: number, when: number, shade: number) {
    const wide = a
      .crossVectors(out, Y)
      .normalize()
      .multiplyScalar(size * 0.55)
    const face = b.crossVectors(wide, out).normalize()
    if (face.y < 0) face.negate()
    const mid = c.copy(foot).addScaledVector(out, 0.45)
    mid.y += size * 0.16
    const kind = LEAF + shade * 0.9
    const k = this.pos.length / 3
    this.corner(foot, face, 0.5, 0, foot, when, kind)
    this.corner(n.copy(mid).add(wide), face, 1, 0.45, foot, when, kind)
    this.corner(
      n
        .copy(foot)
        .add(out)
        .setY(foot.y + out.y - size * 0.22),
      face,
      0.5,
      1,
      foot,
      when,
      kind,
    )
    this.corner(n.copy(mid).sub(wide), face, 0, 0.45, foot, when, kind)
    this.index.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }

  /**
   * A spray of a dozen leaves on one card. `out` is the way its stem points and
   * `light` the way it should be lit, which for a crown is away from its middle.
   */
  spray(foot: Vector3, out: Vector3, light: Vector3, size: number, when: number, shade: number, blossom = false) {
    d.copy(out).normalize()
    a.crossVectors(d, light)
    if (a.lengthSq() < 0.01) a.crossVectors(d, X)
    a.normalize().multiplyScalar(size * 0.5)
    const kind = (blossom ? BLOSSOM : SPRAY) + shade * 0.9
    const k = this.pos.length / 3
    for (const [u, w] of CARD) {
      // Bent like a hand held palm down, so it catches light from more than one side.
      n.copy(foot)
        .addScaledVector(a, u * 2 - 1)
        .addScaledVector(d, size * w)
      n.addScaledVector(light, size * (0.16 * Math.sin(w * Math.PI) - 0.14 * Math.abs(u * 2 - 1)))
      this.corner(n, light, u, w, foot, when, kind)
    }
    for (let i = 0; i < 2; i++) {
      const o = k + i * 2
      this.index.push(o, o + 1, o + 2, o + 2, o + 1, o + 3)
    }
  }

  /**
   * A flower full of light, hanging from a stalk as tall as `height`. `foot` is
   * where the stalk leaves the wood, and `lean` the level way it bows.
   */
  lantern(foot: Vector3, lean: Vector3, height: number, when: number, seed: number) {
    // Up, over, and a little down again.
    const bow = (t: number, out: Vector3) => {
      out.copy(foot).addScaledVector(lean, height * 0.6 * t * t)
      out.y += height * Math.sin(t * 2.1)
      return out
    }
    this.strand({
      at: bow,
      radius: (t) => 0.034 * (1 - 0.6 * t),
      when: (t) => when + t * 0.03,
      length: height * 1.4,
      rings: 9,
      around: 5,
      seed,
    })
    const hang = bow(1, new Vector3())
    const sides = 7
    const first = this.pos.length / 3
    const kind = LANTERN + hash01(seed, 9) * 0.9
    BELL.forEach(([r, down], i) => {
      for (let j = 0; j <= sides; j++) {
        const q = (j / sides) * Math.PI * 2
        n.set(Math.cos(q), 0, Math.sin(q))
        this.corner(
          c
            .copy(hang)
            .addScaledVector(n, r)
            .setY(hang.y - down),
          n,
          j / sides,
          i / (BELL.length - 1),
          hang,
          when + 0.04,
          kind,
        )
      }
    })
    for (let i = 0; i < BELL.length - 1; i++)
      for (let j = 0; j < sides; j++) {
        const k = first + i * (sides + 1) + j
        this.index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1)
      }
  }

  private corner(p: Vector3, normal: Vector3, u: number, w: number, from: Vector3, when: number, kind: number) {
    this.pos.push(p.x, p.y, p.z)
    this.normal.push(normal.x, normal.y, normal.z)
    this.map.push(u, w)
    this.root.push(from.x, from.y, from.z, when)
    this.kind.push(kind)
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.map, 2))
    g.setAttribute('root', new THREE.Float32BufferAttribute(this.root, 4))
    g.setAttribute('kind', new THREE.Float32BufferAttribute(this.kind, 1))
    g.setIndex(this.index)
    g.computeTangents()
    // Everything starts folded into its own middle, so the finished shape bounds all of it.
    g.computeBoundingSphere()
    return g
  }
}

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
/** Corners of a card, two by three. */
const CARD = [
  [0, 0],
  [1, 0],
  [0, 0.5],
  [1, 0.5],
  [0, 1],
  [1, 1],
] as const

const materials = new WeakMap<object, SurfaceMaterial>()

/** One material for everything grown. Each mesh carries its own `Growth`. */
export function rootMaterial(magic: Magic): SurfaceMaterial {
  const { game } = magic
  const made = materials.get(game)
  if (made) return made
  const kind = varying(attribute('kind', 'float'))
  const isLeaf = kind.greaterThan(0.5)
  const isLantern = kind.greaterThan(3.95)
  const isSpray = kind.greaterThan(1.95).and(isLantern.not())
  const isBlossom = kind.greaterThan(2.95).and(isLantern.not())
  const st = uv()
  const m = new SurfaceMaterial({
    roughness: 0.9,
    side: THREE.DoubleSide,
    traits: {
      rim: 0.3,
      translucency: isLeaf.select(isBlossom.or(isLantern).select(vec3(0.5, 0.42, 0.3), vec3(0.2, 0.34, 0.05)), vec3(0)),
    },
  })
  m.name = 'magic:roots'
  const surfaces = game.maybe('surfaces')
  if (surfaces) applyMaps(m, surfaces.get('bark-oak'), { mapping: 'uv', scale: 0.8 })
  const own = (key: keyof Growth) =>
    (uniform(0) as any).onObjectUpdate(({ object }: { object: THREE.Object3D }) => (object.userData.growth as Growth)?.[key] ?? 1)
  const front = own('front')
  const char = own('char')
  const gone = own('gone')

  // --- growing ---
  const root = attribute('root', 'vec4')
  const past = front.sub(root.w)
  // Each stretch swells a little beyond its size as it arrives, then settles.
  const grown = smoothstep(0, 0.07, past).mul(past.mul(38).clamp(0, Math.PI).sin().mul(0.3).add(1))
  const env = game.maybe('render')?.environment
  const beat = (env?.u.time ?? float(0)).mul(1.3)
  const loose = attribute('kind', 'float').greaterThan(1.95).select(positionGeometry.sub(root.xyz).length(), 0)
  const sway = vec3(
    sin(beat.add(root.x.mul(0.4)).add(root.y.mul(0.2))),
    sin(beat.mul(1.3).add(root.z.mul(0.5))).mul(0.6),
    sin(beat.mul(0.8).add(root.z.mul(0.35))),
  ).mul(loose.mul(0.07))
  m.positionNode = mix(root.xyz, positionGeometry, grown).add(sway)

  // --- leaves drawn by hand ---
  // A stem with pairs of leaves leaning toward its tip. `along` runs out each leaf, `across` over its width.
  const side = st.x.sub(0.5).abs().mul(2)
  const spread = st.y.mul(0.84).add(0.12).mul(Math.PI).sin().mul(0.96)
  const along = side.div(spread.max(0.02))
  const across = st.y
    .mul(isBlossom.select(4, 6.2))
    .sub(side.mul(isBlossom.select(0.7, 1.9)))
    .add(kind.fract().mul(3))
    .fract()
    .sub(0.5)
    .abs()
  const width = along.max(0.001).pow(isBlossom.select(1.5, 0.75)).mul(Math.PI).sin().mul(0.46)
  const inLeaf = along.lessThan(1).and(across.lessThan(width)).or(side.lessThan(0.018))

  // --- color ---
  const base = m.colorNode ?? mix(vec3(0.085, 0.052, 0.03), vec3(0.2, 0.135, 0.085), noiseAt(vec2(st.x.mul(2.2), st.y.mul(0.16))).x)
  const top = varying(normalGeometry.y)
  const patch = noiseAt(vec2(st.x.mul(0.5), st.y.mul(0.13))).y
  const moss = smoothstep(0.42, 0.6, patch.add(top.mul(0.12))).mul(smoothstep(-0.1, 0.6, top))
  const green = mix(vec3(0.05, 0.085, 0.018), vec3(0.11, 0.16, 0.03), noiseAt(st.mul(1.7)).x)
  const vein = smoothstep(0.06, 0, isSpray.select(across, st.x.sub(0.5).abs())).mul(0.35)
  const shade = kind.fract().div(0.9)
  const blade = mix(vec3(0.03, 0.085, 0.018), vec3(0.17, 0.27, 0.045), shade.mul(isSpray.select(along.mul(0.35).add(0.75), 1)).add(vein))
  const petal = mix(vec3(0.62, 0.5, 0.3), vec3(0.95, 0.88, 0.72), along)
  const paper = mix(vec3(0.12, 0.2, 0.04), vec3(0.85, 0.6, 0.28), smoothstep(0.05, 0.4, st.y))
  const alive = isLeaf.select(isLantern.select(paper, isBlossom.select(petal, blade)), mix(base, green, moss.mul(0.85)))
  m.colorNode = mix(alive, vec3(0.012, 0.01, 0.009), char.mul(0.94))
  m.roughnessNode = isLeaf.select(float(0.55), float(0.92))
  const lit = transformNormalToView(normalGeometry)
  // Leaves are lit the way the whole crown is, whichever side is seen.
  m.normalNode = isLeaf.select(lit, m.normalNode ?? lit)
  if (surfaces) m.aoNode = null

  // New wood glows with the force that raised it. Burning wood glows from its cracks.
  // A lantern lights up once it has opened, and breathes.
  const breath = sin(beat.mul(0.9).add(root.x.add(root.z).mul(1.7)))
    .mul(0.16)
    .add(1)
  const glowing = varying(vec2(smoothstep(0.16, 0.0, past).mul(smoothstep(0, 0.02, past)), smoothstep(0.02, 0.07, past).mul(breath)))
  const fresh = glowing.x
  const ribs = st.x.mul(7).fract().sub(0.5).abs().mul(2)
  const lamp = vec3(1, 0.66, 0.22).mul(smoothstep(0.08, 0.75, st.y).mul(mix(2.1, 3.1, ribs)))
  const cracks = smoothstep(0.58, 0.72, noiseAt(vec2(st.x.mul(2), st.y.mul(0.6))).z)
    .mul(char)
    .mul(gone.oneMinus())
  const { display } = magic.vfx.gpu?.shade ?? { display: float(1) }
  m.emissiveNode = vec3(0.35, 1, 0.22)
    .mul(fresh)
    .mul(0.8)
    .add(isLantern.select(lamp.mul(glowing.y), isBlossom.select(vec3(1, 0.82, 0.45).mul(0.22), vec3(0))).mul(char.oneMinus()))
    .add(vec3(1, 0.26, 0.04).mul(cracks).mul(1.4))
    .mul(display)
  const eaten = noiseAt(vec2(st.x.mul(0.7), st.y.mul(0.4))).x.greaterThan(gone.mul(isLeaf.select(1.7, 1.1)).sub(0.05))
  m.maskNode = eaten.and(isSpray.not().or(inLeaf))
  materials.set(game, m)
  return m
}

/** Put a mesh in the scene for its first moments, so its shader compiles while the game loads. */
export function warmRoots(magic: Magic) {
  const { game } = magic
  const render = game.maybe('render')
  if (!render || materials.has(game)) return
  const r = new RootBuilder()
  r.strand({ at: (t, out) => out.set(0, t * 0.01, 0), radius: () => 0.001, when: () => 0, length: 0.01, rings: 1, around: 3, seed: 1 })
  const mesh = new THREE.Mesh(r.build(), rootMaterial(magic))
  mesh.userData.growth = { front: 1, char: 0, gone: 0 } satisfies Growth
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.name = 'magic:warm-roots'
  render.add(mesh)
  game.timeline.after(1.5, () => {
    mesh.removeFromParent()
    mesh.geometry.dispose()
  })
}
