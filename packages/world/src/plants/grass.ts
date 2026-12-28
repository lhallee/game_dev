import { Order } from '@gf/core'
import { worldRepeat } from '@gf/procgen/surfaces/mapping'
import { DETAIL_LAYER, lightThroughLeaves, noiseAt, pastWind, type RenderService, SurfaceMaterial, trackWind, windAt } from '@gf/render'
import {
  atomicAdd,
  atomicLoad,
  atomicStore,
  cameraPosition,
  cos,
  cross,
  Fn,
  float,
  floor,
  If,
  instanceIndex,
  int,
  ivec2,
  max,
  mix,
  type N,
  normalLocal,
  packUnorm4x8,
  positionGeometry,
  positionPrevious,
  positionWorld,
  sin,
  smoothstep,
  storage,
  uint,
  uniform,
  uniformArray,
  unpackUnorm4x8,
  uvec3,
  uvec4,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { riseAgain } from './rise.ts'

/** What grass needs to know about one spot. All values are shader nodes. */
export interface GrassSpot {
  /** Ground height in shader world space. */
  height: N
  normal: N
  /** Average color of the grass. Give the ground beneath the same color, so the two merge in the distance. */
  color: N
  /** Share of the ground covered, 0..1. */
  amount: N
  /** Blade height, as a multiple of the default. */
  tall: N
  /** 0 is lush, 1 is straw. */
  dry: N
  /** How flowery it is, 0..1. */
  flowers: N
}

/** Where grass grows. `GrassMap` makes one from ordinary functions, `flatGrass` from noise. */
export interface GrassGround {
  /** Describe the spot at `xz`, in shader world space. Runs in a compute or vertex shader, so read textures with an explicit level. */
  sample(xz: N): GrassSpot
  /** Called before grass is planted each frame, with the camera's world position. */
  update?(x: number, z: number): void
}

export interface GrassFlower {
  petal: THREE.ColorRepresentation
  center: THREE.ColorRepresentation
  /** Number of petals. */
  petals: number
  /** Radius in meters. */
  size: number
}

export interface GrassOptions {
  /** Meters at which grass has fully merged into the ground. */
  reach?: number
  /** Multiplies the quality setting. */
  density?: number
  /** Usual blade height in meters. */
  height?: number
  /** Half the width of a blade up close, in meters. */
  width?: number
  /** Up to eight kinds. Each patch of flowers favors one. */
  flowers?: GrassFlower[]
  /**
   * How much richer blades are up close than the ground's own color, 0..1.
   * Ground colors describe a field seen from afar, shadows and all, so blades
   * in exactly that color look dull underfoot.
   */
  vivid?: number
}

export const meadowFlowers: GrassFlower[] = [
  { petal: '#fdf8ea', center: '#f3bd2e', petals: 11, size: 0.026 },
  { petal: '#f7d046', center: '#c98a1b', petals: 5, size: 0.02 },
  { petal: '#9a8be8', center: '#f4e6a0', petals: 5, size: 0.022 },
  { petal: '#e8574a', center: '#2a1a24', petals: 4, size: 0.032 },
  { petal: '#f3a6c8', center: '#fbe08a', petals: 6, size: 0.024 },
]

interface RingShape {
  /** Meters between tufts, at density 1. */
  cell: number
  from: number
  to: number
  /** Blades per tuft, and segments per blade. */
  blades: number
  segments: number
  /** How quickly tufts thin out with distance inside the ring. */
  thin: number
  /** Meters across a clump. Must divide 4096. */
  clump: number
  /** Share of flowers kept. */
  flowers: number
}
const RINGS: RingShape[] = [
  { cell: 0.1, from: 0, to: 11, blades: 4, segments: 4, thin: 1.05, clump: 0.8, flowers: 0.42 },
  { cell: 0.23, from: 11, to: 36, blades: 4, segments: 2, thin: 1.45, clump: 0.8, flowers: 1 },
  { cell: 0.7, from: 36, to: 120, blades: 5, segments: 1, thin: 1.3, clump: 3.2, flowers: 0.8 },
]
/** Bound for float hashes of clump ids: the smallest clump covers the origin tile this many times. */
const TILE = 4096
const MAX_HEADS = 24576

interface Ring {
  shape: RingShape
  side: number
  cell: number
  /** Index of its first record. */
  start: number
}

/** Everything known about one tuft. */
interface Tuft {
  root: N
  height: N
  /** How far the tip leans per meter of height, now and last frame. */
  lean: N
  before: N
  low: N
  high: N
  /** seed, shine, ground slope x and z, all 0..1 */
  info: N
}

const STRAW_LOW = vec3(0.2, 0.135, 0.05)
const STRAW_HIGH = vec3(0.68, 0.5, 0.2)

/** Integer hash to three numbers in 0..1. */
const random3 = (v: N): N => {
  const q = v.mul(uint(1664525)).add(uint(1013904223)).toVar()
  q.x.addAssign(q.y.mul(q.z))
  q.y.addAssign(q.z.mul(q.x))
  q.z.addAssign(q.x.mul(q.y))
  q.bitXorAssign(q.shiftRight(uvec3(16)))
  q.x.addAssign(q.y.mul(q.z))
  q.y.addAssign(q.z.mul(q.x))
  q.z.addAssign(q.x.mul(q.y))
  return vec3(q.shiftRight(uvec3(8))).div(16777216)
}

const vLow: N = varyingProperty('vec4', 'gfGrassLow')
const vHigh: N = varyingProperty('vec4', 'gfGrassHigh')
const vInfo: N = varyingProperty('vec4', 'gfGrassInfo')

/**
 * Grass around the camera, blade by blade. Three rings of a world-fixed grid
 * follow the player: fine tufts underfoot, broader ones further out, each
 * thinning with distance as its blades widen, until grass becomes the color of
 * the ground. A compute shader decides every frame what grows in each cell and
 * is in view; the CPU does nothing per blade.
 *
 * Blades bend in the shared wind, lie down where something pressed or blasted
 * the ground, and burn, frost, or sprout as `render.ground` says.
 *
 *   const grass = new Grass(render, new GrassMap(render, { height, look }))
 */
export class Grass {
  readonly ground: GrassGround
  readonly options: Required<GrassOptions>
  private readonly render: RenderService
  private readonly group = new THREE.Group()
  private readonly offs: (() => void)[] = []
  private blades!: THREE.Material
  private heads!: THREE.Material
  private readonly uEye: N = uniform(new THREE.Vector4())
  private readonly planes = Array.from({ length: 5 }, () => new THREE.Vector4())
  private readonly uPlanes: N = uniformArray(this.planes)
  private readonly uWide: N = uniform(1)
  /** Four rows for each ring, so one shader plants them all: size, shape, where it stands, and that again relative to the origin. */
  private readonly rows = RINGS.flatMap(() => [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()])
  private readonly uRows: N = uniformArray(this.rows)
  private readonly frustum = new THREE.Frustum()
  private readonly matrix = new THREE.Matrix4()
  private rings: Ring[] = []
  private passes: any[] = []
  private pose!: THREE.StorageBufferAttribute
  private paint!: THREE.StorageBufferAttribute
  private headList!: THREE.StorageBufferAttribute
  private counters!: THREE.StorageBufferAttribute
  private args!: THREE.IndirectStorageBufferAttribute
  private built = ''

  constructor(render: RenderService, ground: GrassGround, options: GrassOptions = {}) {
    this.render = render
    this.ground = ground
    this.options = { reach: 120, density: 1, height: 0.4, width: 0.0068, flowers: meadowFlowers, vivid: 0, ...options }
    this.group.name = 'grass'
    this.group.userData.census = () => this.census()
    this.group.matrixAutoUpdate = false
    riseAgain(render)
    // Planting needs compute shaders. Without them, the ground's own color has to do.
    if (!render.isWebGPU) return
    render.scene.add(this.group)
    trackWind(render)
    this.offs.push(render.game.system('render', Order.render.prepare + 20, 'grass', () => this.update()))
  }

  get visible() {
    return this.group.visible
  }
  set visible(v: boolean) {
    this.group.visible = v
  }

  dispose() {
    for (const off of this.offs) off()
    this.clear()
    this.group.removeFromParent()
  }

  private clear() {
    for (const p of this.passes) p.dispose()
    for (const m of [...this.group.children] as THREE.Mesh[]) {
      m.geometry.dispose()
      m.removeFromParent()
    }
    this.passes = []
    this.rings = []
    this.blades?.dispose()
    this.heads?.dispose()
  }

  private update() {
    const { render } = this
    const q = render.quality
    const key = `${q.density}:${q.viewDistance}`
    if (key !== this.built) {
      this.built = key
      this.build(q.density * this.options.density, q.viewDistance)
    }
    if (!this.group.visible) return
    const cam = render.camera
    const o = render.game.origin
    const x = cam.position.x + o.x
    const z = cam.position.z + o.z
    this.ground.update?.(x, z)
    const lens = Math.tan((cam.fov * Math.PI) / 360) / Math.tan(Math.PI / 6)
    this.uEye.value.set(cam.position.x, cam.position.y, cam.position.z, lens)
    this.frustum.setFromProjectionMatrix(
      this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
      cam.reversedDepth,
    )
    ;[0, 1, 2, 3, 5].forEach((k, i) => {
      const p = this.frustum.planes[k]
      this.planes[i].set(p.normal.x, p.normal.y, p.normal.z, p.constant)
    })
    this.rings.forEach((r, k) => {
      const bx = Math.floor(x / r.cell) - r.side / 2
      const bz = Math.floor(z / r.cell) - r.side / 2
      // Cell numbers outgrow a float far from the world's middle, so they travel in two halves.
      const hx = Math.floor(bx / 4096)
      const hz = Math.floor(bz / 4096)
      this.rows[k * 4 + 2].set(bx - hx * 4096, bz - hz * 4096, hx, hz)
      this.rows[k * 4 + 3].set(bx * r.cell - o.x, bz * r.cell - o.z, r.shape.flowers, 0)
    })
    render.renderer.compute(this.passes)
  }

  private build(density: number, view: number) {
    this.clear()
    const sparse = 1 / Math.sqrt(Math.max(0.05, density))
    this.uWide.value = sparse
    let total = 0
    this.rings = RINGS.map((s, i) => {
      const last = i === RINGS.length - 1
      const to = last ? this.options.reach * view : s.to
      const cell = s.cell * sparse
      const side = 2 * Math.ceil(to / cell) + 2
      const start = total
      total += side * side
      return { shape: { ...s, to }, cell, side, start }
    })
    this.pose = new THREE.StorageBufferAttribute(new Float32Array(total * 8), 4)
    this.paint = new THREE.StorageBufferAttribute(new Uint32Array(total * 4), 4)
    this.headList = new THREE.StorageBufferAttribute(new Uint32Array(MAX_HEADS), 1)
    this.counters = new THREE.StorageBufferAttribute(new Uint32Array(4), 1)
    this.args = new THREE.IndirectStorageBufferAttribute(new Uint32Array(20), 1)
    const args = this.args.array as Uint32Array
    this.blades = this.bladeMaterial()
    this.heads = this.headMaterial()

    const reset = Fn(() => {
      atomicStore(storage(this.counters, 'uint').toAtomic().element(instanceIndex), 0)
    })().compute(4)
    this.passes.push(reset)
    this.rings.forEach((s, k) => {
      const { from, to, thin, clump, blades, segments } = s.shape
      this.rows[k * 4].set(s.side, s.start, s.cell, clump)
      this.rows[k * 4 + 1].set(from, to, thin, 0)
      const geometry = tuftGeometry(blades, segments)
      geometry.setIndirect(this.args, k * 20)
      args.set([geometry.index?.count ?? 0, 0, 0, 0, 0], k * 5)
      const mesh = new THREE.Mesh(geometry, this.blades)
      mesh.userData.ring = new THREE.Vector2(s.start, s.cell)
      this.place(mesh, `grass ring ${k}`, k)
    })
    this.passes.push(this.plant(total))
    const flat = new THREE.PlaneGeometry(2, 2)
    flat.setIndirect(this.args, 60)
    args.set([6, 0, 0, 0, 0], 15)
    this.place(new THREE.Mesh(flat, this.heads), 'grass flowers', 0)
    const finish = Fn(() => {
      const n = atomicLoad(storage(this.counters, 'uint').toAtomic().element(instanceIndex))
      storage(this.args, 'uint')
        .element(instanceIndex.mul(5).add(1))
        .assign(n.min(instanceIndex.equal(uint(3)).select(uint(MAX_HEADS), uint(0xffffffff))))
    })().compute(4)
    this.passes.push(finish)
  }

  /** What was drawn a moment ago. Only the GPU knows how much grass there is. For tools. */
  private async census(): Promise<{ what: string; pass: string; draws: number; triangles: number }[]> {
    const args = new Uint32Array(await this.render.renderer.getArrayBufferAsync(this.args as any))
    return ['grass nearby', 'grass', 'grass far away', 'grass flowers'].map((what, k) => ({
      what,
      pass: 'main',
      draws: 1,
      triangles: (args[k * 5] / 3) * args[k * 5 + 1],
    }))
  }

  private place(mesh: THREE.Mesh, name: string, ring: number): THREE.Mesh {
    mesh.name = name
    // Near before far and all before the ground, so the soil under the blades is never shaded.
    mesh.renderOrder = -2.5 + ring * 0.1
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.receiveShadow = true
    // Water doesn't mirror single blades. Nobody would notice, and they cost as much as in the main view.
    mesh.layers.set(DETAIL_LAYER)
    this.group.add(mesh)
    return mesh
  }

  /** Decide what grows in every cell of every ring. */
  private plant(cells: number) {
    const env = this.render.environment
    const o = this.options
    const past = pastWind(env)

    return Fn(() => {
      // Which ring this cell belongs to, and what it's like there.
      const ring = uint(0).toVar()
      for (let k = 1; k < RINGS.length; k++)
        ring.addAssign(instanceIndex.greaterThanEqual(this.uRows.element(k * 4).y.toUint()).select(uint(1), uint(0)))
      const row = (k: number) => this.uRows.element(ring.mul(4).add(k)).toVar()
      const size = row(0)
      const form = row(1)
      const place = row(2)
      const local = row(3)
      const side = size.x.toUint().toVar()
      const start = size.y.toUint().toVar()
      const cell = size.z
      const clumped = size.w
      const from = form.x
      const to = form.y
      const own = instanceIndex.sub(start).toVar()
      const pose = storage(this.pose, 'vec4')
      const paint = storage(this.paint, 'uvec4')
      const counters = storage(this.counters, 'uint').toAtomic()
      const g = ivec2(int(own.mod(side)), int(own.div(side))).toVar()
      const id = g
        .add(ivec2(int(place.x), int(place.y)))
        .add(ivec2(int(place.z), int(place.w)).mul(4096))
        .toVar()
      const h = random3(uvec3(id.x.toUint(), id.y.toUint(), ring.add(11))).toVar()
      const at = vec2(g).add(h.xy).mul(cell).add(local.xy).toVar()
      const away = at.sub(this.uEye.xz)
      If(away.dot(away).lessThan(to.mul(to).mul(1.05)), () => {
        const spot = this.ground.sample(at)
        const root = vec3(at.x, spot.height, at.y).toVar()
        const d = root.distance(this.uEye.xyz).mul(this.uEye.w).toVar()
        // Each ring hands over to the next across a band, tuft by tuft.
        const share = smoothstep(to.mul(0.8), to, d)
          .oneMinus()
          .mul(from.greaterThan(0).select(smoothstep(from.mul(0.8), from.max(1e-3), d), 1))
          .mul(max(d.div(from.max(3.5)), 1).pow(form.z.negate()))
          .toVar()
        const snow = env.u.snow
        const state = this.render.ground.sample(root)
        const cover = spot.amount.mul(snow.mul(0.7).oneMinus()).mul(state.char.mul(0.55).oneMinus()).add(state.growth.mul(0.4)).clamp(0, 1)
        const room = share.mul(cover).sub(h.z).toVar()
        const middle = root.add(vec3(0, 0.25, 0))
        let seen: N = room.greaterThan(0)
        for (let i = 0; i < 5; i++) {
          const p = this.uPlanes.element(i)
          seen = seen.and(p.xyz.dot(middle).add(p.w).greaterThan(-0.9))
        }
        If(seen, () => {
          // Tufts near the edge of being thinned out are short, so none pop.
          const grow = room.div(share.mul(0.2).max(1e-4)).clamp(0, 1)
          const k = random3(uvec3(id.y.toUint(), id.x.toUint(), ring.add(57))).toVar()

          // Clumps: neighbors share a height, a color, and a lean away from the middle.
          const tiles = float(TILE).div(clumped)
          const cp = at.add(env.u.originTile.xz).div(clumped).toVar()
          const ci = floor(cp).toVar()
          const best = vec3(9, 0, 0).toVar()
          const clump = vec3(0).toVar()
          for (let j = -1; j <= 1; j++)
            for (let i = -1; i <= 1; i++) {
              const c = ci.add(vec2(i, j)).toVar()
              const w = c.sub(floor(c.div(tiles)).mul(tiles))
              const r3 = random3(uvec3(w.x.toUint(), w.y.toUint(), uint(91))).toVar()
              const to2 = cp.sub(c.add(r3.xy.mul(0.9).add(0.05))).toVar()
              const dd = to2.dot(to2)
              If(dd.lessThan(best.x), () => {
                best.assign(vec3(dd, to2))
                clump.assign(r3)
              })
            }

          const big = at.add(env.u.originNoise.xz)
          const drift = noiseAt(big.div(worldRepeat(23)), 0).toVar()
          const patches = noiseAt(big.div(worldRepeat(61)), 0).toVar()
          const dry = spot.dry
            .add(patches.x.sub(0.5).mul(0.5))
            .add(clump.z.sub(0.5).mul(0.24))
            .add(snow.mul(0.5))
            .sub(state.growth)
            .clamp(0, 1)
            .toVar()
          // A few stalks have gone to seed and stand above the rest.
          const stalk = k.x.lessThan(dry.mul(0.09).add(0.015)).select(1, 0).toVar()
          const height = float(o.height)
            .mul(spot.tall)
            .mul(clump.z.mul(0.62).add(0.66))
            .mul(drift.x.mul(0.7).add(0.62))
            .mul(k.y.mul(0.5).add(0.72))
            .mul(stalk.mul(0.5).add(1))
            .mul(grow.mul(0.75).add(0.25))
            .mul(state.char.mul(0.72).oneMinus())
            .mul(state.press.mul(0.25).oneMinus())
            .mul(state.growth.mul(1.5).add(1))
            .toVar()

          // Lean: from the clump, from chance, from the wind, and from whatever flattened it.
          const resting = best.yz.mul(0.34).add(k.xz.sub(0.5).mul(0.42)).add(spot.normal.xz.mul(0.25))
          const stiff = state.frost.mul(0.85).oneMinus().mul(state.press.mul(0.6).oneMinus())
          const blown = (before: boolean) => {
            const w = windAt(env, root, before).toVar()
            const t = before ? past.time : env.u.time
            const speed = w.xy.length()
            const shiver = t.mul(k.z.mul(2.5).add(4.2)).add(k.x.mul(40)).add(at.x.mul(0.8)).sin()
            const side = vec2(w.y.negate(), w.x)
            return { lean: w.xy.mul(0.062).add(side.mul(shiver).mul(0.014)).mul(shiver.mul(0.12).add(1)), gust: w.z, speed }
          }
          const now = blown(false)
          const was = blown(true)
          // Trodden blades lie the way they were pushed, and every which way if they were only stood on.
          const splay = k.xz.sub(0.5).mul(state.push.length().oneMinus().max(0)).mul(1.4)
          const laid = state.push.add(splay).mul(state.press.mul(2.6))
          const lean = resting.add(now.lean.mul(stiff)).add(laid)
          const before = resting.add(was.lean.mul(stiff)).add(laid)

          // Colors at the root and tip: cool and deep below, warm and bright above, varied by clump and by field.
          const vary = clump.y.sub(0.5).mul(0.36).add(drift.y.sub(0.5).mul(0.8)).add(k.z.sub(0.5).mul(0.2)).toVar()
          const hue = vec3(vary.mul(0.95).add(1), vary.mul(0.3).add(1), vary.mul(-0.85).add(1))
          const mass = clump.z.mul(0.3).add(patches.y.mul(0.5)).add(0.58)
          const gray = spot.color.dot(vec3(0.3, 0.6, 0.1))
          // Richer also means greener. Most ground is olive, and stretching that alone turns blades yellow.
          const rich = max(mix(vec3(gray), spot.color, 1 + 0.6 * o.vivid), spot.color.mul(0.6))
            .mul(vec3(1 - 0.22 * o.vivid, 1, 1))
            .mul(1 + 0.5 * o.vivid)
          // Magic growth is the green of the first warm week of spring.
          const c = mix(rich.mul(hue), vec3(0.1, 0.24, 0.035), state.growth.mul(0.6))
          const low = mix(c.mul(vec3(0.2, 0.34, 0.38)), STRAW_LOW, dry.mul(0.65)).toVar()
          const high = mix(c.mul(vec3(1.7, 1.46, 0.95)).mul(mass), STRAW_HIGH, dry.mul(0.8).add(stalk.mul(0.35)).clamp(0, 0.9)).toVar()
          // Far off, both ends settle on the color of the ground.
          const merge = smoothstep(18, o.reach * 0.75, d)
          low.assign(mix(low, spot.color.mul(0.72), merge.mul(0.85)))
          high.assign(mix(high, spot.color.mul(1.22), merge.mul(0.75)))
          // Laid grass is pale where it leans away from the eye and dark where it leans toward it, like the stripes of a mown lawn.
          const stripe = laid
            .dot(away.div(away.length().max(1e-3)))
            .clamp(-1, 1)
            .toVar()
          high.mulAssign(stripe.mul(0.75).add(1))
          low.mulAssign(stripe.mul(0.75).add(state.press.mul(0.8)).add(1))
          const soot = vec3(0.012, 0.011, 0.012)
          const burnt = state.char.mul(k.y.mul(0.35).add(0.75)).clamp(0, 1)
          low.assign(mix(low, soot, burnt))
          high.assign(mix(high, soot.mul(2), burnt))
          high.assign(mix(high, vec3(0.62, 0.76, 0.88), state.frost.mul(0.8).add(snow.mul(0.35)).clamp(0, 1)))
          low.assign(mix(low, vec3(0.5, 0.6, 0.72), state.frost.mul(0.35).add(snow.mul(0.55)).clamp(0, 1)))
          const wet = max(env.u.wetness, state.wet)
          low.mulAssign(wet.mul(0.35).oneMinus())
          high.mulAssign(wet.mul(0.22).oneMinus())
          // Bent grass shows its pale side, so a gust is a band of light crossing the field.
          const shine = now.gust.sub(0.3).mul(now.speed.mul(0.11).clamp(0, 1)).mul(1.1).clamp(0, 1)

          const slot = atomicAdd(counters.element(ring), 1).add(start).toVar()
          pose.element(slot.mul(2)).assign(vec4(root, height))
          pose.element(slot.mul(2).add(1)).assign(vec4(lean, before))
          paint
            .element(slot)
            .assign(
              uvec4(
                packUnorm4x8(vec4(low.sqrt(), state.heat)),
                packUnorm4x8(vec4(high.sqrt(), wet)),
                packUnorm4x8(vec4(k.x, shine, spot.normal.x.mul(0.5).add(0.5), spot.normal.z.mul(0.5).add(0.5))),
                uint(0),
              ),
            )

          if (o.flowers.length > 0) {
            // Flowers come in drifts of one kind, with a few strays.
            const beds = noiseAt(big.div(worldRepeat(17)), 0).toVar()
            const chance = spot.flowers
              .mul(smoothstep(0.46, 0.7, beds.x).pow(1.5).mul(0.62).add(0.01))
              .mul(burnt.oneMinus())
              .mul(snow.oneMinus())
              .mul(state.press.mul(0.7).oneMinus())
              .add(state.growth.mul(0.3))
              .mul(local.z)
            If(k.z.lessThan(chance), () => {
              const region = beds.y
                .mul(3.1)
                .add(patches.y.mul(2.3))
                .add(h.x.lessThan(0.16).select(h.y.mul(7), 0))
                .fract()
              const kind = region
                .mul(o.flowers.length)
                .toUint()
                .min(uint(o.flowers.length - 1))
              const n = atomicAdd(counters.element(uint(3)), 1).toVar()
              If(n.lessThan(uint(MAX_HEADS)), () => {
                storage(this.headList, 'uint')
                  .element(n)
                  .assign(slot.bitOr(kind.shiftLeft(uint(28))))
              })
            })
          }
        })
      })
    })().compute(cells)
  }

  /** Read a tuft back in a vertex shader. */
  private tuft(slot: N): Tuft {
    const pose = storage(this.pose, 'vec4').toReadOnly()
    const a = pose.element(slot.mul(2)).toVar()
    const b = pose.element(slot.mul(2).add(1)).toVar()
    const c = storage(this.paint, 'uvec4').toReadOnly().element(slot).toVar()
    const low = unpackUnorm4x8(c.x)
    const high = unpackUnorm4x8(c.y)
    return {
      root: a.xyz,
      height: a.w,
      lean: b.xy,
      before: b.zw,
      low: vec4(low.xyz.mul(low.xyz), low.w),
      high: vec4(high.xyz.mul(high.xyz), high.w),
      info: unpackUnorm4x8(c.z).toVar(),
    }
  }

  /** A blade as a curve from its root. Returns the point and direction at `t`. */
  private curve(lean: N, height: N, t: N): { at: N; along: N } {
    const up = lean.dot(lean).add(1).inverseSqrt().toVar()
    const tip = vec3(lean.x.mul(up), up.mul(0.94).add(0.03), lean.y.mul(up)).mul(height).toVar()
    const mid = vec3(lean.x.mul(up).mul(0.2), up.mul(0.42).add(0.2), lean.y.mul(up).mul(0.2)).mul(height).toVar()
    const s = t.oneMinus()
    return { at: mid.mul(s.mul(t).mul(2)).add(tip.mul(t.mul(t))), along: mid.mul(s.sub(t).mul(2)).add(tip.mul(t.mul(2))) }
  }

  private bladeMaterial(): THREE.Material {
    const env = this.render.environment
    const t = vInfo.x
    const far = smoothstep(10, 60, vInfo.w)
    // Deep between the blades it's dark; that fades out where blades merge into a surface.
    const deep = mix(smoothstep(-0.12, 0.62, t).mul(0.72).add(0.28), 1, far.mul(0.7))
    const grade = mix(vLow.rgb, vHigh.rgb, smoothstep(0.02, 0.95, t.add(vInfo.z.sub(0.5).mul(0.18))))
    const color = grade.mul(deep).mul(vInfo.y.mul(t).mul(0.55).add(1)).toVar()
    const wrap = 0.5
    // Blades stand in each other's light, so only their tips glow.
    const glow = lightThroughLeaves(color, float(-1), t.mul(t).mul(0.52), wrap)
    const m = new SurfaceMaterial({
      roughness: 0.62,
      side: THREE.DoubleSide,
      traits: { rim: 0, wrap, translucency: glow, ink: false },
    }) as any
    m.name = 'grass'
    const ring = uniform(new THREE.Vector2()).onObjectUpdate(({ object }: any) => object.userData.ring)
    const o = this.options
    m.positionNode = Fn((builder: any) => {
      const p = positionGeometry
      const slot = uint(ring.x).add(instanceIndex)
      const tuft = this.tuft(slot)
      const seed = tuft.info.x
      const n = vec3(tuft.info.z.mul(2).sub(1), 0, tuft.info.w.mul(2).sub(1)).toVar()
      n.y.assign(n.x.mul(n.x).add(n.z.mul(n.z)).oneMinus().max(0.04).sqrt())
      // Each blade of the tuft stands a little apart, at its own angle and height.
      const own = seed.mul(97.3).add(p.z.mul(0.618)).fract().toVar()
      const turn = p.z.mul(2.3).add(seed.mul(40)).toVar()
      const out = vec2(cos(turn), sin(turn)).toVar()
      const spread = out.mul(ring.y).mul(own.mul(0.3).add(0.32)).toVar()
      const height = tuft.height.mul(own.mul(0.42).add(0.7)).toVar()
      const foot = tuft.root.add(vec3(spread.x, n.xz.dot(spread).negate().div(n.y).sub(0.015), spread.y)).toVar()
      const fan = out.mul(0.2)
      const c = this.curve(tuft.lean.add(fan), height, p.y)
      const at = foot.add(c.at).toVar()

      const toEye = cameraPosition.sub(at).toVar()
      const d = toEye.length().toVar()
      const across = vec3(toEye.z, 0, toEye.x.negate()).normalize().toVar()
      const face = vec3(out.y.negate(), 0, out.x)
      const flip = face.dot(across).greaterThanEqual(0).select(1, -1)
      // Turn blades partly toward the viewer and never let one get thinner than a brush stroke.
      const side = mix(face.mul(flip), across, 0.62).normalize().toVar()
      const thick = max(float(o.width).mul(own.mul(0.5).add(0.75)), d.mul(this.uEye.w).mul(0.00098)).mul(this.uWide.mul(0.7).add(0.3))
      const shape = p.y
        .mul(p.y)
        .mul(0.72)
        .oneMinus()
        .mul(smoothstep(-0.35, 0.3, p.y))
      const wide = side.mul(p.x.mul(thick).mul(shape))

      if (builder.needsPreviousData())
        positionPrevious.assign(
          foot
            .add(this.curve(tuft.before.add(fan), height, p.y).at)
            .add(wide)
            .add(pastWind(env).shift),
        )
      const front = cross(side, c.along).normalize()
      const facing = front.mul(front.dot(toEye).greaterThanEqual(0).select(1, -1))
      // Seen against a low sun, blades turn us the side it doesn't reach. Far off they are one surface with the ground again.
      const sun = env.u.keyDir
      const against = smoothstep(0.35, 1, toEye.div(d).dot(sun).negate())
        .mul(sun.y.oneMinus())
        .mul(smoothstep(25, 80, d).oneMinus())
      normalLocal.assign(
        n
          .mul(against.mul(-0.17).add(0.95))
          .add(facing.mul(against.mul(0.24).add(0.34)))
          .add(side.mul(p.x).mul(0.22))
          .normalize(),
      )
      vLow.assign(tuft.low)
      vHigh.assign(tuft.high)
      vInfo.assign(vec4(p.y, tuft.info.y, own, d))
      return at.add(wide)
    })()

    m.colorNode = color
    m.roughnessNode = mix(0.66, 0.34, vHigh.w)
    m.specularIntensityNode = mix(0.32, 0.8, vHigh.w).mul(t)
    m.emissiveNode = vec3(1.0, 0.25, 0.035).mul(vLow.w.mul(vLow.w)).mul(t.mul(5)).mul(env.u.display)
    m.receivedShadowPositionNode = positionWorld.add(env.u.keyDir.mul(0.12))
    return m
  }

  private headMaterial(): THREE.Material {
    const env = this.render.environment
    const kinds = this.options.flowers.length > 0 ? this.options.flowers : meadowFlowers
    const petals = uniformArray(
      kinds.map((f) => new THREE.Vector4(...new THREE.Color(f.petal).toArray(), f.petals)) as THREE.Vector4[],
    ) as N
    const centers = uniformArray(
      kinds.map((f) => new THREE.Vector4(...new THREE.Color(f.center).toArray(), f.size)) as THREE.Vector4[],
    ) as N
    const spotted: N = varyingProperty('vec4', 'gfFlowerAt')
    const petal: N = varyingProperty('vec4', 'gfFlowerPetal')
    const center: N = varyingProperty('vec3', 'gfFlowerCenter')
    const m = new SurfaceMaterial({
      roughness: 0.7,
      side: THREE.DoubleSide,
      alphaTest: 0.5,
      traits: { rim: 0, wrap: 0.5, translucency: petal.rgb.mul(0.45), ink: false },
    }) as any
    m.name = 'grass flowers'
    m.positionNode = Fn((builder: any) => {
      const p = positionGeometry
      const entry = storage(this.headList, 'uint').toReadOnly().element(instanceIndex).toVar()
      const tuft = this.tuft(entry.bitAnd(uint(0x0fffffff)))
      const kind = int(entry.shiftRight(uint(28))).toVar()
      const look = petals.element(kind).toVar()
      const mid = centers.element(kind).toVar()
      const seed = tuft.info.x
      const height = tuft.height.mul(seed.mul(0.25).add(0.95)).toVar()
      const c = this.curve(tuft.lean, height, float(1))
      const at = tuft.root.add(c.at).toVar()
      const toEye = cameraPosition.sub(at).toVar()
      const d = toEye.length().toVar()
      const face = vec3(0, 1, 0)
        .add(toEye.div(d).mul(0.75))
        .add(vec3(sin(seed.mul(40)), 0, cos(seed.mul(40))).mul(0.35))
        .add(vec3(tuft.lean.x, 0, tuft.lean.y).mul(0.4))
        .normalize()
        .toVar()
      const right = cross(vec3(0.02, 0, 1), face)
        .normalize()
        .toVar()
      const up = cross(face, right)
      const size = max(mid.w.mul(seed.mul(0.6).add(0.75)), d.mul(this.uEye.w).mul(0.0016))
      const flat = right.mul(p.x).add(up.mul(p.y)).mul(size)
      if (builder.needsPreviousData())
        positionPrevious.assign(
          tuft.root
            .add(this.curve(tuft.before, height, float(1)).at)
            .add(flat)
            .add(pastWind(env).shift),
        )
      normalLocal.assign(face.add(vec3(0, 0.6, 0)).normalize())
      spotted.assign(vec4(p.xy, seed, d))
      petal.assign(look)
      center.assign(mid.xyz)
      return at.add(flat)
    })()
    const r = spotted.xy.length()
    const angle = spotted.y.atan(spotted.x).add(spotted.z.mul(9))
    const lobes = cos(angle.mul(petal.w)).mul(0.5).add(0.5)
    const edge = lobes.pow(0.6).mul(0.42).add(0.56)
    const far = smoothstep(9, 24, spotted.w)
    const inside = smoothstep(edge.sub(0.05), edge.add(0.05), r).oneMinus()
    const shade = r.mul(0.35).add(0.72).mul(lobes.mul(0.18).add(0.86))
    const eye = smoothstep(0.24, 0.32, r)
    const tone = mix(center, petal.rgb.mul(shade), mix(eye, 1, far.mul(0.8)))
    m.colorNode = vec4(tone, mix(inside, smoothstep(0.7, 0.8, r).oneMinus(), far))
    m.specularIntensityNode = float(0.2)
    m.receivedShadowPositionNode = positionWorld.add(env.u.keyDir.mul(0.12))
    return m
  }
}

/**
 * Color for the ground under grass: shaded soil up close, where blades hide it,
 * and the grass's own color far off, where they've merged into it. Far away,
 * tussocks mottle it and gusts cross it as bands of light. Burnt, frosted, wet,
 * and snowy ground show too. The land's own material does this by itself; this
 * is for scenes without it. A node.
 */
export function grassFloor(render: RenderService, spot: Pick<GrassSpot, 'color' | 'amount'>, reach = 120): N {
  const env = render.environment
  const d = positionWorld.distance(cameraPosition)
  const near = mix(spot.color, spot.color.mul(vec3(0.42, 0.5, 0.5)), spot.amount)
  const at = positionWorld.xz.add(env.u.originNoise.xz)
  const tufts = noiseAt(at.div(worldRepeat(3.7)))
    .x.mul(0.55)
    .add(noiseAt(at.div(worldRepeat(1.3))).y.mul(0.45))
  const wind = windAt(env, positionWorld)
  const band = wind.z.sub(0.3).mul(wind.xy.length().mul(0.11).clamp(0, 1)).clamp(0, 1).mul(spot.amount)
  const far = spot.color.mul(tufts.sub(0.5).mul(spot.amount.mul(0.7)).add(0.95)).mul(band.mul(0.55).add(1))
  let c: N = mix(near, far, smoothstep(reach * 0.12, reach * 0.55, d))
  const state = render.ground.sample(positionWorld)
  const rough = tufts.sub(0.5)
  c = c.mul(max(env.u.wetness, state.wet).mul(0.4).oneMinus())
  const burnt = state.char.mul(1.25).add(rough.mul(state.char)).clamp(0, 1)
  c = mix(c, vec3(0.018, 0.016, 0.015), burnt)
  const fall = env.u.snow
  const lies = fall
    .mul(2.4)
    .sub(0.35)
    .add(rough.mul(fall.oneMinus().mul(1.6).add(0.25)))
    .mul(1.35)
    .clamp(0, 1)
  c = mix(c, vec3(0.78, 0.84, 0.93), lies.mul(state.press.mul(0.6).oneMinus()).mul(burnt.oneMinus()))
  return mix(c, vec3(0.62, 0.78, 0.92), state.frost.mul(1.3).add(rough.mul(0.5)).sub(0.1).clamp(0, 1).mul(0.72))
}

/** Blades as strips. x is the side, y how far up, z which blade. */
function tuftGeometry(blades: number, segments: number): THREE.BufferGeometry {
  const position: number[] = []
  const index: number[] = []
  for (let b = 0; b < blades; b++) {
    const first = position.length / 3
    for (let s = 0; s < segments; s++) {
      const t = s / segments
      position.push(-1, t, b, 1, t, b)
      if (s > 0) {
        const k = first + s * 2
        index.push(k - 2, k - 1, k, k, k - 1, k + 1)
      }
    }
    position.push(0, 1, b)
    const k = first + segments * 2
    index.push(k - 2, k - 1, k)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  // Unused, but lit materials expect one.
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(position.length), 3))
  g.setIndex(index)
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
  return g
}
