import { Order } from '@gf/core'
import * as THREE from 'three/webgpu'
import {
  apparentDistance,
  castsInto,
  chooseLods,
  DEAD,
  type InstanceData,
  type InstanceList,
  inFrustum,
  type LodRule,
  lodBlend,
  MAX_LODS,
  MAX_VIEWS,
  packTint,
  RangeAllocator,
  sliceSphere,
  survivors,
  unpack,
  WORDS,
} from './scatter-data.ts'
import { fadeMask, placeVertices } from './scatter-place.ts'
import type { RenderService } from './service.ts'
import {
  atomicAdd,
  atomicLoad,
  atomicStore,
  attribute,
  cross,
  dot,
  Fn,
  float,
  If,
  instanceIndex,
  max,
  mix,
  type N,
  Return,
  sqrt,
  storage,
  uint,
  uintBitsToFloat,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from './tsl.ts'
import { pastWind, trackWind } from './wind.ts'

export * from './scatter-data.ts'
export * from './scatter-impostor.ts'
export * from './scatter-place.ts'

/** One drawable piece of a model, such as a trunk or its leaves. */
export interface ScatterPart {
  geometry: THREE.BufferGeometry
  /**
   * May carry a `PlaceVertex` in `userData.place` to add wind or billboarding,
   * and for cutouts, a function in `userData.alpha` that returns just their
   * opacity as a node. Never put a node there directly: three copies
   * `userData` through JSON whenever it clones a material, textures and all.
   */
  material: THREE.Material
  /** Copied to each mesh's `userData`, for materials that read per-object values. */
  data?: Record<string, unknown>
}

export interface ScatterLod {
  parts: ScatterPart[]
  /** Draw this level out to this many meters, for scale 1 and a 60 degree lens. */
  until: number
}

export interface ScatterModel {
  name: string
  /** Nearest and most detailed first. Up to four. */
  lods: ScatterLod[]
  /** What casts shadows. Defaults to the second level, or the first if there is only one. Null casts none. */
  shadow?: ScatterPart[] | null
  /** Cheaper casters for every cascade but the nearest, whose texels are too coarse to show detail. Defaults to `shadow`. */
  shadowFar?: ScatterPart[]
  /** Meters from the camera at which its shadow stops. */
  shadowUntil?: number
  /** Sphere around the model at scale 1, with room for swaying. */
  center: [number, number, number]
  radius: number
  /** Share of each level's range spent dissolving into the next. */
  fade?: number
  /** Share of instances still drawn at the far end. 1 for trees. Below 1 marks things that only need to look plentiful, which the quality setting may thin out too. */
  keep?: number
  receiveShadow?: boolean
}

export interface ScatterOptions {
  /** Most instances loaded at once. Each takes 32 bytes, plus 4 per level and shadow cascade. */
  capacity?: number
  maxModels?: number
  maxChunks?: number
  /** Cull on the CPU. Chosen automatically when the device has no compute shaders. */
  cpu?: boolean
  /**
   * Draw the depth of nearby leaves first, so each pixel is lit once rather
   * than once per layer of leaves. On by default.
   */
  prepass?: boolean
}

/** How many of the nearest levels get their depth drawn first. */
const PREPASS_LEVELS = 2

/** A group of instances that load and unload together. */
export interface ScatterChunk {
  id: number
  /** Absolute world position its instances are measured from. */
  anchor: THREE.Vector3
  start: number
  count: number
  /** Instances per model. */
  models: Map<number, number>
  /** Sphere around every instance's root, relative to the anchor. */
  center: THREE.Vector3
  radius: number
  minScale: number
  maxScale: number
}

/** Points at one instance. Valid until its chunk is removed. */
export interface ScatterRef {
  chunk: ScatterChunk
  index: number
}

interface Draw {
  mesh: THREE.Mesh
  /** Draws only the depth of the same instances, ahead of everything else. */
  depth?: THREE.Mesh
  view: number
  model: number
  level: number
  /** CPU mode only. */
  cpu?: { a: THREE.InstancedBufferAttribute; b: THREE.InstancedBufferAttribute; geometry: THREE.InstancedBufferGeometry }
}

interface ModelEntry {
  def: ScatterModel
  rule: LodRule
  shadowUntil: number
  draws: Draw[]
  count: number
  /** Chunks that contain it. */
  chunks: Set<ScatterChunk>
}

const LIST = (view: number, model: number, level: number, models: number) => (view * models + model) * MAX_LODS + level
/** Layers 24 and up belong to shadow casters, one per cascade. The camera never shows them. */
const SHADOW_LAYER = 24

/**
 * Draws huge numbers of repeated models: forests, meadows, rubble, crowds of
 * props. All instances of all models share one buffer. Each frame one compute
 * pass drops what the camera and each shadow cascade can't see, picks a level
 * of detail for the rest, and writes the draw calls. The CPU never touches an
 * instance after loading it.
 *
 *   const scatter = new Scatter(render)
 *   const oak = scatter.model({ name: 'oak', lods: [...], center: [0, 5, 0], radius: 7 })
 *   const list = new InstanceList()
 *   list.push(oak, { x: 3, y: 0, z: 8, yaw: 1.2, scale: 0.9, seed: 0.4 })
 *   const chunk = scatter.addChunk({ x: 512, y: 0, z: -2048 }, list)
 */
export class Scatter {
  readonly render: RenderService
  readonly capacity: number
  readonly cpu: boolean
  private readonly prepass: boolean
  /** For profilers and the gallery. `draws` counts draw calls issued this frame. */
  readonly stats = { instances: 0, models: 0, chunks: 0, draws: 0 }
  readonly chunks = new Set<ScatterChunk>()
  /** Multiplies every level's distance, on top of the quality setting. */
  detail = 1

  private readonly maxModels: number
  private readonly maxChunks: number
  private readonly models: ModelEntry[] = []
  private readonly slots: RangeAllocator
  private readonly words: Uint32Array<ArrayBuffer>
  private readonly floats: Float32Array
  private readonly byId: ScatterChunk[] = []
  private readonly chunkIds: number[] = []
  private nextChunk = 0

  // Shared GPU buffers.
  private readonly bInstances: THREE.StorageBufferAttribute
  private readonly bChunks: THREE.StorageBufferAttribute
  private readonly bModels: THREE.StorageBufferAttribute
  private readonly bStarts: THREE.StorageBufferAttribute
  private readonly bVisible: THREE.StorageBufferAttribute
  private readonly bCounters: THREE.StorageBufferAttribute
  private readonly bArgs: THREE.IndirectStorageBufferAttribute
  private readonly bDrawLists: THREE.StorageBufferAttribute
  private drawCount = 0
  private layoutDirty = true

  // What the culling shader needs to know each frame.
  private readonly planes = Array.from({ length: 5 }, () => new THREE.Vector4())
  private readonly slices = Array.from({ length: MAX_VIEWS - 1 }, () => new THREE.Vector4())
  private readonly uPlanes: N = uniformArray(this.planes)
  private readonly uSlices: N = uniformArray(this.slices)
  /** xyz camera, w lens. */
  private readonly uEye: N = uniform(new THREE.Vector4())
  /** xyz direction to the light, w number of cascades. */
  private readonly uLight: N = uniform(new THREE.Vector4())

  private readonly uDensity: N = uniform(1)
  private readonly passes: any[] = []

  private readonly group = new THREE.Group()
  private readonly offs: (() => void)[] = []
  private readonly frustum = new THREE.Frustum()
  private readonly cpuEye = new THREE.Vector4(NaN)
  private cpuDirty = true

  constructor(render: RenderService, options: ScatterOptions = {}) {
    const { capacity = 131072, maxModels = 256, maxChunks = 2048, cpu = false, prepass = true } = options
    this.render = render
    this.prepass = prepass
    this.capacity = capacity
    this.maxModels = maxModels
    this.maxChunks = maxChunks
    this.cpu = cpu || !render.isWebGPU
    this.slots = new RangeAllocator(capacity)

    const u32 = (n: number, size: number) => new THREE.StorageBufferAttribute(new Uint32Array(n), size)
    const f32 = (n: number, size: number) => new THREE.StorageBufferAttribute(new Float32Array(n), size)
    const lists = MAX_VIEWS * maxModels * MAX_LODS
    this.bInstances = u32(capacity * WORDS, 4)
    this.words = this.bInstances.array as Uint32Array<ArrayBuffer>
    this.words.fill(DEAD)
    this.floats = new Float32Array(this.words.buffer)
    this.bChunks = f32(maxChunks * 4, 4)
    this.bModels = f32(maxModels * 12, 4)
    this.bStarts = u32(lists, 1)
    this.bVisible = u32(this.cpu ? 1 : capacity * (MAX_LODS + MAX_VIEWS - 1), 1)
    this.bCounters = u32(lists, 1)
    const maxDraws = Math.min(8192, maxModels * 16)
    this.bArgs = new THREE.IndirectStorageBufferAttribute(new Uint32Array(maxDraws * 5), 1)
    this.bDrawLists = u32(maxDraws, 1)
    if (!this.cpu) this.buildPasses(lists, maxDraws)

    this.group.name = 'scatter'
    // Vertices come out relative to the render origin already, so the group sits at zero rather than in the world root.
    this.group.matrixAutoUpdate = false
    render.scene.add(this.group)
    trackWind(render)
    const { game } = render
    this.offs.push(
      game.system('render', Order.render.prepare + 10, 'scatter:cull', () => this.update()),
      game.events.on('origin:shift', () => this.shift()),
    )
  }

  // --- content ---

  /** Register a model. Returns the number to give `InstanceList.push`. */
  model(def: ScatterModel): number {
    const id = this.models.length
    if (id >= this.maxModels) throw new Error(`Scatter is full: raise maxModels above ${this.maxModels}`)
    if (def.lods.length === 0 || def.lods.length > MAX_LODS) throw new Error(`"${def.name}" needs 1 to ${MAX_LODS} levels of detail`)
    // Temporal antialiasing turns a dissolve into a smooth blend. Without it the dots show, so be quick.
    const fade = (def.fade ?? 0.12) * (this.render.quality.aa === 'traa' ? 1 : 0.45)
    const rule: LodRule = { ends: def.lods.map((l) => l.until), fade, keep: def.keep ?? 1 }
    const casters = def.shadow === null ? null : (def.shadow ?? def.lods[Math.min(1, def.lods.length - 1)].parts)
    const entry: ModelEntry = {
      def,
      rule,
      shadowUntil: casters ? (def.shadowUntil ?? def.lods[def.lods.length - 1].until) : 0,
      draws: [],
      count: 0,
      chunks: new Set(),
    }
    this.models.push(entry)

    const m = this.bModels.array as Float32Array
    const ends = Array.from({ length: MAX_LODS }, (_, k) => rule.ends[Math.min(k, rule.ends.length - 1)])
    m.set([...def.center, def.radius, ...ends, rule.fade, rule.keep, entry.shadowUntil, rule.ends.length - 1], id * 12)
    this.bModels.needsUpdate = true

    def.lods.forEach((lod, level) => {
      for (const p of lod.parts) entry.draws.push(this.addDraw(id, 0, level, p, def))
    })
    if (casters)
      for (let v = 1; v < MAX_VIEWS; v++)
        for (const p of v > 1 ? (def.shadowFar ?? casters) : casters) entry.draws.push(this.addDraw(id, v, 0, p, def))
    this.stats.models = this.models.length
    return id
  }

  /** Load a group of instances. `anchor` is an absolute world position; instance positions are offsets from it. */
  addChunk(anchor: { x: number; y: number; z: number }, list: InstanceList): ScatterChunk | null {
    const count = list.count
    if (count === 0) return null
    const start = this.slots.take(count)
    const id = this.chunkIds.pop() ?? (this.nextChunk < this.maxChunks ? this.nextChunk++ : -1)
    if (start < 0 || id < 0) {
      if (start >= 0) this.slots.give(start, count)
      console.warn(`Scatter is full: ${this.stats.instances} instances loaded. Raise its capacity or load less.`)
      return null
    }
    const w = this.words
    w.set(list.data.subarray(0, count * WORDS), start * WORDS)
    const chunk: ScatterChunk = {
      id,
      anchor: new THREE.Vector3(anchor.x, anchor.y, anchor.z),
      start,
      count,
      models: new Map(),
      center: new THREE.Vector3(),
      radius: 0,
      minScale: Infinity,
      maxScale: 0,
    }
    const box = new THREE.Box3()
    const p = new THREE.Vector3()
    for (let i = start; i < start + count; i++) {
      const o = i * WORDS
      const model = w[o + 5] & 0xffff
      w[o + 5] = (model | (id << 16)) >>> 0
      chunk.models.set(model, (chunk.models.get(model) ?? 0) + 1)
      box.expandByPoint(p.set(this.floats[o], this.floats[o + 1], this.floats[o + 2]))
      chunk.minScale = Math.min(chunk.minScale, this.floats[o + 3])
      chunk.maxScale = Math.max(chunk.maxScale, this.floats[o + 3])
    }
    box.getCenter(chunk.center)
    chunk.radius = box.min.distanceTo(box.max) / 2
    for (const [model, n] of chunk.models) {
      const e = this.models[model]
      if (!e) throw new Error(`Instance list uses model ${model}, which isn't registered with this scatter`)
      e.count += n
      e.chunks.add(chunk)
    }
    this.upload(start, count)
    this.placeChunk(chunk)
    this.chunks.add(chunk)
    this.byId[id] = chunk
    this.stats.instances += count
    this.stats.chunks++
    this.layoutDirty = this.cpuDirty = true
    return chunk
  }

  removeChunk(chunk: ScatterChunk | null) {
    if (!chunk || !this.chunks.delete(chunk)) return
    this.words.fill(DEAD, chunk.start * WORDS, (chunk.start + chunk.count) * WORDS)
    this.upload(chunk.start, chunk.count)
    this.slots.give(chunk.start, chunk.count)
    this.chunkIds.push(chunk.id)
    ;(this.bChunks.array as Float32Array)[chunk.id * 4 + 3] = 0
    this.bChunks.needsUpdate = true
    for (const [model, n] of chunk.models) {
      this.models[model].count -= n
      this.models[model].chunks.delete(chunk)
    }
    this.stats.instances -= chunk.count
    this.stats.chunks--
    this.layoutDirty = this.cpuDirty = true
  }

  // --- picking and changing single instances ---

  /** Visit every instance whose root is within `radius` meters of a world position, ignoring height. */
  near(x: number, z: number, radius: number, visit: (ref: ScatterRef, i: InstanceData, position: THREE.Vector3) => void) {
    const at = new THREE.Vector3()
    for (const chunk of this.chunks) {
      const cx = chunk.anchor.x + chunk.center.x - x
      const cz = chunk.anchor.z + chunk.center.z - z
      if (Math.hypot(cx, cz) > chunk.radius + radius) continue
      for (let i = chunk.start; i < chunk.start + chunk.count; i++) {
        const o = i * WORDS
        if (this.words[o + 5] === DEAD) continue
        const dx = chunk.anchor.x + this.floats[o] - x
        const dz = chunk.anchor.z + this.floats[o + 2] - z
        if (dx * dx + dz * dz > radius * radius) continue
        at.set(x + dx, chunk.anchor.y + this.floats[o + 1], z + dz)
        visit({ chunk, index: i }, unpack(this.words, this.floats, i), at)
      }
    }
  }

  /** The registered model behind an instance. */
  modelOf(i: InstanceData): ScatterModel {
    return this.models[i.model].def
  }

  /**
   * How many instances the camera saw a moment ago. Asks the GPU, so the answer
   * takes a few frames: fine for a readout, not for game rules.
   */
  async inView(): Promise<number> {
    if (this.cpu) return this.cpuSeen
    const counts = new Uint32Array(await this.render.renderer.getArrayBufferAsync(this.bCounters))
    let n = 0
    for (let k = 0; k < this.models.length * MAX_LODS; k++) n += counts[k]
    return n
  }

  /** Take one instance away, for example to swap in a tree that falls. Returns a function that puts it back. */
  hide(ref: ScatterRef): () => void {
    const o = ref.index * WORDS + 5
    const was = this.words[o]
    this.words[o] = DEAD
    this.upload(ref.index, 1)
    this.cpuDirty = true
    return () => {
      if (!this.chunks.has(ref.chunk)) return
      this.words[o] = was
      this.upload(ref.index, 1)
      this.cpuDirty = true
    }
  }

  /** Recolor one instance or change its state: scorch it, dry it out, freeze it. */
  paint(ref: ScatterRef, tint: [number, number, number], state: number) {
    this.words[ref.index * WORDS + 6] = packTint(tint, state)
    this.upload(ref.index, 1)
    this.cpuDirty = true
  }

  dispose() {
    for (const off of this.offs) off()
    this.group.removeFromParent()
    for (const m of this.prepared.values()) m.dispose()
    for (const p of this.passes) p.dispose()
  }

  // --- each frame ---

  private update() {
    const { render } = this
    const cam = render.camera
    const eye = cam.position
    const lens = Math.tan((cam.fov * Math.PI) / 360) / Math.tan(Math.PI / 6) / (render.quality.viewDistance * this.detail)
    this.frustum.setFromProjectionMatrix(
      tmpMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
      cam.reversedDepth,
    )
    // Four sides and the near plane. Distance takes care of the far one.
    ;[0, 1, 2, 3, 5].forEach((k, i) => {
      const p = this.frustum.planes[k]
      this.planes[i].set(p.normal.x, p.normal.y, p.normal.z, p.constant)
    })
    this.uEye.value.set(eye.x, eye.y, eye.z, lens)
    if (this.uDensity.value !== render.quality.density) this.cpuDirty = true
    this.uDensity.value = render.quality.density
    const cascades = this.updateCascades(cam)
    if (this.layoutDirty) this.layout()
    this.markDraws(eye, lens, cascades)
    if (this.cpu) this.cullOnCpu(lens, cascades)
    else if (this.stats.instances > 0) {
      this.passes[1].count = this.slots.end
      render.renderer.compute(this.passes)
    }
  }

  /** Follow the shadow cascades: which slice of the view each covers, and the layer its camera draws. */
  private updateCascades(cam: THREE.PerspectiveCamera): number {
    const sun = this.render.sun
    const csm = (sun.shadow as any).shadowNode
    const lights: any[] = csm?.lights ?? []
    const breaks: number[] = csm?.breaks ?? []
    const n = sun.castShadow ? Math.min(lights.length, breaks.length, MAX_VIEWS - 1) : 0
    const forward = tmpVector.set(0, 0, -1).applyQuaternion(cam.quaternion)
    const tanY = Math.tan((cam.fov * Math.PI) / 360)
    const reach = Math.min(cam.far, csm?.maxFar ?? 0)
    for (let i = 0; i < n; i++) {
      lights[i].shadow.camera.layers.set(0)
      lights[i].shadow.camera.layers.enable(SHADOW_LAYER + i)
      const from = i === 0 ? cam.near : breaks[i - 1] * reach
      const to = breaks[i] * reach
      const s = sliceSphere(from, to, tanY * cam.aspect, tanY)
      // Cascades overlap where they blend, and this reads the view a moment before shadows do.
      this.slices[i].set(
        cam.position.x + forward.x * s.at,
        cam.position.y + forward.y * s.at,
        cam.position.z + forward.z * s.at,
        s.radius * 1.12 + 1,
      )
    }
    const l = this.render.environment.keyDirection
    this.uLight.value.set(l.x, l.y, l.z, n)
    return n
  }

  /** Show only the draws that could have something in them, judging whole chunks. Empty draws still cost CPU time. */
  private markDraws(eye: THREE.Vector3, lens: number, cascades: number) {
    let draws = 0
    const o = this.render.game.origin
    const planes = this.flatPlanes
    for (let i = 0; i < 5; i++) this.planes[i].toArray(planes, i * 4)
    const light = this.uLight.value
    for (const m of this.models) {
      const { ends, fade } = m.rule
      const last = ends.length - 1
      let used = 0
      for (const c of m.chunks) {
        const x = c.anchor.x - o.x + c.center.x
        const y = c.anchor.y - o.y + c.center.y
        const z = c.anchor.z - o.z + c.center.z
        const r = c.radius + (m.def.radius + Math.hypot(...m.def.center)) * c.maxScale
        const d = Math.hypot(x - eye.x, y - eye.y, z - eye.z)
        const lo = apparentDistance(Math.max(0, d - r), c.maxScale, lens)
        const hi = apparentDistance(d + r, c.minScale, lens)
        if (lo < ends[last] && inFrustum(planes, 5, x, y, z, r)) {
          for (let k = 0; k <= last; k++) {
            const from = k === 0 ? 0 : ends[k - 1] * (1 - fade)
            if (lo < ends[k] && hi >= from) used |= 1 << k
          }
        }
        if (d - r < m.shadowUntil) {
          for (let v = 0; v < cascades; v++) {
            const s = this.slices[v]
            if (castsInto({ x: s.x, y: s.y, z: s.z, radius: s.w }, light, x, y, z, r)) used |= 1 << (MAX_LODS + v)
          }
        }
      }
      for (const dr of m.draws) {
        dr.mesh.visible = (used & (1 << (dr.view === 0 ? dr.level : MAX_LODS + dr.view - 1))) !== 0
        if (dr.mesh.visible) draws++
        if (dr.depth) {
          dr.depth.visible = dr.mesh.visible
          if (dr.mesh.visible) draws++
        }
      }
    }
    this.stats.draws = draws
  }
  private readonly flatPlanes = new Float32Array(20)

  /** Give every list its own stretch of the visible buffer, sized for the worst case. */
  private layout() {
    this.layoutDirty = false
    const starts = this.bStarts.array as Uint32Array
    let at = 0
    this.models.forEach((m, id) => {
      for (let k = 0; k < m.rule.ends.length; k++) {
        starts[LIST(0, id, k, this.maxModels)] = at
        at += m.count
      }
      if (m.shadowUntil > 0)
        for (let v = 1; v < MAX_VIEWS; v++) {
          starts[LIST(v, id, 0, this.maxModels)] = at
          at += m.count
        }
      for (const d of m.draws) (d.mesh.userData.list as THREE.Vector4).x = starts[LIST(d.view, id, d.level, this.maxModels)]
    })
    this.bStarts.needsUpdate = true
  }

  private shift() {
    this.cpuDirty = true
    for (const c of this.chunks) this.placeChunk(c)
  }

  private placeChunk(c: ScatterChunk) {
    const o = this.render.game.origin
    ;(this.bChunks.array as Float32Array).set([c.anchor.x - o.x, c.anchor.y - o.y, c.anchor.z - o.z, 1], c.id * 4)
    this.bChunks.needsUpdate = true
  }

  private upload(start: number, count: number) {
    this.bInstances.addUpdateRange(start * WORDS, count * WORDS)
    this.bInstances.needsUpdate = true
  }

  // --- GPU ---

  private addDraw(model: number, view: number, level: number, part: ScatterPart, def: ScatterModel): Draw {
    const src = part.geometry
    const geometry = this.cpu ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry()
    geometry.index = src.index
    for (const [name, a] of Object.entries(src.attributes)) geometry.setAttribute(name, a as THREE.BufferAttribute)
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity)
    const layered = this.prepass && view === 0 && level < PREPASS_LEVELS && part.material.alphaTest > 0
    const mesh = new THREE.Mesh(geometry, this.materialFor(part.material, view > 0 ? 'shadow' : layered ? 'over depth' : 'plain'))
    mesh.name = `${def.name}:${view > 0 ? `shadow${view}` : `lod${level}`}`
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    mesh.castShadow = view > 0
    // Near before far, and all of it before the ground, so what's hidden is rejected instead of shaded.
    if (view === 0) mesh.renderOrder = level - MAX_LODS
    mesh.receiveShadow = def.receiveShadow ?? true
    if (view > 0) mesh.layers.set(SHADOW_LAYER + view - 1)
    const lod = def.lods
    // Where its visible list starts, then the distances between which this level shows, and the fade share.
    Object.assign(mesh.userData, part.data)
    mesh.userData.list = new THREE.Vector4(0, level === 0 ? 0 : lod[level - 1].until, lod[level].until, def.fade ?? 0.12)
    mesh.userData.keep = new THREE.Vector2(def.keep ?? 1, lod[lod.length - 1].until)
    this.group.add(mesh)

    const draw: Draw = { mesh, view, model, level }
    if (layered) {
      const depth = new THREE.Mesh(geometry, this.materialFor(part.material, 'depth'))
      depth.name = `${mesh.name} depth`
      depth.userData = mesh.userData
      depth.frustumCulled = depth.matrixAutoUpdate = false
      depth.renderOrder = level - MAX_LODS * 2
      this.group.add(depth)
      draw.depth = depth
    }
    if (this.cpu) {
      const g = geometry as THREE.InstancedBufferGeometry
      const make = () => {
        const a = new THREE.InstancedBufferAttribute(new Uint32Array(64 * 4), 4)
        a.setUsage(THREE.DynamicDrawUsage)
        return a
      }
      draw.cpu = { a: make(), b: make(), geometry: g }
      g.setAttribute('gfA', draw.cpu.a)
      g.setAttribute('gfB', draw.cpu.b)
      g.instanceCount = 0
      return draw
    }
    const n = this.drawCount++
    const args = this.bArgs.array as Uint32Array
    if ((n + 1) * 5 > args.length) throw new Error('Scatter ran out of draw calls. Raise maxModels.')
    if (!src.index) throw new Error(`"${def.name}" needs indexed geometry`)
    args.set([src.index.count, 0, 0, 0, 0], n * 5)
    this.bArgs.addUpdateRange(n * 5, 5)
    this.bArgs.needsUpdate = true
    ;(this.bDrawLists.array as Uint32Array)[n] = LIST(view, model, level, this.maxModels)
    this.bDrawLists.needsUpdate = true
    geometry.setIndirect(this.bArgs, n * 20)
    this.passes[2].count = this.drawCount
    return draw
  }

  /** Materials are cloned once per use, then shared by every model that uses the same source. */
  private readonly prepared = new Map<string, THREE.Material>()
  private materialFor(source: THREE.Material, use: 'plain' | 'shadow' | 'depth' | 'over depth'): THREE.Material {
    const key = `${source.uuid}:${use}`
    const ready = this.prepared.get(key)
    if (ready) return ready
    const shadow = use === 'shadow'
    let material: any
    if (use === 'depth') {
      material = new THREE.MeshBasicNodeMaterial({ side: source.side, alphaTest: source.alphaTest, colorWrite: false, fog: false })
      material.name = `${source.name} depth`
      material.colorNode = vec4(0, 0, 0, source.userData.alpha?.() ?? (source as any).colorNode.a)
    } else material = source.clone()
    if (use === 'over depth') {
      // Its depth is already there. A hair nearer, so rounding can't hide a leaf behind itself.
      material.depthWrite = false
      material.polygonOffset = true
      material.polygonOffsetUnits = -4
    }
    material.userData = { ...source.userData }
    const list = uniform(new THREE.Vector4()).onObjectUpdate(({ object }: any) => object.userData.list)
    const keep = uniform(new THREE.Vector2()).onObjectUpdate(({ object }: any) => object.userData.keep)
    placeVertices(material, () => this.fetch(list, keep, shadow), {
      position: (p) => p,
      normal: (n) => n,
      // Last frame's view was measured from last frame's origin.
      previous: (p) => p.add(pastWind(this.render.environment).shift),
    })
    if (!shadow) material.maskNode = material.maskNode ? material.maskNode.and(fadeMask()) : fadeMask()
    this.prepared.set(key, material)
    return material
  }

  /** Vertex shader: look up the instance being drawn. */
  private fetch(list: N, keep: N, shadow: boolean) {
    let a: N
    let b: N
    let offset: N
    if (this.cpu) {
      a = attribute('gfA', 'uvec4')
      b = attribute('gfB', 'uvec4')
      offset = vec3(0)
    } else {
      const slot = storage(this.bVisible, 'uint').toReadOnly().element(uint(list.x).add(instanceIndex)).toVar()
      const inst = storage(this.bInstances, 'uvec4').toReadOnly()
      a = inst.element(slot.mul(2)).toVar()
      b = inst.element(slot.mul(2).add(1)).toVar()
      offset = storage(this.bChunks, 'vec4').toReadOnly().element(b.y.shiftRight(16)).xyz
    }
    const f = uintBitsToFloat(a).toVar()
    const root = f.xyz.add(offset).toVar('scatterRoot')
    const size = f.w
    const seed = float(b.x.shiftRight(16)).div(65536).toVar()
    const yaw = float(b.x.bitAnd(0xffff)).mul((Math.PI * 2) / 65536)
    const s = yaw.sin().toVar()
    const c = yaw.cos().toVar()
    const byte = (shift: number) => float(b.z.shiftRight(shift).bitAnd(255)).div(255)
    const tint = vec3(byte(0), byte(8), byte(16)).mul(2)
    const lean = (shift: number) => {
      const v = b.w.shiftRight(shift).bitAnd(0xffff).toInt()
      return float(v.greaterThan(32767).select(v.sub(65536), v)).div(32767)
    }
    const lx = lean(0).toVar()
    const lz = lean(16).toVar()
    const ly = sqrt(max(0.0001, lx.mul(lx).add(lz.mul(lz)).oneMinus())).toVar()
    const axis = vec3(lz, 0, lx.negate()).toVar()

    let fade: N = vec2(1, 0)
    let scale = size
    if (!shadow) {
      const d = root.distance(this.uEye.xyz).mul(this.uEye.w).div(max(size, 0.05)).toVar()
      const blend = (end: N) =>
        d
          .sub(end.mul(list.w.oneMinus()))
          .div(max(end.mul(list.w), 1e-4))
          .clamp(0, 1)
      fade = vec2(list.y.greaterThan(0).select(blend(list.y), 1), blend(list.z))
      // Shrink an instance away just before thinning drops it, so nothing pops.
      const share = mix(1, keep.x, d.div(keep.y).sub(0.3).div(0.7).clamp(0, 1)).mul(this.uDensity)
      scale = size.mul(share.sub(seed).div(0.08).clamp(0, 1).max(keep.x.greaterThanEqual(1).select(1, 0)))
    }
    return {
      context: {
        root,
        scale: scale.toVar(),
        seed,
        tint,
        state: byte(24),
        turn: (v: N): N => {
          const p = v.toVar()
          // Yaw first, then tip the up axis onto the ground normal.
          const q = vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))).toVar()
          const w = cross(axis, q)
          return q.add(w).add(cross(axis, w).div(ly.add(1)))
        },
      },
      fade,
    }
  }

  private buildPasses(lists: number, maxDraws: number) {
    const instances = storage(this.bInstances, 'uvec4').toReadOnly()
    const chunks = storage(this.bChunks, 'vec4').toReadOnly()
    const models = storage(this.bModels, 'vec4').toReadOnly()
    const starts = storage(this.bStarts, 'uint').toReadOnly()
    const visible = storage(this.bVisible, 'uint')
    const counters = storage(this.bCounters, 'uint').toAtomic()
    const args = storage(this.bArgs, 'uint')
    const drawLists = storage(this.bDrawLists, 'uint').toReadOnly()
    const M = this.maxModels

    const reset = Fn(() => {
      atomicStore(counters.element(instanceIndex), 0)
    })().compute(lists)

    const cull = Fn(() => {
      const b = instances.element(instanceIndex.mul(2).add(1)).toVar()
      If(b.y.equal(uint(DEAD)), () => {
        Return()
      })
      const a = uintBitsToFloat(instances.element(instanceIndex.mul(2))).toVar()
      const chunk = chunks.element(b.y.shiftRight(16)).toVar()
      const model = b.y.bitAnd(0xffff).toVar()
      const ball = models.element(model.mul(3)).toVar()
      const ends = models.element(model.mul(3).add(1)).toVar()
      const rule = models.element(model.mul(3).add(2)).toVar()
      const root = a.xyz.add(chunk.xyz).toVar()
      const scale = a.w
      const seed = float(b.x.shiftRight(16)).div(65536)
      // Yaw swings an off-center sphere around, so widen it instead of rotating it.
      const c = root.add(vec3(0, ball.y.mul(scale), 0)).toVar()
      const r = ball.w.add(ball.xz.length()).mul(scale).toVar()
      const distance = root.distance(this.uEye.xyz).toVar()
      const d = distance.mul(this.uEye.w).div(max(scale, 0.05)).toVar()

      const append = (list: N) => {
        const n = atomicAdd(counters.element(list), 1)
        visible.element(starts.element(list).add(n)).assign(instanceIndex)
      }

      const share = mix(1, rule.y, d.div(ends.w).sub(0.3).div(0.7).clamp(0, 1)).mul(rule.y.lessThan(1).select(this.uDensity, 1))
      let inside: N = d.lessThan(ends.w).and(seed.lessThan(share))
      for (let i = 0; i < 5; i++) {
        const p = this.uPlanes.element(i)
        inside = inside.and(dot(p.xyz, c).add(p.w).greaterThanEqual(r.negate()))
      }
      If(inside, () => {
        const past = (e: N) => d.greaterThanEqual(e).select(uint(1), uint(0))
        const level = past(ends.x).add(past(ends.y)).add(past(ends.z)).toVar()
        const list = model.mul(MAX_LODS).add(level).toVar()
        append(list)
        const end = ends.element(level)
        If(level.lessThan(uint(rule.w)).and(d.greaterThan(end.mul(rule.x.oneMinus()))), () => {
          append(list.add(1))
        })
      })

      If(distance.lessThan(rule.z), () => {
        for (let v = 0; v < MAX_VIEWS - 1; v++) {
          If(this.uLight.w.greaterThan(v), () => {
            const slice = this.uSlices.element(v)
            const away = c.sub(slice.xyz).toVar()
            const along = dot(away, this.uLight.xyz).toVar()
            const reach = slice.w.add(r).toVar()
            If(along.greaterThan(reach.negate()).and(dot(away, away).sub(along.mul(along)).lessThan(reach.mul(reach))), () => {
              append(model.add((v + 1) * M).mul(MAX_LODS))
            })
          })
        }
      })
    })().compute(1)

    const finish = Fn(() => {
      const n = atomicLoad(counters.element(drawLists.element(instanceIndex)))
      args.element(instanceIndex.mul(5).add(1)).assign(n)
    })().compute(maxDraws)

    reset.setName('scatter reset')
    cull.setName('scatter cull')
    finish.setName('scatter draws')
    this.passes.push(reset, cull, finish)
  }

  // --- CPU fallback ---

  /** The same rules as the compute shader, for devices without one. Runs again only once the view has moved noticeably. */
  private cullOnCpu(lens: number, cascades: number) {
    const e = this.uEye.value
    const forward = tmpVector.set(0, 0, -1).applyQuaternion(this.render.camera.quaternion)
    const light = this.uLight.value
    const still = Math.hypot(e.x - this.cpuEye.x, e.y - this.cpuEye.y, e.z - this.cpuEye.z) < 0.5 && forward.dot(this.cpuForward) > 0.9995
    if (still && !this.cpuDirty && lens === this.cpuEye.w && tmpLight.subVectors(light, this.cpuLight).length() < 0.01) return
    this.cpuDirty = false
    this.cpuEye.copy(e)
    this.cpuForward.copy(forward)
    this.cpuLight.copy(light)
    const lists = new Map<number, number[]>()
    this.cpuSeen = 0
    const add = (view: number, model: number, level: number, i: number) => {
      if (view === 0) this.cpuSeen++
      const k = LIST(view, model, level, this.maxModels)
      const l = lists.get(k)
      if (l) l.push(i)
      else lists.set(k, [i])
    }
    const o = this.render.game.origin
    const planes = this.flatPlanes
    for (const c of this.chunks) {
      const ox = c.anchor.x - o.x
      const oy = c.anchor.y - o.y
      const oz = c.anchor.z - o.z
      for (let i = c.start; i < c.start + c.count; i++) {
        const w = i * WORDS
        if (this.words[w + 5] === DEAD) continue
        const model = this.words[w + 5] & 0xffff
        const m = this.models[model]
        const scale = this.floats[w + 3]
        const x = this.floats[w] + ox
        const y = this.floats[w + 1] + oy
        const z = this.floats[w + 2] + oz
        const [bx, by, bz] = m.def.center
        // Slightly generous, because the result is reused for a few frames.
        const r = (m.def.radius + Math.hypot(bx, bz)) * scale + 1
        const distance = Math.hypot(x - e.x, y - e.y, z - e.z)
        const d = apparentDistance(distance, scale, lens)
        const seed = (this.words[w + 4] >>> 16) / 65536
        const share = survivors(m.rule, d) * (m.rule.keep < 1 ? this.uDensity.value : 1)
        if (seed < share && inFrustum(planes, 5, x, y + by * scale, z, r)) {
          for (const k of chooseLods(m.rule, d)) add(0, model, k, i)
        }
        if (distance >= m.shadowUntil) continue
        for (let v = 0; v < cascades; v++) {
          const s = this.slices[v]
          if (castsInto({ x: s.x, y: s.y, z: s.z, radius: s.w }, light, x, y + by * scale, z, r)) add(v + 1, model, 0, i)
        }
      }
    }
    for (const m of this.models)
      for (const d of m.draws) this.fillCpuDraw(d, lists.get(LIST(d.view, d.model, d.level, this.maxModels)) ?? [], o)
  }
  private cpuSeen = 0
  private readonly cpuForward = new THREE.Vector3()
  private readonly cpuLight = new THREE.Vector4()

  private fillCpuDraw(d: Draw, list: number[], o: THREE.Vector3) {
    const c = d.cpu
    if (!c) return
    c.geometry.instanceCount = list.length
    if (list.length === 0) return
    if (list.length > c.a.count) {
      const size = Math.ceil(list.length * 1.5)
      for (const name of ['a', 'b'] as const) {
        c[name] = new THREE.InstancedBufferAttribute(new Uint32Array(size * 4), 4)
        c[name].setUsage(THREE.DynamicDrawUsage)
        c.geometry.setAttribute(name === 'a' ? 'gfA' : 'gfB', c[name])
      }
    }
    const a = c.a.array as Uint32Array
    const f = new Float32Array(a.buffer)
    const b = c.b.array as Uint32Array
    for (let n = 0; n < list.length; n++) {
      const w = list[n] * WORDS
      const at = this.byId[this.words[w + 5] >>> 16].anchor
      f[n * 4] = this.floats[w] + at.x - o.x
      f[n * 4 + 1] = this.floats[w + 1] + at.y - o.y
      f[n * 4 + 2] = this.floats[w + 2] + at.z - o.z
      f[n * 4 + 3] = this.floats[w + 3]
      for (let k = 0; k < 4; k++) b[n * 4 + k] = this.words[w + 4 + k]
    }
    c.a.needsUpdate = c.b.needsUpdate = true
  }
  /** Cross-fade amounts used at a distance, for tests and debugging. */
  blendAt(model: number, level: number, distance: number, scale = 1): number {
    return lodBlend(this.models[model].rule, level, apparentDistance(distance, scale, this.uEye.value.w))
  }
}

const tmpMatrix = new THREE.Matrix4()
const tmpVector = new THREE.Vector3()
const tmpLight = new THREE.Vector4()
