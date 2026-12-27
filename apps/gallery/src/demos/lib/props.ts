/** Stand-in scenery made from primitives, so pages about light have something worth lighting. */
import { clamp, hash01, lerp, smoothstep } from '@gf/core'
import { noiseAt, noiseAtCpu, SurfaceMaterial } from '@gf/render'
import { attribute, mix, type N, positionWorld, smoothstep as smoothNode, vec3 } from '@gf/render/tsl'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'

export const color = (c: THREE.ColorRepresentation): N => {
  const k = new THREE.Color(c)
  return vec3(k.r, k.g, k.b)
}

/** Smooth random height, about -1..1. `scale` is the width of a hill in meters. */
export function rolling(x: number, z: number, scale: number, seed = 0): number {
  const s = scale * 4
  const a = noiseAtCpu(x / s + seed * 0.173, z / s + seed * 0.291, 0) - 0.5
  const b = noiseAtCpu(x / s / 0.37 + seed * 0.61, z / s / 0.37 + seed * 0.13, 1) - 0.5
  return a * 3.2 + b * 0.8
}

export interface LandOptions {
  size: number
  segments?: number
  height: (x: number, z: number) => number
  /** Colors for flat ground, its variation, and steep faces. */
  grass?: string
  dry?: string
  rock?: string
  roughness?: number
}

/** A patch of land shaped by a height function. */
export function land(o: LandOptions): THREE.Mesh {
  const n = o.segments ?? 160
  // Pack vertices toward the middle, where the camera is.
  const g = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i)
    const v = p.getZ(i)
    const x = (Math.sign(u) * Math.abs(u) ** 1.7 * o.size) / 2
    const z = (Math.sign(v) * Math.abs(v) ** 1.7 * o.size) / 2
    p.setXYZ(i, x, o.height(x, z), z)
  }
  g.computeVertexNormals()
  const slope = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) slope[i] = 1 - g.attributes.normal.getY(i)
  g.setAttribute('slope', new THREE.BufferAttribute(slope, 1))
  const m = new SurfaceMaterial({ roughness: o.roughness ?? 0.95, traits: { rim: 0, wrap: 0.15 } })
  const at = positionWorld.xz
  const broad = noiseAt(at.div(90)).x
  const fine = noiseAt(at.div(9)).y
  const blades = noiseAt(at.div(1.7)).x
  const field = mix(color(o.grass ?? '#5f8a3c'), color(o.dry ?? '#a8a04e'), smoothNode(0.38, 0.68, broad.mul(0.7).add(fine.mul(0.3))))
  const stone = mix(color(o.rock ?? '#7d766c'), color(o.rock ?? '#7d766c').mul(0.6), fine)
  m.colorNode = mix(
    field.mul(blades.mul(0.5).add(0.75)),
    stone,
    smoothNode(0.16, 0.3, attribute('slope', 'float').add(fine.sub(0.5).mul(0.12))),
  )
  const mesh = new THREE.Mesh(g, m)
  mesh.receiveShadow = true
  mesh.castShadow = true
  return mesh
}

const lumpy = (shape: THREE.BufferGeometry, amount: number, scale: number, seed: number) => {
  shape.deleteAttribute('uv')
  shape.deleteAttribute('normal')
  // Share corners, so the surface shades smoothly.
  const g = mergeVertices(shape, 1e-4)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const n =
      noiseAtCpu(v.x * scale + seed * 0.37, v.y * scale + v.z * scale * 0.7 + seed * 0.11, 0) +
      noiseAtCpu(v.z * scale * 2.1 + seed, v.x * scale * 2.1 - v.y * scale * 1.3, 1) * 0.5 -
      0.75
    v.multiplyScalar(1 + n * amount)
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}

/** Shared by every rock of a color, so scenes stay cheap. */
export const stoneMaterial = (base: string, moss?: string) => {
  const m = new SurfaceMaterial({ roughness: 0.92, traits: { rim: 0.35 } })
  const n = noiseAt(positionWorld.xz.add(positionWorld.y.mul(0.7)).div(2.6))
  let c = color(base).mul(n.x.mul(0.7).add(0.62)).mul(n.z.mul(0.35).add(0.8))
  if (moss) c = mix(c, color(moss), smoothNode(0.35, 0.85, attribute('normal', 'vec3').y.add(n.y.sub(0.5))))
  m.colorNode = c
  return m
}

export function rock(size: number, seed: number, material: THREE.Material): THREE.Mesh {
  const g = lumpy(new THREE.IcosahedronGeometry(size, 5), 1.05, 0.21 / size, seed)
  g.scale(1, 0.78, 1 + hash01(seed, 3) * 0.4)
  const m = new THREE.Mesh(g, material)
  m.rotation.y = hash01(seed, 9) * 6.28
  m.castShadow = m.receiveShadow = true
  return m
}

const LEAF = new Map<string, SurfaceMaterial>()
const leaf = (c: string, lit: string) => {
  const key = c + lit
  let m = LEAF.get(key)
  if (!m) {
    m = new SurfaceMaterial({ roughness: 0.9, side: THREE.DoubleSide, traits: { rim: 0.4, wrap: 0.35, translucency: color(lit).mul(0.5) } })
    const n = noiseAt(positionWorld.xz.add(positionWorld.y).div(3.1))
    m.colorNode = mix(color(c), color(lit), attribute('tone', 'float').mul(0.75).add(n.x.sub(0.5).mul(0.6)).clamp(0, 1))
    LEAF.set(key, m)
  }
  return m
}
const bark = new SurfaceMaterial({ color: '#5a463a', roughness: 0.95, traits: { rim: 0.2 } })

const tone = (g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => number) => {
  const p = g.attributes.position
  const a = new Float32Array(p.count)
  for (let i = 0; i < p.count; i++) a[i] = fn(p.getX(i), p.getY(i), p.getZ(i))
  g.setAttribute('tone', new THREE.BufferAttribute(a, 1))
  return g
}

/** A conifer with drooping, ragged tiers. */
export function pine(height: number, seed: number, dark = '#23402f', light = '#5d8a4e'): THREE.Group {
  const group = new THREE.Group()
  const pos: number[] = []
  const nor: number[] = []
  const shade: number[] = []
  const index: number[] = []
  const r = (i: number, k: number) => hash01(i, k, seed)
  const TIERS = 19
  const SEGMENTS = 5
  let id = 0
  for (let t = 0; t < TIERS; t++) {
    const k = t / (TIERS - 1)
    const y = height * (0.15 + 0.83 * k ** 0.82)
    const reach = height * lerp(0.24, 0.035, k ** 0.9) * lerp(0.84, 1.12, r(t, 1))
    const boughs = Math.round(lerp(13, 5, k))
    for (let b = 0; b < boughs; b++, id++) {
      const a = ((b + r(id, 2) * 0.6) / boughs) * Math.PI * 2 + t * 2.4
      const long = reach * lerp(0.74, 1.12, r(id, 3))
      const wide = long * 0.34
      // Every tier hangs down over the one below it.
      const droop = Math.max(long * lerp(0.4, 0.6, r(id, 4)), height * 0.065)
      const [cx, cz] = [Math.cos(a), Math.sin(a)]
      const first = pos.length / 3
      // Each bough is a folded blade: high along the middle, hanging at the ragged edges.
      for (let i = 0; i <= SEGMENTS; i++) {
        const s = i / SEGMENTS
        const w = wide * Math.sin(Math.PI * Math.min(1, s * 0.9 + 0.1)) ** 0.65 * (i % 2 ? 1.12 : 0.66) * (i === SEGMENTS ? 0 : 1)
        const h = long * (0.16 * s + 0.1 * s ** 5) - droop * s ** 1.7
        for (const side of [-1, 0, 1]) {
          const out = s * long - Math.abs(side) * long * 0.05
          const across = side * w
          pos.push(cx * out - cz * across, y + h - Math.abs(side) * w * 0.5, cz * out + cx * across)
          // Mostly the direction of the whole tree, so the light wraps around it instead of flickering on every blade.
          const n = [cx * 0.75 - cz * side * 0.5, 0.62 - s * 0.12, cz * 0.75 + cx * side * 0.5]
          const l = Math.hypot(n[0], n[1], n[2])
          nor.push(n[0] / l, n[1] / l, n[2] / l)
          shade.push(clamp(s * 0.8 - Math.abs(side) * 0.12 + k * 0.18 + (r(id, 5) - 0.5) * 0.22, 0, 1))
        }
        if (i === SEGMENTS) break
        const v = first + i * 3
        for (const c of [v, v + 1]) index.push(c, c + 1, c + 3, c + 1, c + 4, c + 3)
      }
    }
  }
  // A dark core hides the far side.
  const core = new THREE.ConeGeometry(height * 0.085, height * 0.8, 10, 1, true).translate(0, height * 0.53, 0)
  const base = pos.length / 3
  const cp = core.attributes.position
  for (let i = 0; i < cp.count; i++) {
    pos.push(cp.getX(i), cp.getY(i), cp.getZ(i))
    nor.push(core.attributes.normal.getX(i), core.attributes.normal.getY(i), core.attributes.normal.getZ(i))
    shade.push(0)
  }
  for (const i of (core.index as THREE.BufferAttribute).array) index.push(base + i)
  const crown = new THREE.BufferGeometry()
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  crown.setAttribute('tone', new THREE.Float32BufferAttribute(shade, 1))
  crown.setIndex(index)
  const leaves = new THREE.Mesh(crown, leaf(dark, light))
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(height * 0.008, height * 0.026, height * 0.7, 9).translate(0, height * 0.35, 0), bark)
  group.add(leaves, trunk)
  for (const m of [leaves, trunk]) m.castShadow = m.receiveShadow = true
  group.rotation.y = hash01(seed, 4) * 6.28
  group.rotation.z = (hash01(seed, 5) - 0.5) * 0.05
  return group
}

/** A round-crowned tree built from overlapping leafy masses. */
export function oak(height: number, seed: number, dark = '#2f5a30', light = '#93b552'): THREE.Group {
  const group = new THREE.Group()
  const blobs: THREE.BufferGeometry[] = []
  const spread = height * 0.34
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4 + hash01(i, 1, seed)
    const k = Math.sqrt((i + 0.5) / 13)
    const r = height * lerp(0.23, 0.13, k)
    const y = height * (0.66 + (1 - k * k) * 0.22) + (hash01(i, 2, seed) - 0.5) * height * 0.12
    const g = lumpy(new THREE.IcosahedronGeometry(r, 4), 0.9, 1.1 / r / 3, seed + i)
    g.translate(Math.cos(a) * spread * k, y, Math.sin(a) * spread * k)
    blobs.push(g)
  }
  const crown = mergeGeometries(blobs) as THREE.BufferGeometry
  // Aim normals away from the middle, so the crown shades as one mass.
  const p = crown.attributes.position
  const nm = crown.attributes.normal
  const v = new THREE.Vector3()
  const out = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    out.set(p.getX(i), (p.getY(i) - height * 0.62) * 1.3, p.getZ(i)).normalize()
    v.fromBufferAttribute(nm, i).lerp(out, 0.55).normalize()
    nm.setXYZ(i, v.x, v.y, v.z)
  }
  tone(crown, (_x, y) => smoothstep(height * 0.5, height * 0.98, y))
  const leaves = new THREE.Mesh(crown, leaf(dark, light))
  group.add(leaves)
  const limbs: THREE.BufferGeometry[] = []
  const limb = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number) => {
    const len = from.distanceTo(to)
    const g = new THREE.CylinderGeometry(r1, r0, len, 8).translate(0, len / 2, 0)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()))
    g.translate(from.x, from.y, from.z)
    limbs.push(g)
  }
  const fork = new THREE.Vector3((hash01(seed, 6) - 0.5) * height * 0.08, height * 0.4, 0)
  limb(new THREE.Vector3(), fork, height * 0.045, height * 0.03)
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256 + seed
    limb(fork, new THREE.Vector3(Math.cos(a) * spread * 0.7, height * 0.68, Math.sin(a) * spread * 0.7), height * 0.022, height * 0.009)
  }
  const trunk = new THREE.Mesh(mergeGeometries(limbs) as THREE.BufferGeometry, bark)
  group.add(trunk)
  for (const m of [leaves, trunk]) m.castShadow = m.receiveShadow = true
  return group
}

/** A traveler in a long cloak, for scale and a place for the eye to land. Faces -Z. */
export function traveler(cloak = '#8c3b36', trim = '#e9dcc0'): THREE.Group {
  const g = new THREE.Group()
  const cloth = new SurfaceMaterial({ color: cloak, roughness: 0.85, side: THREE.DoubleSide, traits: { rim: 1, wrap: 0.2 } })
  const profile = [
    [0.4, 0.05],
    [0.36, 0.25],
    [0.29, 0.62],
    [0.25, 0.98],
    [0.255, 1.22],
    [0.21, 1.38],
    [0.1, 1.47],
    [0.07, 1.5],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const robe = new THREE.LatheGeometry(profile, 44)
  const p = robe.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const fold = 1 + Math.sin(a * 9 + Math.sin(a * 2) * 2) * 0.055 * smoothstep(1.3, 0.1, y)
    const back = Math.max(0, Math.sin(a)) * smoothstep(1.2, 0, y) * 0.16
    p.setXYZ(i, p.getX(i) * fold, y, p.getZ(i) * fold * 0.86 + back)
  }
  robe.computeVertexNormals()
  const skin = new SurfaceMaterial({ color: '#e0b394', roughness: 0.6, traits: { rim: 1, scatter: vec3(1, 0.32, 0.2) } })
  const hair = new SurfaceMaterial({ color: '#d8d3c8', roughness: 0.5, traits: { rim: 1 } })
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.108, 28, 20).scale(0.92, 1.12, 1), skin)
  head.position.y = 1.63
  const locks = new THREE.Mesh(
    lumpy(new THREE.SphereGeometry(0.128, 28, 20, 0, Math.PI * 2, 0, 1.75).scale(1, 1.08, 1.06), 0.14, 3, 2),
    hair,
  )
  locks.position.set(0, 1.645, 0.018)
  locks.rotation.x = 0.5
  const scarf = new THREE.Mesh(
    new THREE.TorusGeometry(0.115, 0.05, 12, 30).rotateX(Math.PI / 2).scale(1, 0.9, 0.95),
    new SurfaceMaterial({ color: trim, roughness: 0.9, traits: { rim: 1 } }),
  )
  scarf.position.y = 1.475
  const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.022, 1.95, 8).translate(0, 0.975, 0), bark)
  staff.position.set(0.36, 0, -0.16)
  staff.rotation.z = -0.04
  g.add(new THREE.Mesh(robe, cloth), head, locks, scarf, staff)
  g.traverse((o) => {
    o.castShadow = o.receiveShadow = true
  })
  return g
}

export function place(o: THREE.Object3D, x: number, y: number, z: number, scale = 1, turn?: number): THREE.Object3D {
  o.position.set(x, y, z)
  o.scale.multiplyScalar(scale)
  if (turn !== undefined) o.rotation.y = turn
  return o
}

export interface MeadowOptions {
  count: number
  /** Half-width and depth range of the area. */
  x: [number, number]
  z: [number, number]
  height: (x: number, z: number) => number
  /** 0..1 chance of grass at a spot. */
  where?: (x: number, z: number) => number
  size?: number
  dark?: string
  light?: string
  seed?: number
}

/** Tufts of curved grass blades. A stand-in for `scatter`, which does this properly for whole landscapes. */
export function meadow(o: MeadowOptions): THREE.InstancedMesh {
  const blades: THREE.BufferGeometry[] = []
  for (let b = 0; b < 9; b++) {
    const g = new THREE.PlaneGeometry(0.035, 1, 1, 5).translate(0, 0.5, 0)
    const tall = lerp(0.5, 1, hash01(b, 1))
    const bend = lerp(0.15, 0.62, hash01(b, 2))
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const k = p.getY(i)
      p.setXYZ(i, p.getX(i) * (1 - k * k * 0.92), k * tall * (1 - bend * k * 0.3), k * k * bend * tall)
    }
    g.rotateY(b * 2.4).translate((hash01(b, 3) - 0.5) * 0.16, 0, (hash01(b, 4) - 0.5) * 0.16)
    tone(g, (_x, y) => y)
    blades.push(g)
  }
  const tuft = mergeGeometries(blades) as THREE.BufferGeometry
  // Light a meadow like the ground it grows from, not like thousands of tiny cards.
  const nm = tuft.attributes.normal
  for (let i = 0; i < nm.count; i++) nm.setXYZ(i, nm.getX(i) * 0.25, 1, nm.getZ(i) * 0.25)
  const m = new SurfaceMaterial({
    roughness: 0.8,
    side: THREE.DoubleSide,
    traits: { rim: 0.2, translucency: color(o.light ?? '#a9bd57').mul(0.55), wrap: 0.3 },
  })
  const patch = noiseAt(positionWorld.xz.div(7)).x
  m.colorNode = mix(
    color(o.dark ?? '#2c4a22'),
    mix(color(o.light ?? '#a9bd57'), color(o.light ?? '#a9bd57').mul(vec3(1.15, 0.9, 0.55)), patch),
    attribute('tone', 'float').clamp(0, 1),
  )
  const mesh = new THREE.InstancedMesh(tuft, m, o.count)
  const d = new THREE.Object3D()
  const s = o.seed ?? 0
  let n = 0
  for (let i = 0; i < o.count; i++) {
    const x = lerp(o.x[0], o.x[1], hash01(i, 21, s))
    const z = lerp(o.z[0], o.z[1], hash01(i, 22, s))
    if (o.where && hash01(i, 23, s) > o.where(x, z)) continue
    d.position.set(x, o.height(x, z) - 0.03, z)
    d.rotation.set((hash01(i, 24, s) - 0.5) * 0.3, hash01(i, 25, s) * 6.28, (hash01(i, 26, s) - 0.5) * 0.3)
    d.scale.setScalar((o.size ?? 0.5) * lerp(0.55, 1.25, hash01(i, 27, s)))
    d.updateMatrix()
    mesh.setMatrixAt(n++, d.matrix)
  }
  mesh.count = n
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  return mesh
}
