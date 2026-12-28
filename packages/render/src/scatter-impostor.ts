import * as THREE from 'three/webgpu'
import type { Environment } from './environment.ts'
import { lightThroughLeaves } from './leaf-light.ts'
import { SurfaceMaterial } from './materials/surface.ts'
import type { ScatterPart } from './scatter.ts'
import { type InstanceContext, instanceInfo, instanceTint, type PlaceVertex, placeMesh } from './scatter-place.ts'
import type { RenderService } from './service.ts'
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  cross,
  diffuseColor,
  Fn,
  float,
  floor,
  luminance,
  max,
  mix,
  mrt,
  type N,
  normalWorld,
  positionGeometry,
  positionWorld,
  smoothstep,
  texture,
  uniform,
  uniformTexture,
  uv,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from './tsl.ts'
import { pastWind, windAt } from './wind.ts'

/** Views per side of a model's photo sheet. */
const FRAMES = 6
/** Photo sheets per side of a page. */
const SLOTS = 3
const PAGE = 2048
/** Pixels per side of one view, with room left so a sheet is a whole number of pixels. */
const FRAME = Math.floor(PAGE / (SLOTS * FRAMES))
const SHEET = FRAME * FRAMES
/** Views are drawn this much larger, then averaged down. The cost of a picture grows with its square. */
const SUPER = 2
/** Share of a view kept empty around the model. */
const MARGIN = 1.06

export interface ImpostorSubject {
  /** What to photograph. Usually a middle level of detail. */
  parts: ScatterPart[]
  /** Middle of the model at scale 1. */
  center: [number, number, number]
  /** Half its width and half its height. */
  half: [number, number]
  /** Meters its top leans at 10 m/s, and how fast it rocks in radians per second. */
  sway?: number
  rock?: number
  /** How much light comes through it from behind, 0..1. */
  glow?: number
}

/**
 * Where view (x, y) of a photo sheet looks from. The sheet unfolds the upper
 * half of the sky: straight down in the middle, the horizon around the edge.
 */
export function impostorDirection(x: number, y: number, out = new THREE.Vector3()): THREE.Vector3 {
  const u = (x / (FRAMES - 1)) * 2 - 1
  const v = (y / (FRAMES - 1)) * 2 - 1
  const px = (u + v) / 2
  const pz = (u - v) / 2
  return out.set(px, 1 - Math.abs(px) - Math.abs(pz), pz).normalize()
}

/** The point on the sheet, in views, that looks from a direction. The reverse of `impostorDirection`. */
export function impostorCell(d: THREE.Vector3): [number, number] {
  const y = Math.max(0, d.y)
  const k = Math.abs(d.x) + y + Math.abs(d.z)
  const px = d.x / k
  const pz = d.z / k
  return [((px + pz) * 0.5 + 0.5) * (FRAMES - 1), ((px - pz) * 0.5 + 0.5) * (FRAMES - 1)]
}

interface Page {
  target: THREE.RenderTarget
  /** Handed to every mesh that draws from it. */
  data: { impostor: { colors: THREE.Texture; normals: THREE.Texture } }
  used: number
}

/** Two triangles that know which picture they show. */
function picture(about: Record<'gfSheet' | 'gfShape' | 'gfMotion', number[]>) {
  const g = new THREE.PlaneGeometry(2, 2)
  g.deleteAttribute('uv')
  for (const [name, v] of Object.entries(about)) g.setAttribute(name, new THREE.Float32BufferAttribute([...v, ...v, ...v, ...v], 4))
  return g
}

/**
 * Turns models into flat pictures that are relit every frame, for the far
 * distance. Each model is photographed from 36 directions into a shared page
 * of color and surface direction. A tree becomes two triangles and still
 * catches the sun, takes on snow, leans in the wind, and turns as you pass.
 *
 *   const baker = new ImpostorBaker(render)
 *   lods.push({ parts: [baker.bake({ parts: lods[1].parts, center, half: [4, 9] })], until: 1200 })
 */
export class ImpostorBaker {
  private readonly render: RenderService
  private readonly pages: Page[] = []
  /** One for every picture on every page, so a hundred kinds of tree cost one shader. */
  private material: THREE.Material | null = null
  private readonly scene = new THREE.Scene()
  /** One camera for each view, all exposed at once. */
  private readonly rig = cameraRig()
  private studio: THREE.RenderTarget | null = null
  private shrink: THREE.QuadMesh | null = null
  private readonly singles = new Map<THREE.Material, THREE.Material>()
  private readonly thin = uniform(0).onObjectUpdate(({ object }: any) => object.userData.thin ?? 0)
  private readonly outputs = mrt({
    output: vec4(diffuseColor.rgb, 1),
    normal: vec4(normalWorld.mul(0.5).add(0.5), this.thin),
  })

  constructor(render: RenderService) {
    this.render = render
  }

  /** How many models have been photographed. */
  get count() {
    return this.pages.reduce((n, p) => n + p.used, 0)
  }

  /** Photograph a model now, and return a part to use as its last level of detail. */
  bake(s: ImpostorSubject): ScatterPart {
    let page = this.pages[this.pages.length - 1]
    if (!page || page.used >= SLOTS * SLOTS) this.pages.push((page = this.addPage()))
    const slot = page.used++
    const reach = Math.hypot(...s.half) * MARGIN
    this.shoot(s, reach, page, slot)
    this.material ??= impostorMaterial(this.render.environment, page.target)
    return {
      geometry: picture({
        gfSheet: [((slot % SLOTS) * SHEET) / PAGE, (Math.floor(slot / SLOTS) * SHEET) / PAGE, FRAME / PAGE, reach],
        gfShape: [s.center[1], ...s.half, s.glow ?? 0],
        gfMotion: [s.sway ?? 0, s.rock ?? 1, s.center[0], s.center[2]],
      }),
      material: this.material,
      data: page.data,
    }
  }

  dispose() {
    for (const p of this.pages) p.target.dispose()
    this.material?.dispose()
    this.studio?.dispose()
    for (const m of this.singles.values()) m.dispose()
  }

  private addPage(): Page {
    const target = makeTarget(PAGE, true)
    const [colors, normals] = target.textures
    return { target, data: { impostor: { colors, normals } }, used: 0 }
  }

  private shoot(s: ImpostorSubject, reach: number, page: Page, slot: number) {
    const { renderer, environment } = this.render
    this.studio ??= makeTarget(FRAME * SUPER * FRAMES, false)
    this.shrink ??= shrinkPass(this.studio)
    const { scene, rig, studio, shrink } = this
    for (const p of s.parts) {
      let m = this.singles.get(p.material)
      if (!m) this.singles.set(p.material, (m = placeMesh(p.material)))
      const mesh = new THREE.Mesh(p.geometry, m)
      Object.assign(mesh.userData, p.data)
      mesh.userData.thin = (p.material as THREE.Material).side === THREE.DoubleSide ? 1 : 0
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    aim(rig, new THREE.Vector3(...s.center), reach)

    // Still air and no weather: the picture gets both when it's drawn.
    const { wind, snow, wetness } = environment.u
    const was = { wind: wind.value.z, snow: snow.value, wetness: wetness.value }
    wind.value.z = snow.value = wetness.value = 0
    const state = THREE.RendererUtils.resetRendererState(renderer, undefined as any)
    renderer.setMRT(this.outputs)
    renderer.setClearColor(0x000000, 0)
    renderer.autoClear = false
    renderer.setRenderTarget(studio)
    renderer.clear()
    renderer.render(scene, rig)
    renderer.setMRT(null)
    const px = (slot % SLOTS) * SHEET
    const py = Math.floor(slot / SLOTS) * SHEET
    page.target.scissorTest = true
    page.target.viewport.set(px, py, SHEET, SHEET)
    page.target.scissor.set(px, py, SHEET, SHEET)
    renderer.setRenderTarget(page.target)
    shrink.render(renderer)
    THREE.RendererUtils.restoreRendererState(renderer, state)
    wind.value.z = was.wind
    snow.value = was.snow
    wetness.value = was.wetness
    scene.clear()
  }
}

function cameraRig(): THREE.ArrayCamera {
  const big = FRAME * SUPER
  const views = Array.from({ length: FRAMES * FRAMES }, (_, i) => {
    // An array camera only asks for a projection, a place, and a viewport. Straight lines of sight are fine.
    const c = new THREE.OrthographicCamera() as THREE.OrthographicCamera & { viewport: THREE.Vector4 }
    c.viewport = new THREE.Vector4((i % FRAMES) * big, Math.floor(i / FRAMES) * big, big, big)
    return c
  })
  const rig = new THREE.ArrayCamera(views as unknown as THREE.PerspectiveCamera[])
  rig.matrixAutoUpdate = false
  return rig
}

/** Point every camera at a model that reaches this many meters from its middle. */
function aim(rig: THREE.ArrayCamera, center: THREE.Vector3, reach: number) {
  // Far enough that cards which turn to face the viewer all turn the same way.
  const away = reach * 30
  const views = rig.cameras as unknown as THREE.OrthographicCamera[]
  views.forEach((c, i) => {
    c.left = c.bottom = -reach
    c.right = c.top = reach
    c.near = away - reach * 1.2
    c.far = away + reach * 1.2
    c.updateProjectionMatrix()
    c.position.copy(center).addScaledVector(impostorDirection(i % FRAMES, Math.floor(i / FRAMES)), away)
    c.lookAt(center)
    c.updateMatrixWorld()
  })
}

function makeTarget(size: number, mips: boolean) {
  const t = new THREE.RenderTarget(size, size, {
    count: 2,
    depthBuffer: !mips,
    generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.NearestFilter,
    magFilter: mips ? THREE.LinearFilter : THREE.NearestFilter,
    anisotropy: 1,
  })
  t.textures[0].name = 'output'
  t.textures[1].name = 'normal'
  t.textures[0].generateMipmaps = t.textures[1].generateMipmaps = mips
  return t
}

/** Averages the big pictures down, so thin branches fade instead of breaking up. Colors come out scaled by coverage. */
function shrinkPass(from: THREE.RenderTarget) {
  const m = new THREE.NodeMaterial() as any
  m.name = 'impostor shrink'
  m.depthTest = m.depthWrite = false
  const average = (t: THREE.Texture, other: THREE.Texture | null) =>
    Fn(() => {
      const step = 1 / from.width
      const sum = vec4(0).toVar()
      for (let y = 0; y < SUPER; y++)
        for (let x = 0; x < SUPER; x++) {
          const at = uv().add(vec2((x - (SUPER - 1) / 2) * step, (y - (SUPER - 1) / 2) * step))
          const c = texture(t, at).level(0)
          sum.addAssign(other ? c.mul(texture(other, at).level(0).a) : c)
        }
      return sum.div(SUPER * SUPER)
    })()
  m.outputNode = mrt({ output: average(from.textures[0], null), normal: average(from.textures[1], from.textures[0]) })
  return new THREE.QuadMesh(m)
}

const corner: N = varyingProperty('vec3', 'gfImpostorBlend')
const at0: N = varyingProperty('vec4', 'gfImpostorAt0')
const at1: N = varyingProperty('vec4', 'gfImpostorAt1')
const facing: N = varyingProperty('vec4', 'gfImpostorFacing')

/** Draws every picture. A mesh brings its page in `userData.impostor`, and the vertices bring their place on it. */
function impostorMaterial(env: Environment, any: THREE.RenderTarget): THREE.Material {
  // The page given here only says what kind of texture to expect.
  const page = (key: 'colors' | 'normals', t: THREE.Texture): N =>
    uniformTexture(t).onObjectUpdate(({ object }: any) => object.userData.impostor[key])
  const colors = page('colors', any.textures[0])
  const normals = page('normals', any.textures[1])

  const place: PlaceVertex = (i: InstanceContext) => {
    const sheet = attribute('gfSheet', 'vec4').toVar()
    const shape = attribute('gfShape', 'vec4').toVar()
    const motion = attribute('gfMotion', 'vec4').toVar()
    const ax = i.turn(vec3(1, 0, 0)).toVar()
    const ay = i.turn(vec3(0, 1, 0)).toVar()
    const az = i.turn(vec3(0, 0, 1)).toVar()
    const middle = ax.mul(motion.z).add(ay.mul(shape.x)).add(az.mul(motion.w)).mul(i.scale).toVar()
    // Everything about the picture is worked out in the model's own axes.
    const view = cameraPosition.sub(i.root.add(middle)).normalize().toVar()
    const v = vec3(view.dot(ax), max(view.dot(ay), 0.002), view.dot(az))
      .normalize()
      .toVar()
    const right = vec3(v.z, 0, v.x.negate()).normalize().toVar()
    const up = cross(v, right).toVar()
    // Just big enough for the model seen from this height.
    const flat = v.xz.length()
    const w = shape.y
    const h = shape.z.mul(flat).add(shape.y.mul(v.y))
    const p = right
      .mul(positionGeometry.x.mul(w))
      .add(up.mul(positionGeometry.y.mul(h)))
      .toVar()

    // The three nearest views and how much each counts.
    const k = v.x.abs().add(v.y).add(v.z.abs())
    const e = vec2(v.x.add(v.z), v.x.sub(v.z))
      .div(k)
      .mul(0.5)
      .add(0.5)
      .mul(FRAMES - 1)
      .toVar()
    const cell = floor(e)
      .clamp(0, FRAMES - 2)
      .toVar()
    const f = e.sub(cell).toVar()
    const across = f.x.greaterThan(f.y)
    const second = cell.add(across.select(vec2(1, 0), vec2(0, 1))).toVar()
    const third = cell.add(1).toVar()
    const weights = vec3(max(f.x, f.y).oneMinus(), f.x.sub(f.y).abs(), f.x.min(f.y))
    corner.assign(weights)

    const seenAt = (c: N) => {
      const g = c
        .div(FRAMES - 1)
        .mul(2)
        .sub(1)
      const px = g.x.add(g.y).mul(0.5)
      const pz = g.x.sub(g.y).mul(0.5)
      const d = vec3(px, px.abs().add(pz.abs()).oneMinus(), pz).normalize().toVar()
      // Slide along the line of sight onto that view's picture plane.
      const q = p.sub(v.mul(p.dot(d).div(max(v.dot(d), 0.2)))).toVar()
      const r = vec3(d.z, 0, d.x.negate()).normalize().toVar()
      const uvw = vec2(q.dot(r), q.dot(cross(d, r)).negate())
        .div(sheet.w)
        .mul(0.5)
        .add(0.5)
      return sheet.xy.add(c.add(uvw.clamp(0.004, 0.996)).mul(sheet.z))
    }
    at0.assign(vec4(seenAt(cell), seenAt(second)))
    at1.assign(vec4(seenAt(third), shape.w, 0))
    facing.assign(vec4(ax.x, ax.z, az.x, az.z))

    // The whole picture leans from the ground, like the trunk it stands for.
    const wind = windAt(env, i.root, i.before).toVar()
    const t = i.before ? pastWind(env).time : env.u.time
    const local = shape.x
      .add(p.y)
      .div(max(shape.x.add(shape.z), 0.01))
      .clamp(0, 1)
    const lean = wind.xy
      .mul(0.1)
      .mul(motion.x)
      .mul(local.mul(local))
      .mul(t.mul(motion.y).add(i.seed.mul(6.28)).sin().mul(0.3).add(0.7))
    const world = ax.mul(p.x).add(ay.mul(p.y)).add(az.mul(p.z)).mul(i.scale)
    return { position: middle.add(world).add(vec3(lean.x, 0, lean.y).mul(i.scale)), normal: view }
  }

  // Lean on the nearest view, so the blend between two of them is short.
  const w = corner.mul(corner).mul(corner).toVar()
  const share = w.div(w.x.add(w.y).add(w.z)).toVar()
  const blend = (t: N) => t.sample(at0.xy).mul(share.x).add(t.sample(at0.zw).mul(share.y)).add(t.sample(at1.xy).mul(share.z))
  const c = blend(colors).toVar()
  const n = blend(normals).toVar()
  const cover = c.a
  const inv = max(cover, 0.02).reciprocal()
  const albedo = c.rgb.mul(inv).toVar()
  const nm = n.xyz.mul(inv).mul(2).sub(1).toVar()
  const leafy = n.w.mul(inv).clamp(0, 1).toVar()
  const world = vec3(nm.x.mul(facing.x).add(nm.z.mul(facing.z)), nm.y, nm.x.mul(facing.y).add(nm.z.mul(facing.w)))
    .normalize()
    .toVar()

  const seed = instanceInfo.z
  const value = luminance(albedo)
  // Bare twigs let no light through.
  const bare = at1.z.lessThan(0.01).select(1, 0)
  // No two trees of a kind are quite the same green.
  const warm = seed.mul(7.31).fract().sub(0.5).mul(bare.mul(-0.6).add(1))
  let color: N = albedo.mul(vec3(warm.mul(0.22).add(1), float(1).add(warm.mul(0.06)), warm.mul(-0.2).add(1)))
  const burnt = smoothstep(0.05, 0.6, instanceTint.w)
  color = mix(color, vec3(0.018, 0.016, 0.016), burnt)
  // Twigs hold less of it than leaves do.
  const fall = mix(env.u.snow, smoothstep(0.3, 1, env.u.snow).mul(0.8), bare).toVar()
  const snow = smoothstep(mix(1.05, 0.1, fall), mix(1.3, 0.35, fall), world.y.mul(0.62).add(smoothstep(0.02, 0.3, value).mul(0.42)))
    .mul(smoothstep(0, 0.1, fall))
    .toVar()
  color = mix(color, vec3(0.74, 0.79, 0.86), snow)
    .mul(instanceTint.rgb)
    .toVar()

  // A picture doesn't know its depth, so take the crown for a ball: light that enters behind it crosses most in the middle.
  const wrap = 0.4
  const facesSun = world.dot(env.u.keyDir).toVar()
  const reaches = facesSun.min(0).mul(4).exp().mul(at1.z.sqrt().mul(1.1)).mul(leafy).mul(snow.oneMinus()).mul(burnt.oneMinus())

  const m = new SurfaceMaterial({
    roughness: 0.85,
    alphaTest: 0.4,
    traits: { rim: 0, wrap, translucency: lightThroughLeaves(color, facesSun, reaches, wrap) },
  }) as any
  m.name = 'impostor'
  // Averaging eats away at small shapes; hand some of it back so far trees don't go thin.
  const detail = at0.xy.mul(PAGE).fwidth().length().max(1).log2()
  m.colorNode = vec4(color, cover.mul(detail.mul(0.28).add(1)).mul(leafy.mul(burnt).mul(0.8).oneMinus()))
  m.normalNode = cameraViewMatrix.mul(vec4(world, 0)).xyz.normalize()
  m.specularIntensityNode = float(0.2)
  m.receivedShadowPositionNode = positionWorld.add(env.u.keyDir.mul(2))
  m.userData.place = place
  return m
}
