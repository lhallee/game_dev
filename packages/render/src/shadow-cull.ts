import { hypot } from '@gf/core'
import type { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import * as THREE from 'three/webgpu'

/** No shadow is followed farther than this, in meters. */
export const LONGEST = 900
/** Near, far, left, right, bottom, top. */
export const SLICE_PLANES = 6

/** Things on this layer plus `i` are drawn only into the sun's shadow map `i`. The main view never sees them. */
export const SHADOW_LAYER = 24

/** Radius, in pixels of the map, below which a shadow would only flicker. */
const SMALLEST = 0.9

/** The part of the view that one shadow map covers. */
interface Slice {
  /** Planes pointing inward, as x, y, z, offset. */
  planes: Float64Array
  count: number
  /** Lowest ground a shadow could land on there, in render space. */
  floor: number
  /** Meters covered by one pixel of its map. */
  texel: number
}

/**
 * Finds out which things are worth drawing into each shadow map of the sun.
 *
 * Each map covers a slice of the view, but as a box, and boxes around the far
 * slices also hold everything near the camera. Most of that casts its shadow
 * somewhere else, so it would be drawn two or three times for nothing. Here a
 * thing is drawn only if its shadow, followed down to the ground, can reach
 * the slice.
 */
export class ShadowCuller {
  private readonly slices: Slice[] = []
  /** The way sunlight travels. */
  readonly light = new THREE.Vector3(0, -1, 0)
  private readonly byCamera = new Map<THREE.Camera, number>()
  /**
   * What `_reaches` asks about: the center of a ball in render space, and its
   * radius. This is asked thousands of times a frame, and numbers that are
   * handed to a function can cost memory each time.
   */
  readonly ball = new Float64Array(4)

  /** How many maps there are. */
  get count() {
    return this.slices.length
  }

  /** Meters from the camera at which each map ends. */
  readonly ends: number[] = []

  /** @internal Look at the view and the sun as they are now. `mirrored` keeps what only a reflection can see. */
  _update(csm: CSMShadowNode | null, camera: THREE.PerspectiveCamera, mirrored = false) {
    const c = csm as any
    const lights = (c?.lights ?? []) as { position: THREE.Vector3; target: THREE.Object3D; shadow: THREE.DirectionalLightShadow }[]
    const n = lights.length
    if (this.byCamera.size !== n || (n && !this.byCamera.has(lights[0].shadow.camera))) {
      this.byCamera.clear()
      for (let i = 0; i < n; i++) {
        const cam = lights[i].shadow.camera
        this.byCamera.set(cam, i)
        cam.layers.set(0)
        cam.layers.enable(SHADOW_LAYER + i)
      }
    }
    while (this.slices.length > n) this.slices.pop()
    while (this.slices.length < n) this.slices.push({ planes: new Float64Array(24), count: 0, floor: Number.NEGATIVE_INFINITY, texel: 1 })
    this.ends.length = n
    if (!n) return
    const light = c.light as THREE.DirectionalLight
    this.light.subVectors(light.target.position, light.position).normalize()

    camera.updateMatrixWorld()
    const e = camera.matrixWorld.elements
    const far = Math.min(camera.far, c.maxFar) - camera.near
    const tanY = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom
    const tanX = tanY * camera.aspect
    for (let i = 0; i < n; i++) {
      const s = this.slices[i]
      const cam = lights[i].shadow.camera
      s.texel = (cam.right - cam.left) / lights[i].shadow.mapSize.x
      // The same overlap that the shader blends between two maps.
      const [a, b] = [i ? c.breaks[i - 1] : 0, c.breaks[i]]
      const from = i ? camera.near + (a - 0.125 * a * a) * far : 0
      const to = camera.near + (i < n - 1 ? b + 0.125 * b * b : b) * far
      this.ends[i] = to
      // Soft edges look around, and the view moves a little between this and the drawing.
      const slack = 0.4 + to * 0.01 + s.texel * 3
      const plane = (k: number, x: number, y: number, z: number, w: number) => {
        // From the camera's space, in which it looks along -z, to the world's.
        const nx = e[0] * x + e[4] * y + e[8] * z
        const ny = e[1] * x + e[5] * y + e[9] * z
        const nz = e[2] * x + e[6] * y + e[10] * z
        s.planes[k * 4] = nx
        s.planes[k * 4 + 1] = ny
        s.planes[k * 4 + 2] = nz
        s.planes[k * 4 + 3] = w - (nx * e[12] + ny * e[13] + nz * e[14]) + slack
      }
      plane(0, 0, 0, -1, -from)
      plane(1, 0, 0, 1, to)
      const [lx, ly] = [hypot(1, tanX), hypot(1, tanY)]
      plane(2, 1 / lx, 0, -tanX / lx, 0)
      plane(3, -1 / lx, 0, -tanX / lx, 0)
      plane(4, 0, 1 / ly, -tanY / ly, 0)
      plane(5, 0, -1 / ly, -tanY / ly, 0)
      s.count = mirrored ? 4 : 6
    }
  }

  /** @internal Shadows stop at the ground. `lowest` is the lowest anywhere near this slice, in render space. */
  _setFloor(slice: number, lowest: number) {
    const s = this.slices[slice]
    if (s) s.floor = lowest
  }

  /** @internal Copy what one map needs to a list of planes from `at` on, and to x: lowest ground, y: smallest radius worth drawing. */
  _write(slice: number, planes: THREE.Vector4[], at: number, rule: THREE.Vector4) {
    const s = this.slices[slice]
    for (let k = 0; k < SLICE_PLANES; k++) {
      // A plane that doesn't count has everything inside.
      if (k < s.count) planes[at + k].fromArray(s.planes, k * 4)
      else planes[at + k].set(0, 0, 0, 1e6)
    }
    rule.set(Math.max(s.floor, -1e6), s.texel * SMALLEST, 0, 0)
  }

  /** Can the shadow of something this big fall where this map is used? Positions are in render space. */
  reaches(slice: number, x: number, y: number, z: number, radius: number): boolean {
    const { ball } = this
    ball[0] = x
    ball[1] = y
    ball[2] = z
    ball[3] = radius
    return this._reaches(slice)
  }

  /** @internal The same for what is in `ball`. */
  _reaches(slice: number): boolean {
    const s = this.slices[slice]
    if (!s) return true
    const { light, ball } = this
    const x = ball[0]
    const y = ball[1]
    const z = ball[2]
    const radius = ball[3]
    if (radius < s.texel * SMALLEST) return false
    let from = 0
    let to = light.y < -0.01 ? Math.min(LONGEST, Math.max(0, (y + radius - s.floor) / -light.y)) : LONGEST
    for (let k = 0; k < s.count * 4; k += 4) {
      const p = s.planes
      const at = p[k] * x + p[k + 1] * y + p[k + 2] * z + p[k + 3] + radius
      const turn = p[k] * light.x + p[k + 1] * light.y + p[k + 2] * light.z
      if (Math.abs(turn) < 1e-9) {
        if (at < 0) return false
      } else if (turn > 0) from = Math.max(from, -at / turn)
      else to = Math.min(to, -at / turn)
      if (from > to) return false
    }
    return true
  }

  /** @internal Teach the renderer to skip what can't matter. */
  _install(renderer: THREE.WebGPURenderer) {
    const pipeline = (renderer as any).drawingPipeline as {
      isCulled(o: THREE.Object3D, c: THREE.Camera): boolean
      _frustum: THREE.Frustum
      _bundleDepth: number
    }
    const standard = pipeline.isCulled
    const { ball } = this
    pipeline.isCulled = (object, camera) => {
      if (!object.frustumCulled || pipeline._bundleDepth > 0) return false
      this.measure(object)
      if (isPlain(object) && !(camera as THREE.ArrayCamera).isArrayCamera) {
        // What three does, without the garbage it makes.
        const { planes } = pipeline._frustum
        for (let i = 0; i < 6; i++) {
          const { normal, constant } = planes[i]
          if (normal.x * ball[0] + normal.y * ball[1] + normal.z * ball[2] + constant < -ball[3]) return true
        }
      } else if (standard.call(pipeline, object, camera)) return true
      const slice = this.byCamera.get(camera)
      return slice !== undefined && !this._reaches(slice)
    }
  }

  /** Put the ball around an object where it stands into `ball`. */
  private measure(object: THREE.Object3D) {
    const o = object as THREE.Mesh & { boundingSphere?: THREE.Sphere | null; computeBoundingSphere?(): void }
    if (o.boundingSphere === null) o.computeBoundingSphere?.()
    if (!o.boundingSphere && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
    const { center, radius } = o.boundingSphere ?? (o.geometry.boundingSphere as THREE.Sphere)
    const e = o.matrixWorld.elements
    const { x, y, z } = center
    const { ball } = this
    ball[0] = e[0] * x + e[4] * y + e[8] * z + e[12]
    ball[1] = e[1] * x + e[5] * y + e[9] * z + e[13]
    ball[2] = e[2] * x + e[6] * y + e[10] * z + e[14]
    const a = e[0] * e[0] + e[1] * e[1] + e[2] * e[2]
    const b = e[4] * e[4] + e[5] * e[5] + e[6] * e[6]
    const c = e[8] * e[8] + e[9] * e[9] + e[10] * e[10]
    ball[3] = radius * Math.sqrt(Math.max(a, b, c))
  }
}

const { intersectsFrustum: mesh } = THREE.Mesh.prototype
const { intersectsFrustum: line } = THREE.Line.prototype
const { intersectsFrustum: points } = THREE.Points.prototype
/** Is this one of the usual things, of which three asks whether the ball around them is in view? */
const isPlain = ({ intersectsFrustum: own }: THREE.Object3D) => own === mesh || own === line || own === points
