import { clamp, damp, hash01, lerp, Order, Rng } from '@gf/core'
import * as THREE from 'three/webgpu'
import { Cutout, outlineAt, ridgeLine } from './cutout.ts'
import type { Environment } from './environment.ts'
import { noiseAt } from './noise-texture.ts'
import type { RenderService } from './service.ts'
import { skyLight } from './sky/clear-sky.ts'
import { henyey } from './sky/clouds.ts'
import {
  attribute,
  cameraPosition,
  dot,
  Fn,
  float,
  fract,
  max,
  mix,
  type N,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  saturate,
  sin,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from './tsl.ts'

interface LayerBase {
  /** Distance in meters. Far layers move less when the camera sways. */
  depth: number
  /** Where its ground line sits, from the bottom of the screen (0) to the top (1). */
  base: number
  /** Tallest point above the ground line, as a share of screen height. */
  height: number
  /** How much air covers it, 0..1. By default it grows with depth. */
  haze?: number
  /** Mist pooling at its feet, 0..1. */
  mist?: number
  color?: string
  seed?: number
  /** Slides sideways, in screen widths per minute. */
  drift?: number
  /** Slides the shape sideways, in screen widths, to compose the picture. */
  x?: number
}

/** One sheet of a parallax scene. Sizes are shares of the screen, so a layout looks the same at any depth. */
export type ParallaxLayer =
  | (LayerBase & { kind: 'ridge'; peaks?: number; roughness?: number; snow?: number; grass?: number })
  | (LayerBase & {
      kind: 'forest' /** Trees across the screen. */
      count?: number /** Height of a tree. */
      tree?: number /** Leave a gap this wide in the middle. */
      clearing?: number
    })
  | (LayerBase & { kind: 'castle'; towers?: number; lights?: string })
  | (LayerBase & { kind: 'tree'; lean?: number; leaves?: number })
  | (LayerBase & { kind: 'figure'; facing?: -1 | 1; lights?: string })
  | (LayerBase & { kind: 'birds'; count?: number })
  | (LayerBase & { kind: 'mist'; amount?: number })
  /** Your own outline, as points in shares of screen height, from the middle of the ground line. */
  | (LayerBase & { kind: 'shape'; points: [number, number][] })

export interface ParallaxOptions {
  layers: ParallaxLayer[]
  /** Vertical field of view in degrees. Small values flatten the picture, like a long lens. */
  fov?: number
  /** How far the camera slides with the pointer, in meters, across and up. */
  sway?: [number, number]
  /** How far it wanders on its own. */
  idle?: number
  /** Widest screen the layers must cover, as width over height. */
  aspect?: number
}

/**
 * A 2.5D scene: flat layers at real distances with mist between them, drawn
 * from code. For title screens, cutscenes, and backdrops.
 *
 *     const scene = new ParallaxScene(render, { layers: [
 *       { kind: 'ridge', depth: 6000, base: 0.4, height: 0.3, snow: 0.4 },
 *       { kind: 'forest', depth: 300, base: 0.12, height: 0.05 },
 *     ] })
 *
 * The layers take their light from `render.environment`, so moving the sun or
 * playing a color script repaints the whole picture.
 */
export class ParallaxScene {
  readonly group = new THREE.Group()
  /** Where the pointer is, -1..1 on both axes. The scene follows the mouse unless you set this yourself. */
  readonly pointer = new THREE.Vector2()
  followMouse = true
  readonly options: Required<ParallaxOptions>
  private readonly render: RenderService
  private readonly moving: { o: THREE.Object3D; speed: number; span: number; start: number }[] = []
  private readonly at = new THREE.Vector2()
  private readonly remove: () => void
  private readonly paper: THREE.Material[] = []
  private time = 0

  constructor(render: RenderService, options: ParallaxOptions) {
    this.render = render
    this.options = { fov: 32, sway: [2.4, 0.8], idle: 0.35, aspect: 2.4, ...options }
    this.group.name = 'parallax'
    const layers = [...options.layers].sort((a, b) => b.depth - a.depth)
    for (const [i, l] of layers.entries()) this.group.add(this.build(l, i))
    render.add(this.group)
    render.view.fov = this.options.fov
    const move = (e: PointerEvent) => {
      if (this.followMouse) this.pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
    }
    globalThis.addEventListener?.('pointermove', move)
    const stop = render.game.system('update', Order.update.camera, 'render:parallax', (dt) => this.update(dt))
    this.remove = () => {
      globalThis.removeEventListener?.('pointermove', move)
      stop()
    }
    this.update(0)
  }

  /** Height of the screen in meters at a distance. */
  screenAt(depth: number): number {
    return 2 * depth * Math.tan((this.options.fov * Math.PI) / 360)
  }

  dispose() {
    this.remove()
    this.group.removeFromParent()
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    for (const m of this.paper) m.dispose()
  }

  private update(dt: number) {
    this.time += dt
    const { sway, idle } = this.options
    this.at.x = damp(this.at.x, this.pointer.x, 3, dt)
    this.at.y = damp(this.at.y, this.pointer.y, 3, dt)
    const t = this.time
    const x = sway[0] * (this.at.x + Math.sin(t * 0.21) * idle)
    const y = sway[1] * (this.at.y + Math.sin(t * 0.29 + 1) * idle * 0.7)
    const v = this.render.view
    v.position.set(x, y, 0)
    // Turn back a little, so the middle of the picture stays in the middle.
    v.quaternion.setFromEuler(euler.set(-y / 900, x / 900, 0))
    for (const m of this.moving) m.o.position.x = ((((m.start + m.speed * t + m.span / 2) % m.span) + m.span) % m.span) - m.span / 2
  }

  private build(l: ParallaxLayer, i: number): THREE.Object3D {
    const h = this.screenAt(l.depth)
    const width = h * this.options.aspect * 1.12 + this.options.sway[0] * 4
    const seed = l.seed ?? i * 7 + 3
    const rng = new Rng(seed * 977 + 5)
    const env = this.render.environment
    const haze = l.haze ?? 1 - Math.exp(-l.depth / 3800)
    const y = (l.base - 0.5) * h
    const x = (l.x ?? 0) * h * (16 / 9)
    const holder = new THREE.Group()
    holder.position.set(x, y, -l.depth)

    if (l.kind === 'mist') {
      const plane = new THREE.PlaneGeometry(width, h * l.height * 2)
      const mesh = new THREE.Mesh(plane, this.keep(mistPaper(env, l.amount ?? 0.7, haze, l.drift ?? 0.4, seed, width / (h * l.height * 2))))
      mesh.renderOrder = i
      mesh.frustumCulled = false
      holder.position.x = 0
      holder.add(mesh)
      return holder
    }

    const c = new Cutout()
    const lights = new Cutout()
    const below = -h * (l.base + 0.25)
    const tall = l.height * h
    let snow = 0
    let craggy = 0
    if (l.kind === 'ridge') {
      const line = ridgeLine({ width, height: tall, seed, peaks: l.peaks, roughness: l.roughness })
      c.ridge(line, below)
      if (l.grass) c.grass(rng, line, Math.round(l.grass * 3600), h * 0.05)
      snow = l.snow ?? 0
      craggy = clamp((l.roughness ?? 0.5) * 1.6, 0, 1)
    } else if (l.kind === 'forest') {
      const line = ridgeLine({ width, height: tall, seed, peaks: 3, roughness: 0.12 })
      c.ridge(line, below)
      const count = Math.round((l.count ?? 70) * (width / (h * (16 / 9))))
      const size = (l.tree ?? 0.12) * h
      const gap = ((l.clearing ?? 0) * h * (16 / 9)) / 2
      for (let k = 0; k < count; k++) {
        const at = ((k + rng.float()) / count - 0.5) * width
        const near = gap > 0 ? clamp((Math.abs(at + x) - gap) / (gap * 0.9), 0, 1) : 1
        if (near <= 0) continue
        c.pine(rng, at, outlineAt(line, at) - size * 0.03, size * lerp(0.55, 1.1, rng.float()) * lerp(0.45, 1, near))
      }
    } else if (l.kind === 'castle') {
      this.castle(c, lights, rng, tall, l.towers ?? 7, below, seed)
      craggy = 1
    } else if (l.kind === 'tree') c.tree(rng, 0, 0, tall, l.lean ?? 0, l.leaves ?? 1)
    else if (l.kind === 'figure') c.figure(lights, 0, 0, tall, l.facing ?? 1, clamp(env.wind.speed / 9, 0.2, 1))
    else if (l.kind === 'birds') {
      const n = l.count ?? 14
      for (let k = 0; k < n; k++) {
        const a = hash01(seed, k) * 2 - 1
        c.bird(a * tall * 2.4, (hash01(seed, k, 1) - 0.5) * tall + Math.abs(a) * tall * 0.4, tall * lerp(0.13, 0.24, hash01(seed, k, 2)), k)
      }
    } else {
      const shape = new THREE.Shape(l.points.map(([px, py]) => new THREE.Vector2(px * h, py * h)))
      const g = new THREE.ShapeGeometry(shape)
      const p = g.attributes.position
      for (let k = 0; k < p.count; k++) c.point(p.getX(k), p.getY(k), { edge: h })
      const idx = g.index as THREE.BufferAttribute
      for (let k = 0; k < idx.count; k += 3) c.triangle(idx.getX(k), idx.getX(k + 1), idx.getX(k + 2))
      g.dispose()
    }

    const body = new THREE.Mesh(
      c.build(),
      this.keep(
        paper(env, {
          color: l.color ?? '#26343a',
          haze,
          mist: l.mist ?? 0.5,
          unit: h,
          tall: Math.max(tall, h * 0.05),
          snow,
          craggy,
          shade: lerp(0.35, 1, clamp(l.depth / 1200, 0, 1)),
          seed,
        }),
      ),
    )
    body.frustumCulled = false
    holder.add(body)
    if (lights.triangles > 0) {
      const glow = new THREE.Mesh(
        lights.build(),
        this.keep(lamp((l as { lights?: string }).lights ?? '#ffb45e', haze, l.kind === 'castle' ? 5 : 9)),
      )
      glow.position.z = l.depth * 0.0005
      glow.frustumCulled = false
      holder.add(glow)
    }
    if (l.drift) {
      const span = width * 1.4
      this.moving.push({ o: holder, speed: (l.drift * h * (16 / 9)) / 60, span, start: x })
    }
    return holder
  }

  private castle(c: Cutout, lights: Cutout, rng: Rng, tall: number, towers: number, below: number, seed: number) {
    // A crag, steeper on one side, with towers that get lower toward the edges.
    const crag = ridgeLine({ width: tall * 3, height: tall * 0.5, seed: seed + 3, peaks: 2, roughness: 0.55, points: 260 })
    for (let i = 0; i < crag.y.length; i++) {
      const u = (i / (crag.y.length - 1)) * 2 - 1
      const mesa = clamp(1.35 - Math.abs(u + 0.08) * 1.5, 0, 1)
      crag.y[i] = lerp(crag.y[i] * 0.55, tall * 0.44, mesa * mesa * (3 - 2 * mesa)) + (crag.y[i] / (tall * 0.5) - 0.5) * tall * 0.05
      const out = clamp((Math.abs(u) - 0.55) / 0.45, 0, 1)
      crag.y[i] += (below - crag.y[i]) * out * out
    }
    for (let i = 0; i < crag.y.length; i++) crag.peakY[i] = Math.max(crag.y[i], tall * 0.5)
    c.ridge(crag, below)
    const spots = Array.from({ length: towers }, (_, i) => ((i + 0.5) / towers - 0.5) * tall * 0.98 + (rng.float() - 0.5) * tall * 0.05)
    // Walls first, so towers stand in front of them.
    for (let i = 0; i < towers - 1; i++) {
      const top = tall * lerp(0.47, 0.54, rng.float())
      const p = (px: number, py: number) => c.point(px, py, { edge: py === top ? 0 : tall * 0.1, rise: 0.2 })
      c.quad(p(spots[i], tall * 0.2), p(spots[i + 1], tall * 0.2), p(spots[i + 1], top), p(spots[i], top))
    }
    const order = spots.map((_, i) => i).sort((a, b) => Math.abs(spots[b]) - Math.abs(spots[a]))
    for (const i of order) {
      const mid = 1 - Math.abs(spots[i]) / (tall * 0.52)
      const w = tall * lerp(0.05, 0.1, clamp(mid + (rng.float() - 0.5) * 0.4, 0, 1))
      const ground = tall * 0.4
      const height = tall * lerp(0.1, 0.4, clamp(mid * mid + (rng.float() - 0.4) * 0.22, 0, 1))
      c.tower(rng, lights, spots[i], ground, w, height, rng.float() < 0.82 ? w * lerp(1.3, 2.2, rng.float()) : 0)
    }
  }

  private keep<M extends THREE.Material>(m: M): M {
    this.paper.push(m)
    return m
  }
}

const euler = new THREE.Euler()

interface Paper {
  color: string
  haze: number
  mist: number
  unit: number
  tall: number
  snow: number
  craggy: number
  /** Near layers sit in the shade of whatever is behind the camera. */
  shade: number
  seed: number
}

/** Sky color behind a layer, warmer where the sun or moon stands low behind it. */
const airBehind = (env: Environment, dir: N): N => {
  const u = env.u
  const low = normalize(vec3(dir.x, max(dir.y, 0.03), dir.z))
  return skyLight(env, low).add(u.keyColor.mul(henyey(dot(dir, u.keyDir), 0.78)).mul(0.02))
}

/** What the cut-outs are made of: rock faces, rim light against the sun, mist at the foot, and air in front. */
function paper(env: Environment, p: Paper): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })
  m.name = 'parallax'
  m.fog = false
  const u = env.u
  const c = new THREE.Color(p.color)
  const motion = attribute('motion', 'vec2')
  m.positionNode = Fn(() => {
    const at = positionLocal
    const gust = noiseAt(vec2(at.x.div(p.unit * 1.7).sub(u.time.mul(0.11)), float(p.seed * 0.137)), 0).x
    const beat = u.time.mul(2.1).add(at.x.div(p.unit).mul(9)).add(at.y.div(p.unit).mul(5))
    const push = motion.x.mul(sin(beat).mul(0.35).add(gust.mul(2.2))).mul(u.wind.z.div(5).min(2.5))
    // Birds: the wing fold is in the whole part and the phase in the rest.
    const wing = motion.y
      .mul(
        sin(
          u.time
            .mul(7)
            .add(fract(motion.y.mul(1e4)).mul(6.3))
            .add(at.x.mul(3).div(p.unit)),
        ),
      )
      .mul(p.tall * 0.06)
    return at.add(vec3(push, wing, 0))
  })()
  m.colorNode = Fn(() => {
    const at = positionLocal.xy
    const edge = attribute('edge', 'float')
    const facet = attribute('facet', 'vec2')
    const dir = normalize(positionWorld.sub(cameraPosition))
    const q = at.div(p.unit)
    const n1 = noiseAt(q.mul(0.7).add(p.seed * 0.31))
    const n2 = noiseAt(q.mul(2.9).add(p.seed * 0.17))
    const base = vec3(c.r, c.g, c.b)

    // Split each summit into a lit and a shaded face along a broken line running down from it.
    const down = facet.y.div(p.tall).max(0)
    const zig = noiseAt(vec2(down.mul(0.55), float(p.seed * 0.093)))
      .x.sub(0.5)
      .mul(1.5)
      .add(
        noiseAt(vec2(down.mul(2.4), float(p.seed * 0.057)))
          .y.sub(0.5)
          .mul(0.5),
      )
    const across = facet.x.div(p.tall).add(zig.mul(down.add(0.05)))
    const gully = n1.x.sub(0.5).mul(2.4).add(n2.y.sub(0.5).mul(1.5))
    const face = smoothstep(-0.05, 0.05, across.add(gully.mul(0.06)))
      .mul(2)
      .sub(1)
    const rock = normalize(vec3(face.mul(0.72).add(gully.mul(0.55)), float(0.42).add(n2.x.sub(0.5).mul(0.5)), 0.55))
    const normal = normalize(mix(attribute('normal', 'vec3'), rock, p.craggy))

    const cap = p.tall * (1 - p.snow * 0.8)
    const snowy =
      p.snow > 0
        ? smoothstep(
            -0.05,
            0.05,
            at.y
              .div(p.tall)
              .sub(cap / p.tall)
              .add(gully.mul(0.09))
              .add(face.abs().mul(0.02)),
          ).mul(smoothstep(0.1, 0.5, normal.y.add(n2.x.mul(0.3))))
        : float(0)
    const albedo = mix(base.mul(n2.x.mul(0.5).add(0.75)), vec3(0.82, 0.88, 0.97), snowy)

    const sun = saturate(dot(normal, u.keyDir)).mul(0.85)
    // The side we see is lit by the sky behind us, which at sunset is the cool, dim half.
    const behind = skyLight(env, normalize(vec3(dir.x.negate(), 0.3, dir.z.negate()))).mul(0.62)
    const above = u.ambient.mul(0.14).mul(saturate(normal.y.mul(1.4)))
    const lit = albedo.mul(behind.add(above).mul(p.shade).add(u.keyColor.mul(sun).div(Math.PI)))
    // Light creeps around the edges of anything that stands against the sun.
    const toward = pow(saturate(dot(dir, u.keyDir)), 14)
    const rim = smoothstep(p.unit * 0.0045, 0, edge)
      .mul(toward)
      .mul(saturate(normal.y.mul(0.9).add(0.25)))
    const glow = u.keyColor.mul(rim).mul(0.2)

    const air = airBehind(env, dir)
    const mist = smoothstep(p.tall * 0.62, p.tall * -0.35, at.y.add(n1.y.sub(0.5).mul(p.tall * 0.8))).mul(p.mist)
    const cover = float(1).sub(mist.oneMinus().mul(1 - p.haze))
    return mix(lit.add(glow), air, saturate(cover))
  })()
  return m
}

/** Lit windows and lanterns. Bright enough to bloom, with a slow flicker. */
function lamp(color: string, haze: number, power: number): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide })
  m.name = 'parallax lights'
  m.fog = false
  const c = new THREE.Color(color)
  const strength = attribute('edge', 'float')
  const gain = uniform(power * (1 - haze * 0.6))
  const glow = vec3(c.r, c.g, c.b).mul(strength).mul(gain)
  m.colorNode = glow
  ;(m as any).emissiveNode = glow
  return m
}

/** A bank of mist that slides along and slowly changes shape. */
function mistPaper(env: Environment, amount: number, haze: number, drift: number, seed: number, stretch: number): THREE.Material {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  m.name = 'parallax mist'
  m.fog = false
  const u = env.u
  m.colorNode = Fn(() => {
    const dir = normalize(positionWorld.sub(cameraPosition))
    const p = vec2(uv().x.mul(stretch * 0.13), uv().y.mul(0.42)).add(seed * 0.213)
    const slide = u.time.mul(drift / 60)
    const warp = noiseAt(p.mul(0.8).add(vec2(slide.mul(-0.6), u.time.mul(0.0016)))).xy.sub(0.5)
    const body = noiseAt(p.sub(vec2(slide, 0)).add(warp.mul(0.35)))
      .x.mul(0.62)
      .add(
        noiseAt(
          p
            .mul(2.3)
            .sub(vec2(slide.mul(1.7), u.time.mul(-0.002)))
            .add(warp.mul(0.5)),
        ).y.mul(0.38),
      )
    const up = uv().y
    // Thick at the bottom with a billowing top, and gone before the edge of the sheet.
    const top = smoothstep(0.98, 0.3, up.add(body.sub(0.5).mul(-1.15)))
    const foot = smoothstep(0, 0.22, up)
    const a = top
      .mul(foot)
      .mul(smoothstep(0.18, 0.72, body.add(float(1).sub(up).mul(0.35))))
      .mul(amount)
    const curl = body
      .sub(
        noiseAt(
          p
            .sub(vec2(slide, 0))
            .add(warp.mul(0.35))
            .add(vec2(u.keyDir.x.mul(-0.03), -0.03)),
        ).x,
      )
      .mul(1.6)
    const air = airBehind(env, dir)
    const lit = air.mul(curl.add(1.02)).add(u.keyColor.mul(pow(saturate(dot(dir, u.keyDir)), 9)).mul(0.05))
    return vec4(mix(lit, air, haze * 0.5), a)
  })()
  return m
}
