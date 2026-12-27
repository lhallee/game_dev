import { Order, smoothstep as ramp } from '@gf/core'
import { defineSurface, makeModel, procgenModule, props, type SurfaceKit, type V2 } from '@gf/procgen'
import { SurfaceMaterial } from '@gf/render'
import {
  abs,
  atan,
  float,
  floor,
  length,
  max,
  mix,
  mod,
  type N,
  normalView,
  positionGeometry,
  smoothstep,
  texture,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { color, land, rolling } from './lib/props.ts'
import { showroom } from './lib/showroom.ts'
import { pool } from './lib/water.ts'

const q = new URLSearchParams(location.search)
const { PI } = Math

/** Meters per repeat of the floor. One compass star fills it. */
const SIZE = 8
const [GLOSS, SATIN, MATTE] = [0.09, 0.3, 0.62]

/** A star of pointed rays. Each ray is polished on one side of its spine and brushed on the other, so it looks cut in relief. */
function star(p: N, rays: number, reach: number, width: number, turn: number, under: N): N {
  const step = (2 * PI) / rays
  const angle = mod(atan(p.y, p.x).add(turn + step / 2 + PI * 4), step).sub(step / 2)
  const r = length(p)
  const [along, across] = [r.mul(angle.cos()), r.mul(angle.sin())]
  // Widest a quarter of the way out.
  const half = max(
    float(0),
    along.div(reach * 0.25).min(
      float(reach)
        .sub(along)
        .div(reach * 0.75),
    ),
  ).mul(width)
  const inside = smoothstep(-0.008, 0.008, half.sub(abs(across)))
  const line = smoothstep(0.022, 0.012, abs(half.sub(abs(across)))).mul(smoothstep(reach + 0.05, reach, along))
  const side = mix(float(GLOSS), float(MATTE), smoothstep(-0.006, 0.006, across))
  return mix(mix(under, side, inside), float(0.85), line)
}

/** A flat ring between two radii. */
const ring = (r: N, from: number, to: number) => smoothstep(from - 0.008, from + 0.008, r).mul(smoothstep(to + 0.008, to - 0.008, r))

defineSurface({
  name: 'gallery-inlay',
  size: SIZE,
  relief: 0.0005,
  recipe: (k: SurfaceKit) => {
    const p = k.uv.sub(0.5).mul(SIZE)
    const r = length(p)
    // Square flags in the background, some duller than others.
    const flag = floor(k.uv.mul(8))
    let rough: N = k.random(flag.x, flag.y, 3).x.mul(0.14).add(SATIN)
    const joint = abs(k.uv.mul(8).fract().sub(0.5))
    rough = mix(rough, float(0.9), smoothstep(0.488, 0.494, max(joint.x, joint.y)))
    // A disc under the star, and a small star where four repeats meet.
    rough = mix(rough, float(MATTE), smoothstep(3.7, 3.68, r))
    rough = mix(rough, float(GLOSS), ring(r, 3.42, 3.6))
    const petals = abs(atan(p.y, p.x).mul(16).sin())
    rough = mix(rough, float(GLOSS), ring(r, 2.96, 3.34).mul(smoothstep(0.03, -0.03, abs(r.sub(3.15)).div(0.17).sub(petals.sqrt()))))
    rough = star(p, 16, 2.85, 0.13, PI / 16, rough)
    rough = star(p, 8, 2.9, 0.26, PI / 8, rough)
    rough = star(p, 8, 3.4, 0.36, 0, rough)
    rough = mix(rough, float(GLOSS), smoothstep(0.4, 0.385, r))
    rough = mix(rough, float(MATTE), ring(r, 0.24, 0.31))
    const c = k.uv.sub(k.uv.add(0.5).floor()).mul(SIZE)
    rough = mix(rough, float(MATTE), smoothstep(1.32, 1.3, length(c)))
    rough = mix(rough, float(GLOSS), ring(length(c), 1.14, 1.22))
    rough = star(c, 8, 1.1, 0.16, 0, rough)
    // Years of feet: dull tracks, scratches, and smears in every direction.
    const tread = k.noise(5, { octaves: 4, seed: 7 })
    const smear = k.noise([9, 60], { octaves: 3, seed: 11 })
    const scratch = k.scatter({
      freq: 14,
      layers: 4,
      seed: 21,
      scale: [0.5, 1],
      shape: (v: N, id: N) =>
        smoothstep(0.012, 0, abs(v.x))
          .mul(smoothstep(0.5, 0.2, abs(v.y)))
          .mul(id.x),
    })
    rough = rough.add(tread.sub(0.5).mul(0.3)).add(smear.sub(0.5).mul(0.12)).add(scratch.mask.mul(0.28))
    return { height: float(0.5), color: k.hex('#808080'), roughness: rough.clamp(0.05, 1) }
  },
})

export default demo({
  title: 'Roughness maps',
  about:
    'The floor is one flat plane of one color. So is every ball. A roughness map decides where the light stays sharp and where it scatters, and that alone draws the stars, the scratches, and the finish of each ball. Add &flat=1 to turn the maps off.',
  techniques: ['roughness-maps'],
  shotAt: 0.5,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule({ resolution: render.quality.name === 'low' ? 512 : 1024 }))
    const surfaces = game.service('surfaces')
    const { put } = showroom(ctx)
    const { environment: env } = render
    const flat = q.has('flat')
    const maps = surfaces.get('gallery-inlay')

    const floorMaterial = new SurfaceMaterial({ traits: { rim: 0 } })
    floorMaterial.colorNode = color('#2c2420')
    floorMaterial.roughnessNode = flat ? float(0.35) : texture(maps.orm, positionGeometry.xz.div(SIZE)).g
    const [wide, near, far] = [24, 11, -17]
    const slab = new THREE.PlaneGeometry(wide, near - far).rotateX(-PI / 2).translate(0, 0, (near + far) / 2)
    const ground = new THREE.Mesh(slab, floorMaterial)
    ground.receiveShadow = true
    render.add(ground)

    // Five balls of the same gold, from a mirror to chalk. Each wears the floor's star.
    const shape = new THREE.SphereGeometry(0.74, 96, 64)
    const finishes = [0.03, 0.2, 0.4, 0.62, 0.9]
    const drum: V2[] = [
      [0.6, 0],
      [0.6, 0.12],
      [0.5, 0.17],
      [0.46, 0.22],
      [0.43, 0.6],
      [0.47, 0.66],
      [0.56, 0.7],
      [0.56, 0.8],
      [0.3, 0.8],
      [0.26, 0.76],
    ]
    const stand = makeModel((b) => b.use({ surface: 'marble', tint: '#e9dfd2' }).lathe(drum, { segments: 48, crease: 32 }), {
      seed: 1,
      collide: 'none',
      lods: false,
    })
    finishes.forEach((finish, i) => {
      const x = (i - 2) * 2.35
      const z = -3.6 - (2 - Math.abs(i - 2)) * 0.75
      const m = new SurfaceMaterial({ metalness: 1, traits: { rim: 0 } })
      m.colorNode = vec4(color('#e9b154'), 1)
      m.normalNode = normalView
      const print = texture(
        maps.orm,
        positionGeometry.xy
          .div(1.36)
          .mul(3.75 / 4)
          .add(0.5),
      ).g
      m.roughnessNode = flat ? float(finish) : float(finish).add(print.sub(SATIN).mul(0.5)).clamp(0.03, 1)
      const ball = new THREE.Mesh(shape, m)
      ball.position.set(x, 0.78 + 0.72, z)
      ball.castShadow = ball.receiveShadow = true
      render.add(ball)
      put(stand, x, z, { lods: false })
    })

    // --- a terrace over the sea ---
    const rail = makeModel(
      (b) => {
        b.use({ surface: 'marble', tint: '#efe4d4', bevel: 0.015 })
        const post = (x: number, z: number) => {
          b.box([0.5, 1.12, 0.5], { from: 'base', at: [x, 0, z] })
          b.box([0.6, 0.1, 0.6], { from: 'base', at: [x, 1.12, z] })
          b.ball(0.19, { at: [x, 1.38, z], segments: 20 })
        }
        const baluster: V2[] = [
          [0.085, 0.16],
          [0.085, 0.22],
          [0.05, 0.26],
          [0.098, 0.44],
          [0.05, 0.7],
          [0.075, 0.76],
          [0.075, 0.84],
        ]
        const run = (from: V2, to: V2) => {
          const [dx, dz] = [to[0] - from[0], to[1] - from[1]]
          const l = Math.hypot(dx, dz)
          const turn = Math.atan2(-dz, dx)
          const mid: V2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]
          b.box([l, 0.16, 0.34], { from: 'base', at: [mid[0], 0, mid[1]], turn })
          b.box([l, 0.15, 0.36], { from: 'base', at: [mid[0], 0.84, mid[1]], turn })
          const n = Math.round(l / 0.34)
          for (let i = 1; i < n; i++) b.lathe(baluster, { at: [from[0] + (dx * i) / n, 0, from[1] + (dz * i) / n], segments: 12 })
        }
        const w = wide / 2 - 0.3
        const posts: V2[] = [...[-1, -0.5, 0, 0.5, 1].map((k): V2 => [k * w, far + 0.3])]
        for (let i = 0; i + 1 < posts.length; i++) run(posts[i], posts[i + 1])
        for (const [x, z] of posts) post(x, z)
      },
      { seed: 2, collide: 'none', lods: false },
    )
    put(rail, 0, 0, { lods: false })
    for (const s of [-1, 1])
      for (let i = 0; i < 4; i++) {
        const c = props.make('column', { variant: 'whole', seed: 4 + i, wear: 0.1, scale: 1.7 })
        put(c, s * 7.4, 3.2 - i * 5.4, { yaw: i, lods: false })
      }
    pool(render, { y: -14, size: 6000, tint: '#1d3f4a', roughness: 0.12, ripple: 6, height: 0.12, mirror: false })
    // Hills on both sides, and open water wherever the low sun goes.
    const coast = (x: number, z: number) =>
      ramp(500, 1500, Math.hypot(x, z)) * ramp(0.3, 0.75, Math.abs(x / (z || 1) - 0.2)) * (150 + rolling(x, z, 420, 3) * 190) - 30
    render.add(land({ size: 5200, segments: 220, height: coast, grass: '#5b6b4a', dry: '#7f7a55', rock: '#74686a' }))

    // The sun swings slowly from side to side, and the shine sweeps across the floor.
    const aim = (t: number) => env.sunDirection.set(-0.2 + Math.sin(t * 0.22) * 0.24, 0.135, -1).normalize()
    aim(0)
    env.clouds.cover = 0.3
    env.fog.density = 0.00018
    env.fog.dust = 0.0012
    env.exposureBias = -0.35
    env.rebuildSky()
    game.system('update', Order.update.world, 'gallery:sun', () => void aim(game.time.elapsed))
    look([0, 2.35, 6.4], [0, 0.95, -3.6], 44)
  },
})
