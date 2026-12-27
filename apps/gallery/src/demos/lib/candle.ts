import { ellipsoid, limb, type Sdf, scut, smin } from '@gf/anim/model/sdf'
import { Rng } from '@gf/core'
import { SurfaceMaterial } from '@gf/render'
import { attribute, exp, mix, positionLocal, smoothstep, uniform, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { carve } from './carve.ts'
import { color } from './props.ts'

/** How bright candles are for the time of day. 1 suits dusk; around 0.25 suits night, when the camera is more sensitive. */
export const candlelight = uniform(1)

let shared: {
  wax: SurfaceMaterial
  fire: THREE.Material
  wick: THREE.Material
  flame: THREE.BufferGeometry
  stem: THREE.BufferGeometry
} | null = null

function parts() {
  if (shared) return shared
  const wax = new SurfaceMaterial({
    color: '#e9d3a6',
    roughness: 0.42,
    traits: { scatter: vec3(0.95, 0.62, 0.34), scatterDepth: 0.03, rim: 0.3 },
  })
  // Light from the flame soaks into the top of the candle.
  wax.emissiveNode = color('#ff9a3c')
    .mul(exp(attribute('deep', 'float').negate()))
    .mul(candlelight.mul(0.62))
  const fire = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })
  const glow = mix(color('#ff7a1c'), color('#ffe9b0'), smoothstep(0, 0.6, positionLocal.y.div(0.075).add(0.5))).mul(candlelight.mul(5))
  fire.colorNode = glow
  ;(fire as any).emissiveNode = glow
  const flame = new THREE.LatheGeometry(
    Array.from({ length: 15 }, (_, i) => {
      const t = i / 14
      return new THREE.Vector2(0.0125 * Math.sin(Math.PI * t ** 0.62) * (1 - t * 0.35), (t - 0.5) * 0.075)
    }),
    18,
  )
  shared = {
    wax,
    fire,
    flame,
    wick: new SurfaceMaterial({ color: '#1a1210', roughness: 1 }),
    stem: new THREE.CylinderGeometry(0.0025, 0.0025, 0.03, 6),
  }
  return shared
}

const molds = new Map<string, THREE.BufferGeometry>()

/** A wax candle that has burned for a while. The same numbers share one mesh. */
export function candle(height: number, radius: number, seed: number): THREE.Group {
  const { wax, fire, wick, flame, stem } = parts()
  const key = `${height}|${radius}|${seed}`
  const geo = molds.get(key) ?? mold(height, radius, seed)
  molds.set(key, geo)
  const body = new THREE.Mesh(geo, wax)
  body.castShadow = body.receiveShadow = true
  const top = new THREE.Mesh(flame, fire)
  top.position.y = height * 0.9 + 0.042
  const w = new THREE.Mesh(stem, wick)
  w.position.y = height * 0.9
  return new THREE.Group().add(body, top, w)
}

function mold(height: number, radius: number, seed: number): THREE.BufferGeometry {
  const rng = new Rng(seed)
  const drips = Array.from({ length: 9 }, () => ({
    a: rng.range(0, Math.PI * 2),
    l: rng.range(0.15, 0.75) * height,
    r: rng.range(0.1, 0.18) * radius,
  }))
  const f: Sdf = (x, y, z) => {
    const r = Math.hypot(x, z)
    let d = Math.max(r - radius * (1 + 0.05 * Math.sin(y * 40 + seed)), y - height + 0.35 * r * Math.sin(Math.atan2(z, x) + seed), -y)
    d = scut(d, Math.hypot(r, (y - height) * 1.4) - radius * 0.78, radius * 0.25)
    for (const k of drips) {
      const x0 = Math.cos(k.a) * radius
      const z0 = Math.sin(k.a) * radius
      d = smin(
        d,
        limb([x0 * 0.98, height * 0.98, z0 * 0.98], k.r, [x0 * 1.03, height - k.l, z0 * 1.03], k.r * 1.35)(x, y, z),
        radius * 0.16,
      )
    }
    return smin(d, ellipsoid(0, 0, 0, radius * 1.7, 0.012, radius * 1.6)(x, y, z), 0.02)
  }
  const geo = carve(f, [radius * 2, height * 1.12, radius * 2], radius / 7)
  const p = geo.attributes.position
  return geo.setAttribute(
    'deep',
    new THREE.BufferAttribute(
      Float32Array.from({ length: p.count }, (_, i) => (height - p.getY(i)) / (radius * 1.25)),
      1,
    ),
  )
}
