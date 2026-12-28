import { hypot } from '@gf/core'
import { lampSize, type RenderService } from '@gf/render'
import { Color, type Vector3 } from 'three'
import * as THREE from 'three/webgpu'
import { SWELL } from './mood.ts'
import type { Shade } from './nodes.ts'
import type { Palette } from './palette.ts'
import type { ShapeOptions, StripKind } from './shape.ts'
import type { Track } from './track.ts'

interface Request {
  x: number
  y: number
  z: number
  color: Color
  /** 1 lights a pale surface nearby about as brightly as the sun would. */
  bright: number
  reach: number
  floor: number
  score: number
  row: number
}

const MAX_REQUESTS = 128

/**
 * A few real lights shared by every effect. The number never changes, because
 * three recompiles every material when it does. The most important requests
 * each frame get a light, and the rest make do with a glow on the ground.
 */
export class LightPool {
  /** This frame's requests, most important first. Those past `lights.length` got no light. */
  readonly requests: Request[] = []
  readonly lights: THREE.PointLight[]
  private readonly spare: Request[] = []
  private readonly colors = new Map<Palette, Color>()

  constructor(render: RenderService, count: number) {
    this.lights = Array.from({ length: count }, (_, i) => {
      const l = new THREE.PointLight('#ffffff', 0, 10, 2)
      l.name = `vfx:light:${i}`
      render.scene.add(l)
      return l
    })
  }

  begin() {
    this.spare.push(...this.requests)
    this.requests.length = 0
  }

  request(
    x: number,
    y: number,
    z: number,
    palette: Palette,
    row: number,
    bright: number,
    reach: number,
    priority: number,
    floor: number,
    camera: Vector3,
  ) {
    if (bright <= 0.003 || this.requests.length >= MAX_REQUESTS) return
    let color = this.colors.get(palette)
    if (!color) {
      color = new Color(palette.main).lerp(new Color(palette.hot), 0.15)
      // Same brightness for every hue.
      color.multiplyScalar(1 / Math.max(0.12, color.r * 0.3 + color.g * 0.5 + color.b * 0.2))
      this.colors.set(palette, color)
    }
    const r = this.spare.pop() ?? ({} as Request)
    const far = Math.max(1, hypot(x - camera.x, y - camera.y, z - camera.z) - reach)
    Object.assign(r, { x, y, z, color, bright, reach, floor, row, score: priority * 4 + (bright * reach) / far })
    this.requests.push(r)
  }

  end(origin: Vector3, shade: Shade) {
    this.requests.sort((a, b) => b.score - a.score)
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i]
      const r = this.requests[i]
      if (!r) {
        l.intensity = 0
        shade.lampColor[i].set(0, 0, 0, 1)
        continue
      }
      l.position.set(r.x - origin.x, r.y - origin.y, r.z - origin.z)
      l.updateMatrixWorld()
      l.color.copy(r.color)
      // Candela that reach the wanted brightness a third of the way out, whatever the camera's exposure.
      const near = r.bright * shade.display.value * (r.reach * 0.33) ** 2
      l.intensity = near * Math.PI
      l.distance = r.reach
      // At this size, a mirror shows it about as bright as the glow that casts it.
      lampSize(l).value = r.reach * 0.1
      shade.lampAt[i].set(l.position.x, l.position.y, l.position.z, 1 / r.reach ** 2)
      shade.lampColor[i].set(r.color.r * near, r.color.g * near, r.color.b * near, (r.reach * 0.1) ** 2)
    }
  }

  dispose() {
    for (const l of this.lights) l.removeFromParent()
  }
}

export interface LightOptions extends ShapeOptions {
  /** 1 is about as bright as daylight on nearby surfaces. */
  bright?: Track
  /** How far it reaches, in meters. */
  reach?: Track
  /** 0 for ambience, 1 for spells, 2 for the biggest moments. */
  priority?: number
  /** Random flicker, 0..1. */
  flicker?: number
}

/** Light cast on the surroundings. */
export const light: StripKind<LightOptions> = {
  name: 'light',
  defaults: {
    bright: [
      [0, 0],
      [0.06, 1.4],
      [0.25, 0.8],
      [0.5, 0.75],
      [1, 0, 'quadOut'],
    ],
    reach: 9,
    priority: 1,
  },
  draw(s, _strips, at) {
    const { gpu, position: p } = at
    const { steady } = s.fx.vfx
    const t = steady ? s.age * 0.12 : s.age
    const wave = wander(t * 23 + s.seed * 40) * 0.6 + wander(t * 9 + s.seed * 70) * 0.4
    let bright = s.value(s.o.bright, 1) * (1 - (s.o.flicker ?? 0) * 0.55 * wave) * s.fx.strength
    if (steady) {
      // Swells and fades where it would have jumped.
      const was: { age: number; bright: number } = (s.state ??= { age: s.age, bright: 0 })
      bright = was.bright += (bright - was.bright) * (1 - Math.exp((was.age - s.age) * SWELL))
      was.age = s.age
    }
    gpu.lights.request(
      p.x,
      p.y,
      p.z,
      s.fx.vfx.palettes.get(s.o.palette ?? s.fx.palette),
      at.row,
      bright,
      s.value(s.o.reach, 9) * at.scale,
      s.o.priority ?? 1,
      s.fx.floor,
      at.camera,
    )
  },
}
/** Cheap wandering value, 0..1. */
const wander = (t: number) => 0.5 + 0.5 * Math.sin(t) * Math.sin(t * 0.37 + 1.7)
