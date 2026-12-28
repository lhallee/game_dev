import { physicsModule } from '@gf/physics'
import { type Environment, noiseAt, SurfaceMaterial } from '@gf/render'
import { materialColor, mix, normalWorld, positionWorld, smoothstep, vec3 } from '@gf/render/tsl'
import type { Weather } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { at, stage } from './lib/fx-stage.ts'
import { place, traveler } from './lib/props.ts'

interface Sky extends Partial<Weather> {
  hour: number
  wind: number
  gust?: number
  cover?: number
  /** How dark the clouds are. */
  heavy?: number
  fog?: number
  haze?: string
  wet?: number
  white?: number
  bias?: number
  light?: string
  grass?: string
  dry?: string
}

const skies: Record<string, Sky> = {
  rain: { hour: 19.2, wind: 4, cover: 0.95, heavy: 1.8, fog: 0.0022, wet: 1, rain: 0.6, mist: 0.35, bias: 0.4 },
  storm: { hour: 19.4, wind: 13, gust: 0.8, cover: 1, heavy: 2, fog: 0.004, wet: 1, rain: 1, storm: 1, mist: 0.2, bias: 0.4 },
  snow: { hour: 17.85, wind: 1.6, cover: 0.9, heavy: 1.3, fog: 0.005, white: 0.95, snow: 0.7 },
  blizzard: { hour: 17.4, wind: 16, gust: 0.8, cover: 1, heavy: 1.7, fog: 0.026, haze: '#aebbd0', white: 1, snow: 1 },
  mist: { hour: 6.2, wind: 0.8, cover: 0.3, fog: 0.011, haze: '#c9d2dc', wet: 0.5, mist: 1 },
  autumn: { hour: 17.6, wind: 7, gust: 0.8, cover: 0.45, leaves: 1, dust: 0.3, grass: '#5e5a34', dry: '#7d6238' },
  petals: { hour: 7.6, wind: 3.4, cover: 0.3, petals: 1, dust: 0.35, grass: '#5f8a48' },
  fireflies: { hour: 21.2, wind: 0.8, cover: 0.2, fireflies: 1, mist: 0.6, bias: 0.3 },
  embers: {
    hour: 18.05,
    wind: 5,
    gust: 0.7,
    cover: 1,
    heavy: 1.6,
    embers: 1,
    ash: 0.7,
    dust: 0.2,
    light: '#ff9a6a',
    haze: '#5b2a1c',
    fog: 0.004,
    grass: '#3f3a33',
    dry: '#5a4a3a',
  },
  sandstorm: {
    hour: 15.4,
    wind: 17,
    gust: 0.8,
    cover: 0.2,
    dust: 1,
    fog: 0.013,
    haze: '#c79a5e',
    light: '#ffd9a8',
    grass: '#b08d57',
    dry: '#c9a669',
  },
}

/** Lay snow on whatever faces up. Terrain and plants from `@gf/procgen` do this by themselves. */
function snowed(root: THREE.Object3D, amount: number, env: Environment) {
  const done = new Set<THREE.Material>()
  const patchy = noiseAt(positionWorld.xz.add(env.u.originTile.xz).div(5)).x.sub(0.5).mul(0.5)
  const cover = smoothstep(0.2, 0.5, normalWorld.y.add(patchy)).mul(amount)
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material
    if (!(m instanceof SurfaceMaterial) || done.has(m)) return
    done.add(m)
    m.colorNode = mix((m.colorNode ?? materialColor) as any, vec3(0.74, 0.8, 0.9), cover)
  })
}

/** Four posts and a plank roof, open on all sides. Rain should land on it, and not under it. */
function shelter(snow: number, env: Environment) {
  const g = new THREE.Group()
  const wood = new SurfaceMaterial({ color: '#5b4632', roughness: 0.85, traits: { rim: 0.6 } })
  const dark = new SurfaceMaterial({ color: '#3d3026', roughness: 0.9, traits: { rim: 0.6 } })
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, tilt = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    mesh.position.set(x, y, z)
    mesh.rotation.z = tilt
    mesh.castShadow = mesh.receiveShadow = true
    g.add(mesh)
  }
  for (const x of [-1.5, 1.5]) for (const z of [-1.2, 1.2]) box(0.14, 2.5, 0.14, x, 1.25, z, wood)
  for (const z of [-1.2, 1.2]) box(3.3, 0.13, 0.13, 0, 2.5, z, wood)
  const slope = 0.5
  const planks = [wood.clone(), dark.clone()]
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const d = 0.16 + i * 0.345
      box(
        0.4,
        0.045,
        3.5 + (i % 2) * 0.1,
        side * d * Math.cos(slope),
        3.42 - d * Math.sin(slope) + 0.02 * (i % 2),
        0,
        planks[(i + 1) % 2],
        -side * slope,
      )
    }
  }
  box(0.16, 0.12, 3.7, 0, 3.46, 0, planks[0])
  if (snow > 0) for (const m of planks) snowed(new THREE.Mesh(undefined, m), snow, env)
  box(1.3, 0.08, 0.42, 0.7, 0.46, -0.75, wood)
  for (const x of [0.2, 1.2]) box(0.1, 0.44, 0.36, x, 0.22, -0.75, dark)
  // A lantern on the front beam.
  const glass = new SurfaceMaterial({ color: '#ffb35c', emissive: '#ffa040', emissiveIntensity: 3.2, roughness: 0.4 })
  box(0.17, 0.24, 0.17, 0.85, 2.12, 1.2, glass)
  box(0.23, 0.05, 0.23, 0.85, 2.27, 1.2, dark)
  box(0.23, 0.04, 0.23, 0.85, 1.98, 1.2, dark)
  return g
}

/** Extra URL parameter: `sky`, one of the names above. */
export default demo({
  title: 'Weather',
  about:
    'Rain, storms, snow, blizzards, mist, leaves, fireflies, embers, and sandstorms. All of it follows the wind and the camera, and lands on roofs instead of falling through them.',
  techniques: ['particle-systems', 'procedural-wind'],
  shotAt: 4,
  async setup(ctx) {
    const { game, render, look } = ctx
    const query = new URLSearchParams(location.search)
    const name = query.get('sky') ?? 'rain'
    const s = skies[name]
    if (!s) throw new Error(`No sky named "${name}". Try: ${Object.keys(skies).join(', ')}`)
    await game.use(physicsModule())
    const env = render.environment
    env.wind.direction.set(0.85, 0.35)
    env.wind.speed = s.wind
    env.wind.gust = s.gust ?? 0.5
    env.clouds.cover = s.cover ?? 0.4
    env.clouds.density = s.heavy ?? 1
    if (s.fog) env.fog.density = s.fog
    if (s.haze) {
      env.fog.color.set(s.haze)
      env.fog.tint = 0.75
    }
    if (s.light) {
      env.lightTint.set(s.light)
      env.skyTint.set(s.light)
    }
    env.setWeather({ wetness: s.wet ?? 0, snow: s.white ?? 0 })
    const vfx = await stage(ctx, { hour: s.hour, bias: s.bias ?? 0, figure: false, grass: s.grass, dry: s.dry })
    const physics = game.service('physics')
    physics.addStatic({ kind: 'box', half: [200, 1, 200] }, at(0, -1, 0))
    const turn = 0.45
    if (s.white) snowed(render.root, s.white, env)
    render.add(place(shelter(s.white ?? 0, env), 0, 0, -1, 1, turn))
    // The effects' own light, so that rain and snow catch it as they pass the lantern.
    const lantern = at(0.85, 2.05, 1.35)
      .applyAxisAngle(at(0, 1, 0), turn)
      .add(at(0, 0, -1))
    vfx
      .spawn({ at: lantern, seconds: Number.POSITIVE_INFINITY, palette: 'light' })
      .light({ bright: s.white ? 0.55 : 0.9, reach: 9, flicker: 0.12 })
    for (const side of [-1, 1]) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, -side * 0.5, 'YXZ'))
      const p = at(side * 0.92, 2.95, 0)
        .applyAxisAngle(at(0, 1, 0), turn)
        .add(at(0, 0, -1))
      physics.addStatic({ kind: 'box', half: [1.08, 0.05, 1.75] }, p, q)
    }
    render.add(place(traveler(), -0.35, 0, -0.6, 1, 2.7))
    look([-1.2, 1.55, 7.6], [0.5, 1.95, -2], 52)
    vfx.weather.set(s, 0)

    if (query.has('shot')) return
    const bar = document.createElement('nav')
    bar.style.cssText = 'position:fixed;left:16px;bottom:16px;display:flex;gap:6px;flex-wrap:wrap;font:600 13px system-ui'
    for (const id of Object.keys(skies)) {
      const a = document.createElement('a')
      const q = new URLSearchParams(location.search)
      q.set('sky', id)
      a.href = `?${q}`
      a.textContent = id
      a.style.cssText = `padding:6px 12px;border-radius:99px;text-decoration:none;color:#fff;background:${id === name ? '#c8622d' : '#000a'}`
      bar.append(a)
    }
    document.getElementById('ui')?.append(bar)
  },
})
