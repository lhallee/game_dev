/** Dresses the training ground from `playground.ts`: stone, wood, grass, trees, water, and rising air. */
import { type Game, hash01, Order, smoothstep } from '@gf/core'
import type { SurfaceLibrary } from '@gf/procgen'
import { noiseAt, type RenderService, SurfaceMaterial, View } from '@gf/render'
import {
  attribute,
  cameraPosition,
  color as colorNode,
  cross,
  float,
  fract,
  mix,
  type N,
  normalize,
  positionGeometry,
  positionView,
  positionWorld,
  sin,
  smoothstep as smoothNode,
  vec3,
  vec4,
} from '@gf/render/tsl'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { ARCH, BLOCKS, type Block, DRAFT, groundAt, halfPipe, LAND, type Look, PIPE, type Playground, POOL, turnOf } from './playground.ts'
import { color, meadow, oak, pine, rock, stoneMaterial } from './props.ts'
import { glowMaterial } from './trail.ts'
import { pool } from './water.ts'

const one = new THREE.Vector3(1, 1, 1)

function shape(b: Block): THREE.BufferGeometry {
  const [w, h, d] = b.size
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(0.07, Math.min(w, h, d) * 0.3))
  return g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...b.center), turnOf(b) ?? new THREE.Quaternion(), one))
}

const solid = (g: THREE.BufferGeometry, m: THREE.Material) => {
  const o = new THREE.Mesh(g, m)
  o.castShadow = o.receiveShadow = true
  return o
}

/** Far from everything that is built or played on, so trees and rocks can stand there. */
function open(x: number, z: number, margin: number): boolean {
  if (Math.hypot(x - DRAFT.x, z - DRAFT.z) < DRAFT.radius + margin) return false
  // The flight to the hill and the slide down it stay clear.
  if (x > -14 && x < 84 && z > -140 && z < 60 && Math.abs(x) < 100) return x > 60 && z > -20 && z < 40
  if (Math.abs(x) < 16 + margin && z > -150 && z < 72) return false
  if (Math.abs(x - PIPE[0]) < 14 + margin && Math.abs(z - PIPE[2]) < 22 + margin) return false
  return !(x < -14 && x > -46 - margin && z > -40 - margin && z < 42)
}

export function dressPlayground(game: Game, render: RenderService, surfaces: SurfaceLibrary, { lift, crates }: Playground) {
  const { world } = game
  const { size, cells } = LAND

  // --- ground ---
  const g = new THREE.PlaneGeometry(size, size, cells, cells).rotateX(-Math.PI / 2)
  const far = new THREE.RingGeometry(size * 0.47, 5200, 120, 26).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, groundAt(p.getX(i), p.getZ(i)))
  const q = far.attributes.position
  for (let i = 0; i < q.count; i++) {
    // Rings start close together and spread out toward the mountains.
    const r0 = Math.hypot(q.getX(i), q.getZ(i))
    const t = Math.max(0, (r0 - size * 0.47) / (5200 - size * 0.47))
    const r = size * 0.47 + (5200 - size * 0.47) * t ** 2.4
    const x = (q.getX(i) / r0) * r
    const z = (q.getZ(i) / r0) * r
    const a = Math.atan2(z, x)
    const peaks = Math.abs(Math.sin(a * 3.1 + 1) * 0.6 + Math.sin(a * 7.3 + r * 0.002) * 0.3 + Math.sin(a * 17 + r * 0.004) * 0.16)
    q.setXYZ(i, x, groundAt(x, z) - (r < size * 0.52 ? 3 : 0) + smoothstep(500, 4200, r) * peaks * 620, z)
  }
  g.computeVertexNormals()
  far.computeVertexNormals()
  const turf = surfaces.apply(new SurfaceMaterial({ traits: { rim: 0, wrap: 0.2 } }), 'meadow', { mapping: 'world', breakup: 'full' })
  // From high up the texture's patches would line up into a grid, so with distance it gives way to broad drifts of color.
  // The sizes divide 4096 m, so the drifts stay put when the render origin moves.
  const at = positionWorld.xz.add(render.environment.u.originTile.xz)
  const drift = noiseAt(at.div(256))
    .x.mul(0.55)
    .add(noiseAt(at.div(64)).y.mul(0.45))
  const plain = mix(colorNode('#5c7031'), colorNode('#8f8f55'), smoothNode(0.32, 0.68, drift))
  turf.colorNode = mix(turf.colorNode as N, vec4(plain, 1), smoothNode(12, 75, positionView.z.negate()).mul(0.88))
  const land = new THREE.Mesh(g, turf)
  const distance = new THREE.Mesh(far, turf)
  land.receiveShadow = distance.receiveShadow = true
  land.castShadow = true
  render.add(land, distance)

  // --- everything built ---
  const look: Record<Look, THREE.Material> = {
    stone: surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.25 } }), 'cut-stone', { mapping: 'triplanar' }),
    wood: surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.25 } }), 'planks', { mapping: 'triplanar' }),
    wall: surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.25 } }), 'sandstone', { mapping: 'triplanar' }),
    accent: surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.4 } }), 'paint', { mapping: 'triplanar', tint: '#ff6420' }),
    vine: surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.3 } }), 'moss', { mapping: 'triplanar' }),
  }
  for (const name of Object.keys(look) as Look[]) {
    const all = BLOCKS.filter((b) => b.look === name).map(shape)
    if (all.length) render.add(solid(mergeGeometries(all) as THREE.BufferGeometry, look[name]))
  }
  const pipe = halfPipe()
  const pg = new THREE.BufferGeometry()
  pg.setAttribute('position', new THREE.BufferAttribute(pipe.vertices, 3))
  pg.setIndex(new THREE.BufferAttribute(pipe.indices, 1))
  pg.computeVertexNormals()
  const bowl = solid(pg, look.wood)
  bowl.position.set(...PIPE)
  render.add(bowl)
  render.add(leaves())

  // --- things that move ---
  world.add(lift, View({ object: solid(new RoundedBoxGeometry(4, 0.5, 4, 2, 0.07), look.accent) }))
  const boards = surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.4 } }), 'planks', { mapping: 'triplanar', space: 'local' })
  for (const c of crates) world.add(c, View({ object: solid(new RoundedBoxGeometry(1, 1, 1, 2, 0.05), boards) }))

  // --- water ---
  const water = pool(render, { size: 1, y: POOL.top, tint: '#124a52', ripple: 1.4, height: 0.05, mirror: render.quality.name !== 'low' })
  water.position.set(POOL.x, POOL.top, POOL.z)
  water.scale.set(POOL.halfX * 2, 1, POOL.halfZ * 2)

  // --- the ring to swing from ---
  const iron = surfaces.apply(new SurfaceMaterial({ traits: { rim: 0.6 } }), 'iron', { mapping: 'triplanar' })
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.62, 0.1, 14, 40),
    new SurfaceMaterial({ color: '#ffb04a', roughness: 0.4, emissive: '#ff8a1e', emissiveIntensity: 2.6 }),
  )
  ring.position.set(ARCH[0], ARCH[1], ARCH[2])
  const chain = solid(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 8), iron)
  chain.position.set(ARCH[0], ARCH[1] + 0.85, ARCH[2])
  render.add(ring, chain)

  render.add(draft(render.environment.u.time))

  // --- plants and rocks ---
  const grow = (make: (i: number) => THREE.Group, count: number, seed: number, margin: number, tall: [number, number]) => {
    const parts: THREE.Mesh[] = []
    make(seed).traverse((o) => void (o instanceof THREE.Mesh && parts.push(o)))
    const spots: THREE.Matrix4[] = []
    for (let i = 0; spots.length < count && i < count * 12; i++) {
      const a = hash01(i, 1, seed) * Math.PI * 2
      const r = 40 + Math.sqrt(hash01(i, 2, seed)) * 200
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r - 30
      if (Math.abs(x) > size * 0.48 || Math.abs(z) > size * 0.48 || !open(x, z, margin)) continue
      const s = tall[0] + (tall[1] - tall[0]) * hash01(i, 3, seed)
      spots.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, groundAt(x, z) - 0.15, z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash01(i, 4, seed) * 6.28),
          one.clone().multiplyScalar(s),
        ),
      )
    }
    for (const part of parts) {
      const m = new THREE.InstancedMesh(part.geometry, part.material, spots.length)
      spots.forEach((s, i) => {
        m.setMatrixAt(i, s)
      })
      m.castShadow = m.receiveShadow = true
      m.frustumCulled = false
      render.add(m)
    }
  }
  grow((s) => oak(1, s), 46, 3, 8, [8, 13])
  grow((s) => pine(1, s), 60, 8, 6, [9, 16])
  const mossy = stoneMaterial('#8f8a80', '#5d7a3a')
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4
    const r = 30 + i * 4.6
    const x = Math.cos(a) * r - 6
    const z = Math.sin(a) * r - 20
    if (!open(x, z, 2)) continue
    const o = rock(0.8 + hash01(i, 7) * 1.7, i, mossy)
    o.position.set(x, groundAt(x, z) - 0.2, z)
    render.add(o)
  }
  render.add(
    meadow({
      count: render.quality.name === 'low' ? 3000 : 14000,
      x: [-70, 70],
      z: [-120, 78],
      height: groundAt,
      where: (x, z) => (dry(x, z) ? 0.9 : 0),
      size: 0.42,
      dark: '#33491f',
      light: '#a3ab55',
    }),
  )

  game.system('update', Order.update.world, 'playground:ring', () => {
    ring.rotation.y = game.time.elapsed * 0.7
  })
}

/** Grass grows where nothing is built and nothing is wet. */
function dry(x: number, z: number): boolean {
  if (Math.abs(x - POOL.x) < POOL.halfX + 4.4 && Math.abs(z - POOL.z) < POOL.halfZ + 4.4) return false
  if (Math.abs(x - PIPE[0]) < 11.8 && Math.abs(z - PIPE[2]) < 20.2) return false
  for (const b of BLOCKS)
    if (
      Math.abs(x - b.center[0]) < b.size[0] / 2 + 0.1 &&
      Math.abs(z - b.center[2]) < b.size[2] / 2 + 0.1 &&
      b.center[1] - b.size[1] / 2 < 0.6
    )
      return false
  return true
}

/** Ivy on the wall that can be climbed. */
function leaves(): THREE.InstancedMesh {
  const wall = BLOCKS.find((b) => b.look === 'vine') as Block
  const s = new THREE.Shape()
  s.moveTo(0, 0)
  s.bezierCurveTo(0.09, 0.02, 0.12, 0.1, 0, 0.21)
  s.bezierCurveTo(-0.12, 0.1, -0.09, 0.02, 0, 0)
  const m = new SurfaceMaterial({
    roughness: 0.7,
    side: THREE.DoubleSide,
    traits: { rim: 0.4, wrap: 0.3, translucency: color('#8fc04a').mul(0.4) },
  })
  const count = 1500
  const mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(s, 5), m, count)
  const o = new THREE.Object3D()
  const tint = new THREE.Color()
  for (let i = 0; i < count; i++) {
    o.position.set(
      wall.center[0] + (hash01(i, 1) - 0.5) * (wall.size[0] + 0.3),
      wall.center[1] + (hash01(i, 2) - 0.5) * wall.size[1],
      wall.center[2] + wall.size[2] / 2 + 0.02 + hash01(i, 3) * 0.1,
    )
    o.rotation.set(-0.5 - hash01(i, 4) * 0.7, (hash01(i, 5) - 0.5) * 1.4, Math.PI + (hash01(i, 6) - 0.5) * 1.6)
    o.scale.setScalar(0.8 + hash01(i, 7) * 1.1)
    o.updateMatrix()
    mesh.setMatrixAt(i, o.matrix)
    mesh.setColorAt(i, tint.set('#3f6b2c').lerp(new THREE.Color('#86a84a'), hash01(i, 8) ** 2))
  }
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

/** Rising streaks that show where the updraft is. */
function draft(time: N): THREE.Mesh {
  const count = 170
  const g = new THREE.InstancedBufferGeometry()
  const plane = new THREE.PlaneGeometry(1, 1, 1, 8)
  g.index = plane.index
  g.setAttribute('position', plane.attributes.position)
  g.setAttribute('uv', plane.attributes.uv)
  const seed = new Float32Array(count * 4)
  for (let i = 0; i < seed.length; i++) seed[i] = hash01(i, 5)
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4))
  g.instanceCount = count
  const s = attribute('seed', 'vec4')
  const up = fract(s.z.add(time.mul(s.w.mul(0.12).add(0.2))))
  const length = s.w.mul(3).add(2.4)
  const y = up.mul(DRAFT.height).add(positionGeometry.y.mul(length))
  const angle = s.x
    .mul(Math.PI * 2)
    .add(y.mul(0.045))
    .add(time.mul(0.25))
  const radius = s.y.sqrt().mul(DRAFT.radius * 0.95)
  const middle = vec3(angle.cos().mul(radius).add(DRAFT.x), y, angle.sin().mul(radius).add(DRAFT.z))
  const toEye = normalize(cameraPosition.sub(middle))
  const across = normalize(cross(vec3(0, 1, 0), toEye))
  const uv = attribute('uv', 'vec2')
  const shapeAlong = sin(uv.y.mul(Math.PI)).pow(1.4)
  const edge = smoothNode(1, 0, uv.x.mul(2).sub(1).abs())
  const m = glowMaterial(
    colorNode('#dff3ff').mul(1.5),
    shapeAlong
      .mul(edge)
      .mul(smoothNode(0, 0.12, up))
      .mul(smoothNode(1, 0.7, up))
      .mul(float(0.32)),
  )
  m.positionNode = middle.add(across.mul(positionGeometry.x).mul(0.12))
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 29
  return mesh
}
