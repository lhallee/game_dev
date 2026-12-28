import { clamp, damp, mod, packHalf, Rng } from '@gf/core'
import { Layer as PhysicsLayer } from '@gf/physics'
import {
  abs,
  cameraPosition,
  cameraWorldMatrix,
  cos,
  cross,
  dot,
  float,
  floor,
  fract,
  hash,
  instanceIndex,
  length,
  max,
  min,
  mix,
  type N,
  normalize,
  positionGeometry,
  sin,
  smoothstep,
  texture,
  uniform,
  uniformArray,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { flat, fxMaterial, pickSprite, type Shade } from './nodes.ts'
import type { PaletteTable } from './palette.ts'
import type { VfxService } from './service.ts'
import { packSprites, type SpriteName } from './sprites.ts'

/** What's in the air, each from 0 (none) to 1 (as thick as it gets). */
export interface Weather {
  /** Drizzle to downpour. Splashes where it lands, roofs included. */
  rain: number
  /** Flurries to blizzard. Pair a blizzard with a strong `environment.wind` and thicker `environment.fog`. */
  snow: number
  /** Low banks of fog drifting over the ground. */
  mist: number
  leaves: number
  petals: number
  /** Motes that catch the light. Above 0.5 it blows in sheets, for sandstorms. */
  dust: number
  embers: number
  ash: number
  fireflies: number
  /** Lightning in the distance, with thunder that arrives late. */
  storm: number
}
export type WeatherPart = keyof Weather

export interface WeatherSpec {
  /** Most of them at once at high quality. */
  count: number
  /** Width and height in meters of the box around the camera that they fill. Bigger looks deeper, smaller looks denser. */
  box: number
  tall: number
  size: [min: number, max: number]
  /** Falling speed in m/s. Negative rises. */
  fall: number
  /** Share of the wind's speed it moves at. */
  windy: number
  /** Meters it wanders from side to side, and how fast. */
  sway?: number
  flutter?: number
  sprite: SpriteName | SpriteName[]
  facing?: 'camera' | 'motion' | 'tumble' | 'flat'
  /** Seconds of motion blur, for `motion`. */
  stretch?: number
  spin?: number
  palette: string
  /** Where it sits in the palette, 0 hot to 1 dark. */
  heat?: number
  glow?: number
  lit?: number
  cover?: number
  alpha?: number
  crisp?: number
  /** Winks on and off this many times a second. */
  twinkle?: number
  /** `air` falls until something is overhead. `low` stays near the ground, between these heights. `splash` appears where drops land. */
  place?: 'air' | 'splash' | { low: [number, number] }
  /** Meters over which it fades close to the camera. */
  near?: number
  /** Height over width. */
  aspect?: number
}

/** Light through falling water and ice scatters toward the eye, so `lit` goes above 1 for those. A little `glow` keeps rain and snow visible at night. */
const spec: Record<Exclude<WeatherPart, 'storm'>, WeatherSpec[]> = {
  rain: [
    {
      count: 9000,
      box: 28,
      tall: 15,
      size: [0.009, 0.02],
      fall: 11,
      windy: 0.8,
      sprite: 'spark',
      facing: 'motion',
      stretch: 0.065,
      palette: 'snow',
      heat: 0.08,
      glow: 0.1,
      lit: 2.2,
      cover: 0.3,
      alpha: 0.8,
      near: 0.8,
    },
    {
      count: 2600,
      box: 74,
      tall: 26,
      size: [0.035, 0.06],
      fall: 12,
      windy: 0.8,
      sprite: 'spark',
      facing: 'motion',
      stretch: 0.13,
      palette: 'snow',
      heat: 0.12,
      glow: 0.07,
      lit: 1.8,
      cover: 0.2,
      alpha: 0.5,
      near: 12,
    },
    {
      count: 1500,
      box: 26,
      tall: 1,
      size: [0.06, 0.18],
      fall: 0,
      windy: 0,
      sprite: 'ring',
      facing: 'flat',
      palette: 'snow',
      heat: 0.08,
      glow: 0.12,
      lit: 2,
      cover: 0.2,
      alpha: 0.9,
      place: 'splash',
      crisp: 0.3,
    },
    {
      count: 1300,
      box: 18,
      tall: 1,
      size: [0.06, 0.13],
      fall: 0,
      windy: 0,
      sprite: 'crown',
      palette: 'snow',
      heat: 0.05,
      glow: 0.12,
      lit: 2,
      cover: 0.3,
      alpha: 1,
      place: 'splash',
      crisp: 0.4,
    },
    {
      count: 60,
      box: 90,
      tall: 14,
      size: [7, 14],
      fall: 7,
      windy: 1,
      sprite: 'bank',
      facing: 'motion',
      stretch: 0.6,
      palette: 'snow',
      heat: 0.3,
      lit: 1,
      cover: 0.6,
      alpha: 0.12,
      near: 14,
    },
  ],
  snow: [
    {
      count: 15000,
      box: 24,
      tall: 13,
      size: [0.015, 0.05],
      fall: 1.3,
      windy: 0.75,
      sway: 0.24,
      flutter: 1.3,
      sprite: ['ember', 'ember', 'flake'],
      palette: 'snow',
      heat: 0.03,
      glow: 0.09,
      lit: 1.8,
      cover: 0.95,
      alpha: 1,
      crisp: 0.4,
      near: 0.7,
      facing: 'motion',
      stretch: 0.011,
    },
    {
      count: 9000,
      box: 74,
      tall: 28,
      size: [0.05, 0.12],
      fall: 1.6,
      windy: 0.75,
      sway: 0.5,
      flutter: 0.8,
      sprite: 'ember',
      palette: 'snow',
      heat: 0.05,
      glow: 0.07,
      lit: 1.7,
      cover: 0.9,
      alpha: 0.85,
      near: 9,
      facing: 'motion',
      stretch: 0.014,
    },
    {
      count: 130,
      box: 6,
      tall: 3.6,
      size: [0.012, 0.026],
      fall: 1,
      windy: 0.6,
      sway: 0.2,
      flutter: 1,
      sprite: ['snowflake', 'flake'],
      facing: 'tumble',
      spin: 0.3,
      palette: 'snow',
      heat: 0.02,
      lit: 1.7,
      cover: 0.9,
      alpha: 0.9,
      crisp: 0.6,
      near: 0.5,
    },
    {
      count: 110,
      box: 84,
      tall: 14,
      size: [8, 20],
      fall: 0.6,
      windy: 1.15,
      sprite: ['bank', 'smoke2'],
      facing: 'motion',
      stretch: 0.9,
      palette: 'snow',
      heat: 0.1,
      lit: 1.15,
      cover: 0.85,
      alpha: 0.42,
      near: 9,
    },
  ],
  mist: [
    {
      count: 130,
      box: 130,
      tall: 1,
      size: [16, 36],
      fall: 0,
      windy: 0.22,
      sway: 1,
      flutter: 0.08,
      sprite: ['glow', 'glow', 'bank'],
      palette: 'snow',
      heat: 0.16,
      lit: 1.15,
      cover: 0.9,
      alpha: 0.5,
      place: { low: [-0.4, 1.6] },
      near: 14,
      aspect: 0.24,
    },
    {
      count: 46,
      box: 44,
      tall: 1,
      size: [7, 14],
      fall: 0,
      windy: 0.3,
      sway: 1,
      flutter: 0.1,
      sprite: 'glow',
      palette: 'snow',
      heat: 0.12,
      lit: 1.15,
      cover: 0.9,
      alpha: 0.4,
      place: { low: [-0.2, 0.7] },
      near: 7,
      aspect: 0.2,
    },
  ],
  leaves: [
    {
      count: 2800,
      box: 38,
      tall: 13,
      size: [0.09, 0.2],
      fall: 0.9,
      windy: 0.95,
      sway: 0.7,
      flutter: 1.1,
      sprite: 'leaf',
      facing: 'tumble',
      spin: 0.7,
      palette: 'autumn',
      heat: 0.36,
      glow: 0.05,
      lit: 1.3,
      cover: 1,
      crisp: 1,
      near: 0.8,
    },
    {
      count: 70,
      box: 9,
      tall: 5,
      size: [0.08, 0.13],
      fall: 0.9,
      windy: 0.9,
      sway: 0.5,
      flutter: 1.2,
      sprite: 'leaf',
      facing: 'tumble',
      spin: 0.8,
      palette: 'autumn',
      heat: 0.3,
      glow: 0.05,
      lit: 1.3,
      cover: 1,
      crisp: 1,
      near: 0.8,
    },
  ],
  petals: [
    {
      count: 3600,
      box: 32,
      tall: 12,
      size: [0.06, 0.14],
      fall: 0.55,
      windy: 0.8,
      sway: 0.8,
      flutter: 0.9,
      sprite: 'petal',
      facing: 'tumble',
      spin: 0.6,
      palette: 'petal',
      heat: 0.42,
      glow: 0.12,
      lit: 1.1,
      cover: 1,
      crisp: 1,
      near: 0.6,
    },
    {
      count: 130,
      box: 8,
      tall: 4.5,
      size: [0.035, 0.07],
      fall: 0.5,
      windy: 0.75,
      sway: 0.5,
      flutter: 1,
      sprite: 'petal',
      facing: 'tumble',
      spin: 0.7,
      palette: 'petal',
      heat: 0.4,
      glow: 0.12,
      lit: 1.1,
      cover: 1,
      crisp: 1,
      near: 0.6,
    },
  ],
  dust: [
    {
      count: 2600,
      box: 18,
      tall: 9,
      size: [0.004, 0.014],
      fall: 0.03,
      windy: 0.14,
      sway: 0.5,
      flutter: 0.35,
      sprite: 'ember',
      palette: 'light',
      heat: 0.18,
      glow: 0.6,
      lit: 0.8,
      alpha: 0.8,
      twinkle: 0.25,
      near: 0.6,
    },
    {
      count: 130,
      box: 84,
      tall: 13,
      size: [8, 20],
      fall: 0.2,
      windy: 1.1,
      sprite: ['bank', 'smoke2'],
      facing: 'motion',
      stretch: 0.8,
      palette: 'dust',
      heat: 0.35,
      lit: 1.1,
      cover: 0.95,
      alpha: 0.5,
      near: 7,
    },
  ],
  embers: [
    {
      count: 3000,
      box: 34,
      tall: 15,
      size: [0.016, 0.065],
      fall: -1,
      windy: 0.9,
      sway: 0.7,
      flutter: 1.2,
      sprite: 'ember',
      facing: 'motion',
      stretch: 0.03,
      palette: 'fire',
      heat: 0.2,
      glow: 1.6,
      twinkle: 1.6,
      near: 0.7,
    },
  ],
  ash: [
    {
      count: 1800,
      box: 26,
      tall: 12,
      size: [0.014, 0.05],
      fall: 0.5,
      windy: 0.75,
      sway: 0.4,
      flutter: 1,
      sprite: ['cinder', 'flake'],
      facing: 'tumble',
      spin: 0.5,
      palette: 'ash',
      heat: 0.35,
      lit: 1.2,
      cover: 1,
      crisp: 0.7,
      near: 0.7,
    },
  ],
  fireflies: [
    {
      count: 800,
      box: 40,
      tall: 1,
      size: [0.1, 0.22],
      fall: 0,
      windy: 0.02,
      sway: 1.5,
      flutter: 0.35,
      sprite: 'glow',
      palette: 'nature',
      heat: 0.26,
      glow: 2.4,
      twinkle: 0.32,
      place: { low: [0.3, 2.6] },
      near: 3,
    },
  ],
}

const PARTS = Object.keys(spec) as (keyof typeof spec)[]
const LAYERS = PARTS.flatMap((part) => spec[part].map((s, i) => ({ part, s, i })))
/** Offsets repeat after this many boxes, so speeds can vary by eighths and still line up. */
const LAPS = 8

/** Heights of the highest thing under open sky, in a grid that follows the camera. */
class Skyline {
  readonly texture: THREE.DataTexture
  readonly size: number
  readonly uCorner: N = uniform(new THREE.Vector2())
  readonly uBase: N = uniform(0)
  private readonly n: number
  private readonly cell: number
  private readonly sample: (x: number, z: number, y: number) => number
  private readonly heights: Float32Array
  /** The same, relative to `base`. */
  private readonly above: Float32Array
  private readonly keys: Float64Array
  private base = Number.NaN
  /** The grid cell in the corner with the lowest x and z. */
  private i0 = Number.NaN
  private j0 = Number.NaN
  private scan = 0
  private next = 0
  private dirty = true

  constructor(n: number, cell: number, sample: (x: number, z: number, y: number) => number) {
    this.n = n
    this.cell = cell
    this.size = n * cell
    this.sample = sample
    this.heights = new Float32Array(n * n)
    this.above = new Float32Array(n * n)
    this.keys = new Float64Array(n * n).fill(Number.NaN)
    this.texture = new THREE.DataTexture(new Uint16Array(n * n), n, n, THREE.RedFormat, THREE.HalfFloatType)
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter
    this.texture.colorSpace = THREE.NoColorSpace
  }

  /** Look at a few more cells, starting with any that just came into range. */
  update(eye: Vector3, origin: Vector3, budget: number) {
    const { n, cell } = this
    if (Number.isNaN(this.base) || Math.abs(eye.y - this.base) > 48) {
      this.base = Math.round(eye.y)
      this.dirty = true
    }
    const i0 = Math.floor(eye.x / cell) - (n >> 1)
    const j0 = Math.floor(eye.z / cell) - (n >> 1)
    if (i0 !== this.i0 || j0 !== this.j0) {
      this.i0 = i0
      this.j0 = j0
      this.scan = 0
    }
    let left = budget
    for (; this.scan < n * n && left > 0; this.scan++) if (this.look(this.scan, eye.y, false)) left--
    // Then keep refreshing, since doors open and houses fall.
    for (let t = Math.min(left, budget >> 2); t > 0; t--) {
      this.next = (this.next + 1) % (n * n)
      this.look(this.next, eye.y, true)
    }
    this.uCorner.value.set(mod(origin.x, this.size), mod(origin.z, this.size))
    this.uBase.value = this.base - origin.y
    if (!this.dirty) return
    this.dirty = false
    for (let k = 0; k < n * n; k++) this.above[k] = Math.min(900, Math.max(-900, this.heights[k] - this.base))
    packHalf(this.above, 0, n * n, this.texture.image.data as unknown as Uint16Array)
    this.texture.needsUpdate = true
  }

  /** Measure one cell, unless it was already measured for the place it now stands for. */
  private look(k: number, y: number, again: boolean): boolean {
    const { n, cell, i0, j0, keys, heights } = this
    const i = i0 + mod((k % n) - i0, n)
    const j = j0 + mod(((k / n) | 0) - j0, n)
    const key = i * 1e7 + j
    if (keys[k] === key && !again) return false
    keys[k] = key
    const h = this.sample((i + 0.5) * cell, (j + 0.5) * cell, y)
    if (h !== heights[k]) this.dirty = true
    heights[k] = h
    return true
  }

  /** Height at a position in shader world space. */
  at(xz: N): N {
    return texture(this.texture, xz.add(this.uCorner).div(this.size)).level(0).x.add(this.uBase)
  }
}

/**
 * Rain, snow, and whatever else drifts around the player. Everything lives in
 * boxes that wrap around the camera, so it's endless and costs the same
 * anywhere. The wind's travel is added up on the CPU, so a change of wind
 * bends the fall instead of making it jump.
 *
 *   vfx.weather.set({ snow: 1, mist: 0.4 }, 8)
 */
export class WeatherShow {
  readonly now: Weather = { rain: 0, snow: 0, mist: 0, leaves: 0, petals: 0, dust: 0, embers: 0, ash: 0, fireflies: 0, storm: 0 }
  private readonly from: Weather = { ...this.now }
  private readonly to: Weather = { ...this.now }
  private blend = 1
  private seconds = 1
  private view: WeatherView | null = null
  private readonly vfx: VfxService
  private strike = 4
  private readonly rng = new Rng('storm')
  private readonly late: { wait: number; run: () => void }[] = []

  constructor(vfx: VfxService) {
    this.vfx = vfx
  }

  /** Change the weather over `seconds`. Anything left out clears up. */
  set(to: Partial<Weather>, seconds = 4) {
    for (const k of Object.keys(this.now) as WeatherPart[]) {
      this.from[k] = this.now[k]
      this.to[k] = clamp(to[k] ?? 0, 0, 1)
    }
    this.blend = seconds <= 0 ? 1 : 0
    this.seconds = Math.max(seconds, 1e-3)
    if (this.blend === 1) Object.assign(this.now, this.to)
  }

  /** Follow a climate simulation, such as `@gf/world`'s. Rain and snow are in millimeters of water an hour. */
  follow(w: { rain?: number; snowfall?: number; fog?: number; thunder?: number }, seconds = 20) {
    const amount = (mm = 0, heavy = 1) => 1 - Math.exp(-mm / heavy)
    this.set({ ...this.to, rain: amount(w.rain, 3.5), snow: amount(w.snowfall, 1.6), mist: w.fog ?? 0, storm: w.thunder ?? 0 }, seconds)
  }

  /** @internal */
  _update(dt: number) {
    const { now, from, to, vfx } = this
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / this.seconds)
      for (const k of Object.keys(now) as WeatherPart[]) now[k] = from[k] + (to[k] - from[k]) * this.blend
    }
    this.thunder(dt)
    const { gpu } = vfx
    if (!gpu) return
    if (!this.view) this.view = new WeatherView(vfx, gpu.shade, gpu.particles.sprites, vfx.palettes)
    this.view.update(dt, now, gpu.warming > 0)
  }

  dispose() {
    this.view?.dispose()
    this.view = null
    this.late.length = 0
  }

  /** Bolts far off, each lighting up the sky. Sound takes three seconds a kilometer. */
  private thunder(dt: number) {
    for (let i = this.late.length - 1; i >= 0; i--) if ((this.late[i].wait -= dt) <= 0) this.late.splice(i, 1)[0].run()
    const { storm } = this.now
    const eye = this.vfx.eye
    if (storm <= 0 || !eye) return
    this.strike -= dt * storm
    if (this.strike > 0) return
    const { rng } = this
    this.strike = rng.range(1.5, 8)
    const a = rng.range(0, Math.PI * 2)
    const far = rng.range(500, 2200)
    const at = new Vector3(eye.x + Math.cos(a) * far, eye.y - 30, eye.z + Math.sin(a) * far)
    const near = 1 - far / 2600
    const fx = this.vfx.spawn({ at, palette: 'lightning', seconds: 0.6, scale: 1, pace: 1 })
    const top = rng.range(500, 800)
    // One slow glow instead of a flicker for players who asked for fewer flashes.
    const gentle = this.vfx.steady
    fx.bolt({
      at: [rng.range(-160, 160), top, rng.range(-160, 160)],
      to: [0, 0, 0],
      width: 4.5,
      branches: 10,
      life: 0.5,
      strikes: gentle ? 1 : 4,
      jag: 0.1,
    }).mood({
      tint: '#c9d4ff',
      stops: 1,
      amount: gentle
        ? [
            [0, 0],
            [0.4, 0.15],
            [1, 0],
          ]
        : [
            [0, 0.5 + near * 0.5],
            [0.12, 0.1],
            [0.2, 0.4 + near * 0.4],
            [1, 0, 'quadOut'],
          ],
      life: 0.55,
    })
    this.late.push({
      wait: far / 343,
      run: () => this.vfx.game.events.emit('sound', { name: far < 900 ? 'thunder/near' : 'thunder/far', volume: 0.35 + near * 0.6 }),
    })
  }
}

/** Vectors per layer in the shader's table. */
const ROW = 9

/** The single draw call behind all of it. */
class WeatherView {
  private readonly vfx: VfxService
  private readonly mesh: THREE.Mesh
  private readonly roofs: Skyline
  private readonly hills: Skyline
  /**
   * Everything the shader knows about each layer, `ROW` vectors apiece, in one
   * buffer: a vertex shader may read only 12. First come the three that change:
   * distance blown in boxes and first instance; the eye within the box and how
   * much shows; and velocity.
   */
  private readonly table = Array.from({ length: LAYERS.length * ROW }, () => new THREE.Vector4())
  private readonly travel = LAYERS.map(() => new Vector3())
  private readonly wind = new Vector3()
  private readonly smooth = new Vector3()
  private readonly density: number

  constructor(vfx: VfxService, shade: Shade, sprites: THREE.Texture, palettes: PaletteTable) {
    this.vfx = vfx
    this.density = vfx.density
    const physics = vfx.game.maybe('physics')
    const down = new Vector3(0, -1, 0)
    const from = new Vector3()
    const ground = (x: number, z: number, y: number) => vfx.groundAt(x, z, y)
    this.hills = new Skyline(32, 4, ground)
    this.roofs = new Skyline(48, 1, (x, z, y) => {
      const hit = physics?.raycast(from.set(x, y + 45, z), down, 110, { layers: PhysicsLayer.terrain | PhysicsLayer.static })
      return hit ? hit.point.y : ground(x, z, y)
    })
    const material = this.build(shade, sprites, palettes)
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material)
    this.mesh.name = 'vfx:weather'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 44
    this.mesh.matrixAutoUpdate = false
    ;(this.mesh as any).count = 0
    vfx.gpu?.render.scene.add(this.mesh)
  }

  update(dt: number, w: Weather, warming: boolean) {
    const { vfx } = this
    const eye = vfx.eye as Vector3
    const { origin } = vfx.game
    let total = 0
    const wind = vfx.windAt(eye)
    // Follow gusts gently: rain has weight.
    for (const k of ['x', 'y', 'z'] as const) this.smooth[k] = damp(this.smooth[k], wind[k], 1.2, dt)
    this.wind.copy(this.smooth)
    for (let i = 0; i < LAYERS.length; i++) {
      const { part, s, i: nth } = LAYERS[i]
      const amount = strength(w, part, nth)
      const vx = this.wind.x * s.windy
      const vz = this.wind.z * s.windy
      const t = this.travel[i]
      t.x = mod(t.x + (vx * dt) / s.box, LAPS)
      t.y = mod(t.y - (s.fall * dt) / s.tall, LAPS)
      t.z = mod(t.z + (vz * dt) / s.box, LAPS)
      this.table[i * ROW].set(t.x, t.y, t.z, total)
      this.table[i * ROW + 1].set(mod(eye.x / s.box, 1), mod(eye.y / s.tall, 1), mod(eye.z / s.box, 1), Math.min(1, amount * 3))
      this.table[i * ROW + 2].set(vx, -s.fall, vz, 0)
      if (amount > 0) total += Math.ceil(s.count * this.density * amount)
    }
    ;(this.mesh as any).count = total
    this.mesh.visible = warming || total > 0
    if (total === 0) return
    const warm = this.vfx.now < 0.5 ? 4000 : 40
    this.roofs.update(eye, origin, warm)
    this.hills.update(eye, origin, warm)
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as THREE.Material).dispose()
    this.roofs.texture.dispose()
    this.hills.texture.dispose()
  }

  private build(shade: Shade, sprites: THREE.Texture, palettes: PaletteTable) {
    LAYERS.forEach(({ s }, i) => {
      const put = (k: number, x: number, y: number, z: number, w: number) => this.table[i * ROW + k].set(x, y, z, w)
      const list = typeof s.sprite === 'string' ? [s.sprite] : s.sprite
      const low = typeof s.place === 'object' ? s.place.low : null
      put(3, s.box, s.tall, s.size[0], s.size[1])
      put(4, s.sway ?? 0, s.flutter ?? 1, s.stretch ?? 0, s.spin ?? 0)
      put(
        5,
        packSprites(list),
        list.length,
        { camera: 0, motion: 1, tumble: 2, flat: 3 }[s.facing ?? 'camera'],
        s.place === 'splash' ? 2 : low ? 1 : 0,
      )
      put(6, palettes.row(s.palette), s.heat ?? 0.2, s.glow ?? 0, s.lit ?? 0)
      put(7, s.alpha ?? 1, s.crisp ?? 0, s.twinkle ?? 0, s.near ?? 0.6)
      put(8, s.cover ?? 0, low?.[0] ?? 0, low?.[1] ?? 0, s.aspect ?? 1)
    })
    const table: N = uniformArray(this.table, 'vec4')

    // Which layer this instance belongs to: the last one that starts at or before it.
    const index = instanceIndex.toFloat()
    let layer: N = float(0)
    for (let i = 1; i < LAYERS.length; i++) layer = index.greaterThanEqual(table.element(i * ROW).w).select(float(i), layer)
    const first = layer.toInt().mul(ROW).toVar()
    const read = (k: number): N => table.element(first.add(k)).toVar()
    const [a, b, c, d, e, f] = [3, 4, 5, 6, 7, 8].map(read)
    const [blown, cam, vel] = [read(0), read(1), read(2)]
    const n = index.sub(blown.w).add(layer.mul(9173)).toVar()
    const h = (k: number): N => hash(n.mul(7).add(k))
    const seed = vec3(h(0), h(1), h(2)).toVar()
    const [pick, vary] = [h(3).toVar(), h(4).toVar()]
    const time = shade.time

    const isSplash = c.w.greaterThan(1.5)
    const isLow = c.w.greaterThan(0.5).and(c.w.lessThan(1.5))
    // A splash lives for a moment, then moves somewhere else.
    const beat = time.mul(vary.mul(1.2).add(2.8)).add(pick.mul(17)).toVar()
    const lap = floor(beat).mod(4096)
    const t = fract(beat)
    const spot = isSplash.select(vec3(hash(n.add(lap.mul(61))), 0.5, hash(n.mul(3).add(lap.mul(37)))), seed)
    const speed = floor(vary.mul(4.99)).add(6).div(8).toVar()
    const cell = fract(spot.add(blown.xyz.mul(speed)).sub(vec3(cam.x, isLow.or(isSplash).select(0, cam.y), cam.z))).toVar()
    const phase = seed.mul(6.28)
    const w = time.mul(b.y).toVar()
    const wander = vec3(
      sin(w.mul(1.7).add(phase.x)).add(sin(w.mul(3.1).add(phase.y)).mul(0.4)),
      sin(w.mul(1.3).add(phase.z)).mul(0.6),
      cos(w.mul(1.5).add(phase.y)).add(sin(w.mul(2.7).add(phase.x)).mul(0.4)),
    ).mul(b.x)
    const xz = cameraPosition.xz.add(cell.xz.sub(0.5).mul(a.x)).add(wander.xz).toVar()
    // Fine detail close by, and the lie of the land farther out.
    const away = max(abs(xz.x.sub(cameraPosition.x)), abs(xz.y.sub(cameraPosition.z)))
    const top = mix(this.hills.at(xz), this.roofs.at(xz), away.lessThan(22).select(1, 0)).toVar()
    const free = cameraPosition.y.add(cell.y.sub(0.38).mul(a.y)).add(wander.y)
    const size = mix(a.z, a.w, pick.max(0).pow(1.8)).toVar()
    const y = isSplash.select(
      top.add(0.015),
      isLow.select(
        top
          .add(mix(f.y, f.z, seed.y))
          .add(size.mul(f.w).mul(0.3))
          .add(wander.y.mul(0.3)),
        free,
      ),
    )
    const center = vec3(xz.x, y, xz.y).toVar()

    const right = cameraWorldMatrix.element(0).xyz
    const up = cameraWorldMatrix.element(1).xyz
    const corner = positionGeometry.xy
    const toCamera = cameraPosition.sub(center)
    const range = length(toCamera).toVar()
    const facing = c.z
    // Splashes open as they fade.
    const grow = isSplash.select(t.mul(0.85).add(0.25), 1)
    const s = size.mul(grow)
    const angle = isSplash.select(phase.x, phase.y.add(time.mul(b.w).mul(6.28).mul(seed.x.sub(0.5).sign())))
    const cs = cos(angle)
    const sn = sin(angle)
    const upright = facing.lessThan(0.5).and(isSplash.or(isLow))
    const turned = upright.select(corner, vec2(corner.x.mul(cs).sub(corner.y.mul(sn)), corner.x.mul(sn).add(corner.y.mul(cs))))
    // Crowns and fog banks stand up; everything else on a card faces the camera squarely.
    const tallness = upright.select(isSplash.select(sin(t.mul(3.14)).mul(1.3), f.w), 1)
    const flatOn = right
      .mul(turned.x)
      .add(upright.select(vec3(0, 1, 0), up).mul(turned.y.add(upright.and(isSplash).select(0.5, 0)).mul(tallness)))
      .mul(s)
    const v = vel.xyz.mul(speed)
    const pace = length(v)
    const along = v.div(max(pace, 1e-3))
    const across = normalize(cross(along, toCamera).add(vec3(1e-5, 0, 0)))
    const streaked = across.mul(corner.x.mul(s)).add(along.mul(corner.y.mul(s.add(pace.mul(b.z)))))
    const axis = normalize(vec3(sin(phase.x), cos(phase.y), sin(phase.z)).add(1e-3))
    const card = vec3(corner.x, 0, corner.y)
    const tumbled = card
      .mul(cs)
      .add(cross(axis, card).mul(sn))
      .add(axis.mul(dot(axis, card)).mul(cs.oneMinus()))
      .mul(s)
    const lying = vec3(turned.x, 0, turned.y).mul(s)
    const offset = facing.lessThan(0.5).select(flatOn, facing.lessThan(1.5).select(streaked, facing.lessThan(2.5).select(tumbled, lying)))

    // Hidden where a roof is overhead, and faded at the edges of its box and close to the eye.
    const open = c.w.greaterThan(0.5).or(center.y.greaterThan(top.sub(0.05)))
    const edge = smoothstep(0.5, 0.4, abs(cell.x.sub(0.5))).mul(smoothstep(0.5, 0.4, abs(cell.z.sub(0.5))))
    const close = smoothstep(e.w.mul(0.35), e.w, range)
    // Specks thinner than a pixel fade instead of flickering.
    const thin = min(float(1), s.div(range.mul(0.0012)).max(0.12))
    const wink = e.z.greaterThan(0).select(max(sin(time.mul(e.z).mul(6.28).mul(speed).add(phase.x)), 0).pow(1.6), 1)
    const fade = isSplash.select(t.oneMinus(), 1)
    const strength = edge.mul(close).mul(thin).mul(wink).mul(fade).mul(cam.w).mul(e.x)
    const position = open.select(center.add(offset.div(thin.max(0.35))), vec3(0, -1e7, 0))

    const sheet = pickSprite(c.x, c.y, vary)
    const m0 = flat(vec4(d.x, d.y, d.z, d.w))
    const m1 = flat(vec4(strength, e.y, f.x, sheet))
    const soft = flat(isLow.select(size.mul(0.16), size.greaterThan(2).select(size.mul(0.3), 0.02)))
    const tex = texture(sprites, varying(uv())).depth(m1.w.add(0.5).floor().toInt())
    const height = tex.x
    const mask = smoothstep(m1.y.mul(0.1), m1.y.mul(-0.9).add(1), height).mul(shade.soft(soft)).mul(m1.x)
    const nr = tex.zw.mul(2).sub(1)
    const relief = right
      .mul(nr.x)
      .add(up.mul(nr.y))
      .add(cameraWorldMatrix.element(2).xyz.mul(max(dot(nr, nr).oneMinus(), 0.04).sqrt()))
    // Banks of fog and blown snow are lit from above as one mass. Shading their lumps makes them look like bushes.
    const wide = flat(smoothstep(2, 5, size))
    const normal = mix(relief, vec3(0, 1, 0), wide)
    const heat = m0.y.add(height.oneMinus().mul(mix(0.22, 0.05, wide)))
    const lit = shade.lit(shade.tint(m0.x, heat), normal, 0.9, center).mul(m0.w)
    const color = shade.glow(m0.x, heat).mul(m0.z).add(lit)
    return fxMaterial(shade, { name: 'weather', position, color: color.mul(mask), alpha: mask.mul(m1.z) })
  }
}

/** How much of a layer shows. Sheets of blown snow, rain, and dust only join in near the top of the scale. */
function strength(w: Weather, part: keyof typeof spec, nth: number): number {
  const x = w[part]
  if (x <= 0) return 0
  const last = spec[part].length - 1
  if ((part === 'snow' || part === 'dust' || part === 'rain') && nth === last) return clamp((x - 0.5) * 2, 0, 1)
  if (part === 'dust') return x
  return x ** 1.25
}

export const weatherSpecs = spec
