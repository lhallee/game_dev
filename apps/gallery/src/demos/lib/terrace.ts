/** Marble and metal set pieces for pages about light and reflections. */
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  abs,
  float,
  floor,
  fract,
  max,
  mix,
  mod,
  type N,
  normalLocal,
  positionLocal,
  positionWorld,
  smoothstep,
  vec2,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { color } from './props.ts'

/** Color of veined stone at a flat position in meters. */
export function marble(at: N, light: N, dark: N, scale = 1): N {
  const p = at.mul(scale)
  const bend = noiseAt(p.div(5.3)).xy.sub(0.5).mul(1.9)
  const line = (q: N, width: number) => smoothstep(float(width), 0, abs(noiseAt(q).x.sub(0.5)))
  const veins = line(p.div(7.1).add(bend.mul(0.24)), 0.035)
    .mul(0.8)
    .add(line(p.div(2.9).add(bend.mul(0.31)).add(0.37), 0.02).mul(0.45))
  const cloud = noiseAt(p.div(3.7).add(bend.mul(0.1))).y
  return mix(light.mul(cloud.mul(0.22).add(0.86)), dark, veins.mul(0.7).clamp(0, 1))
}

export interface FloorOptions {
  size: number
  tile?: number
  light?: string
  dark?: string
  roughness?: number
}

/** Polished tiles in two kinds of marble, with slightly worn joints. */
export function marbleFloor(o: FloorOptions): THREE.Mesh<THREE.BufferGeometry, SurfaceMaterial> {
  const tile = o.tile ?? 1.2
  const m = new SurfaceMaterial({ traits: { rim: 0 } })
  const at = positionWorld.xz.div(tile)
  const cell = floor(at)
  const odd = mod(cell.x.add(cell.y), 2)
  const f = abs(fract(at).sub(0.5))
  const joint = smoothstep(0.488, 0.497, max(f.x, f.y))
  const shift = cell.mul(vec2(3.7, 5.1))
  const pale = marble(positionWorld.xz.add(shift), color(o.light ?? '#e9e0d2'), color('#8d8378'))
  const deep = marble(positionWorld.xz.sub(shift), color(o.dark ?? '#22343d'), color('#8fa0a0'), 1.3)
  m.colorNode = mix(mix(pale, deep, odd), color('#5c5145'), joint.mul(0.8))
  const wear = noiseAt(positionWorld.xz.div(4.1)).z
  m.roughnessNode = float(o.roughness ?? 0.14)
    .add(wear.mul(0.12))
    .add(joint.mul(0.5))
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.size, o.size).rotateX(-Math.PI / 2), m)
  mesh.receiveShadow = true
  return mesh
}

export const metal = (c: string, roughness: number) => new SurfaceMaterial({ color: c, metalness: 1, roughness, traits: { rim: 0 } })

let stone: SurfaceMaterial | null = null
/** Carved stone with soft wear. */
export function carved(): SurfaceMaterial {
  if (stone) return stone
  stone = new SurfaceMaterial({ roughness: 0.5, traits: { rim: 0.3 } })
  const at = positionWorld.xz.add(positionWorld.y.mul(0.8))
  stone.colorNode = marble(at, color('#ece3d4'), color('#a4988a'), 1.4).mul(smoothstep(-1.2, 0.7, normalLocal.y).mul(0.25).add(0.8))
  return stone
}

const solid = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m)
  o.position.set(x, y, z)
  o.castShadow = o.receiveShadow = true
  return o
}

const profile = (points: [number, number][], segments = 40) =>
  new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(points.length * 6), segments)

/** A turned stone pedestal. Its top is at `height`. */
export function pedestal(height: number, radius: number, material: THREE.Material = carved()): THREE.Group {
  const g = new THREE.Group()
  g.add(
    solid(new THREE.CylinderGeometry(radius * 1.3, radius * 1.38, height * 0.09, 48), material, 0, height * 0.045),
    solid(new THREE.TorusGeometry(radius * 1.12, height * 0.045, 14, 48).rotateX(Math.PI / 2), material, 0, height * 0.125),
    solid(
      profile([
        [radius * 1.02, height * 0.14],
        [radius * 0.82, height * 0.24],
        [radius * 0.76, height * 0.5],
        [radius * 0.8, height * 0.78],
        [radius * 1.04, height * 0.89],
      ]),
      material,
    ),
    solid(new THREE.CylinderGeometry(radius * 1.24, radius * 1.1, height * 0.1, 48), material, 0, height * 0.95),
  )
  return g
}

/** A stone railing `length` meters long, centered on the origin and running along X. */
export function balustrade(length: number, posts: number): THREE.Group {
  const g = new THREE.Group()
  const m = carved()
  const turned = profile([
    [0.085, 0],
    [0.1, 0.05],
    [0.055, 0.12],
    [0.105, 0.26],
    [0.06, 0.48],
    [0.048, 0.6],
    [0.09, 0.66],
    [0.08, 0.7],
  ])
  const count = Math.round(length / 0.34)
  const rails = new THREE.InstancedMesh(turned, m, count)
  rails.castShadow = rails.receiveShadow = true
  const o = new THREE.Object3D()
  for (let i = 0; i < count; i++) {
    o.position.set((i / (count - 1) - 0.5) * (length - 0.4), 0.16, 0)
    o.updateMatrix()
    rails.setMatrixAt(i, o.matrix)
  }
  g.add(rails, solid(new THREE.BoxGeometry(length, 0.16, 0.34), m, 0, 0.08), solid(new THREE.BoxGeometry(length, 0.13, 0.38), m, 0, 0.92))
  for (let i = 0; i < posts; i++) {
    const x = (i / Math.max(1, posts - 1) - 0.5) * length
    g.add(solid(new THREE.BoxGeometry(0.46, 1.04, 0.46), m, x, 0.52), solid(new THREE.BoxGeometry(0.58, 0.1, 0.58), m, x, 1.07))
  }
  return g
}

/** An armillary sphere: nested brass rings around a small world. Returns the parts that turn. */
export function armillary(radius: number): { group: THREE.Group; rings: THREE.Object3D[] } {
  const group = new THREE.Group()
  const brass = metal('#d9a04a', 0.2)
  const dark = metal('#8a5a30', 0.34)
  const world = new SurfaceMaterial({ roughness: 0.16, traits: { rim: 0.4 } })
  const n = noiseAt(
    positionLocal.xz
      .mul(1.3 / radius)
      .add(positionLocal.y.mul(0.9 / radius))
      .div(3),
  )
  world.colorNode = mix(color('#15486e'), color('#4f8f5a'), smoothstep(0.5, 0.56, n.x.mul(0.7).add(n.y.mul(0.3))))
  const band = (r: number, width: number, thick: number, m: THREE.Material) => {
    const shape = new THREE.LatheGeometry(
      [
        [r - thick, -width],
        [r, -width],
        [r + thick, -width * 0.6],
        [r + thick, width * 0.6],
        [r, width],
        [r - thick, width],
        [r - thick, -width],
      ].map(([a, b]) => new THREE.Vector2(a, b)),
      120,
    )
    return solid(shape, m)
  }
  const outer = new THREE.Group()
  const meridian = band(radius, radius * 0.05, radius * 0.022, brass)
  meridian.rotation.x = Math.PI / 2
  const horizon = band(radius * 1.07, radius * 0.085, radius * 0.018, dark)
  outer.add(meridian)
  const inner = new THREE.Group()
  const equator = band(radius * 0.9, radius * 0.045, radius * 0.016, brass)
  const ecliptic = band(radius * 0.86, radius * 0.1, radius * 0.012, brass)
  ecliptic.rotation.x = 0.41
  inner.add(equator, ecliptic)
  for (const y of [0.52, -0.52]) {
    const tropic = band(radius * 0.76, radius * 0.022, radius * 0.012, brass)
    tropic.position.y = radius * y
    inner.add(tropic)
  }
  for (const a of [0, Math.PI / 2]) {
    const c = band(radius * 0.93, radius * 0.022, radius * 0.012, brass)
    c.rotation.set(Math.PI / 2, 0, a)
    inner.add(c)
  }
  inner.add(solid(new THREE.SphereGeometry(radius * 0.3, 48, 32), world))
  inner.add(solid(new THREE.CylinderGeometry(radius * 0.014, radius * 0.014, radius * 2.35, 12), brass))
  const tip = solid(new THREE.ConeGeometry(radius * 0.06, radius * 0.2, 20), brass, 0, radius * 1.24)
  inner.add(tip)
  const tilt = new THREE.Group()
  tilt.rotation.z = -0.42
  tilt.add(outer, inner)
  group.add(horizon, tilt)
  // Four curved arms carry the horizon ring.
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4
    const at = (r: number, y: number) => new THREE.Vector3(Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius)
    const curve = new THREE.CatmullRomCurve3([at(1.07, -0.02), at(1.06, -0.45), at(0.74, -0.98), at(0.2, -1.26), at(0.05, -1.5)])
    group.add(solid(new THREE.TubeGeometry(curve, 40, radius * 0.026, 10), dark))
  }
  group.add(
    solid(
      profile([
        [0.32, -1.86],
        [0.3, -1.8],
        [0.12, -1.72],
        [0.08, -1.62],
        [0.15, -1.52],
        [0.05, -1.44],
      ]).scale(radius, radius, radius),
      brass,
    ),
  )
  return { group, rings: [inner, outer] }
}
