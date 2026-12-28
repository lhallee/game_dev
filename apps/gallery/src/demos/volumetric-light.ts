import { clamp, hash01, hypot, lerp } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { mix, positionWorld, smoothstep } from '@gf/render/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three/webgpu'
import { type DemoContext, demo } from '../demo.ts'
import { color, land, meadow, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'

/** A deep wood with the sun low behind it. */
function forest({ render, look }: DemoContext) {
  const height = (x: number, z: number) => rolling(x, z, 26, 2) * 1.1 - Math.exp(-((x * 0.35) ** 2)) * 0.5
  render.add(land({ size: 260, segments: 150, height, grass: '#4d6b33', dry: '#8a7a45', rock: '#5c5a4a' }))

  const bark = new SurfaceMaterial({ roughness: 0.95, traits: { rim: 0.6 } })
  const n = noiseAt(positionWorld.xz.mul(1.4).add(positionWorld.y.mul(0.11)))
  bark.colorNode = mix(color('#3b2d25'), color('#7d6650'), n.y).mul(n.z.mul(0.5).add(0.6))
  const leaves = new SurfaceMaterial({
    roughness: 0.9,
    side: THREE.DoubleSide,
    traits: { translucency: color('#a9c95a').mul(0.8), wrap: 0.3 },
  })
  leaves.colorNode = mix(color('#2f4d24'), color('#7f9f40'), noiseAt(positionWorld.xz.add(positionWorld.y).div(3)).x)

  const trunk = new THREE.CylinderGeometry(0.62, 1, 1, 18, 12, true).translate(0, 0.5, 0)
  const p = trunk.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const flare = 1 + Math.exp(-p.getY(i) * 26) * (0.7 + 0.5 * Math.sin(a * 5))
    const ridge = 1 + Math.sin(a * 11 + p.getY(i) * 5) * 0.05
    p.setXYZ(i, p.getX(i) * flare * ridge, p.getY(i), p.getZ(i) * flare * ridge)
  }
  trunk.computeVertexNormals()
  const spots: [number, number, number][] = []
  for (let i = 0; i < 900 && spots.length < 120; i++) {
    const x = lerp(-46, 46, hash01(i, 1, 7))
    const z = lerp(-95, 6, hash01(i, 2, 7))
    if (Math.abs(x - Math.sin(z * 0.06) * 2.5) < 3.2 + Math.max(0, z + 14) * 0.25) continue
    if (spots.some((s) => hypot(s[0] - x, s[1] - z) < 3.6)) continue
    spots.push([x, z, lerp(0.28, 0.78, hash01(i, 3, 7) ** 1.6)])
  }
  const trunks = new THREE.InstancedMesh(trunk, bark, spots.length)
  const clump = new THREE.IcosahedronGeometry(1, 2)
  const cp = clump.attributes.position
  for (let i = 0; i < cp.count; i++) {
    const k = 1 + (hash01(Math.round(cp.getX(i) * 50), Math.round(cp.getY(i) * 50), Math.round(cp.getZ(i) * 50)) - 0.5) * 0.7
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k * 0.55, cp.getZ(i) * k)
  }
  clump.computeVertexNormals()
  const crowns = new THREE.InstancedMesh(clump, leaves, spots.length * 9)
  const m = new THREE.Object3D()
  let c = 0
  spots.forEach(([x, z, r], i) => {
    const tall = 17 + r * 14
    m.position.set(x, height(x, z) - 0.3, z)
    m.rotation.set((hash01(i, 5) - 0.5) * 0.07, hash01(i, 6) * 6.3, (hash01(i, 7) - 0.5) * 0.07)
    m.scale.set(r, tall, r)
    m.updateMatrix()
    trunks.setMatrixAt(i, m.matrix)
    for (let k = 0; k < 9; k++) {
      const a = k * 2.4 + i
      const out = Math.sqrt(k / 9) * (2.6 + r * 3)
      m.position.set(x + Math.cos(a) * out, tall * lerp(0.62, 1, hash01(i, k, 3)), z + Math.sin(a) * out)
      m.rotation.set(0, a, 0)
      m.scale.setScalar(lerp(1, 2.1, hash01(i, k, 4)))
      m.updateMatrix()
      crowns.setMatrixAt(c++, m.matrix)
    }
  })
  for (const o of [trunks, crowns]) {
    o.castShadow = o.receiveShadow = true
    o.frustumCulled = false
  }
  render.add(trunks, crowns)

  const path = (x: number, z: number) => Math.abs(x - Math.sin(z * 0.06) * 2.5)
  render.add(
    meadow({
      count: 7000,
      x: [-18, 18],
      z: [-34, 3.4],
      height,
      where: (x, z) => clamp((path(x, z) - 0.9) * 0.7, 0, 1) * 0.9,
      size: 0.5,
      dark: '#22381c',
      light: '#8fae48',
    }),
  )
  const stone = stoneMaterial('#6d6a60', '#62793a')
  for (const [x, z, s] of [
    [-3.4, -6.5, 1.1],
    [4.3, -9, 1.5],
    [-5.2, -15, 1.9],
    [3.6, -3.1, 0.5],
  ])
    render.add(place(rock(s, x * 3 + z, stone), x, height(x, z) + s * 0.1, z))

  const hero = place(traveler('#a03a30'), -0.5, height(-0.5, -8.5), -8.5, 1, 0.15)
  render.add(hero)
  const lamp = new THREE.PointLight('#ffa552', 9, 10)
  lamp.position.set(0.02, height(-0.5, -8.5) + 1.02, -9.05)
  const flame = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), new THREE.MeshBasicNodeMaterial())
  const glow = color('#ffb45e').mul(9)
  ;(flame.material as any).colorNode = glow
  ;(flame.material as any).emissiveNode = glow
  flame.position.copy(lamp.position)
  render.add(lamp, flame)
  render.addGlow(lamp, { strength: 0.09, radius: 6 })

  const env = render.environment
  env.sunDirection.set(0.27, 0.4, -0.8).normalize()
  Object.assign(env.fog, { density: 0.0045, height: 18, dust: 0.005, shafts: 2.6 })
  env.clouds.cover = 0.1
  env.exposureBias = -0.45
  env.rebuildSky()
  look([0.5, height(0, 4) + 1.2, 4], [-0.15, 3.0, -14], 50)
}

/** A stone hall with tall windows and dust in the air. */
function hall({ render, look }: DemoContext) {
  const stone = new SurfaceMaterial({ roughness: 0.85, traits: { rim: 0 } })
  const at = positionWorld
  const blocks = noiseAt(at.xz.add(at.y.mul(0.8)).div(5))
  stone.colorNode = color('#8b8378').mul(blocks.x.mul(0.5).add(0.7)).mul(blocks.z.mul(0.25).add(0.8))
  const floor = new SurfaceMaterial({ roughness: 0.38, traits: { rim: 0 } })
  const tile = at.xz.div(1.6)
  const gap = smoothstep(
    0.02,
    0.05,
    tile.fract().sub(0.5).abs().oneMinus().sub(0.5).x.min(tile.fract().sub(0.5).abs().oneMinus().sub(0.5).y),
  )
  floor.colorNode = color('#6f675d')
    .mul(noiseAt(tile.floor().div(37)).a.mul(0.35).add(0.72))
    .mul(gap.mul(0.5).add(0.5))
  floor.roughnessNode = noiseAt(at.xz.div(4)).x.mul(0.5).add(0.16)
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material = stone) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
    b.position.set(x, y, z)
    b.castShadow = b.receiveShadow = true
    render.add(b)
    return b
  }
  const long = 35
  box(0, -0.25, -long / 2 + 5, 14, 0.5, long, floor)
  box(0, 11.3, -long / 2 + 5, 15, 0.6, long)
  box(-7, 5.5, -long / 2 + 5, 0.8, 12, long)
  // The sunny wall, built around pointed windows.
  const wall = new THREE.Shape()
    .moveTo(-long / 2, 0)
    .lineTo(long / 2, 0)
    .lineTo(long / 2, 11.2)
    .lineTo(-long / 2, 11.2)
  for (let i = 0; i < 6; i++) {
    const c = -long / 2 + 4.2 + i * 5
    const w = 1.05
    wall.holes.push(
      new THREE.Path()
        .moveTo(c - w, 2.1)
        .lineTo(c - w, 7.2)
        .quadraticCurveTo(c - w, 8.8, c, 9.8)
        .quadraticCurveTo(c + w, 8.8, c + w, 7.2)
        .lineTo(c + w, 2.1),
    )
    for (const [dx, wide] of [
      [0, 0.12],
      [-0.52, 0.05],
      [0.52, 0.05],
    ])
      box(7, 5.6, -(c + dx) - long / 2 + 5, 0.2, 8.4, wide)
    for (const y of [3.6, 5.1, 6.6]) box(7, y, -c - long / 2 + 5, 0.16, 0.06, 2.2)
  }
  const pane = new THREE.Mesh(new THREE.ExtrudeGeometry(wall, { depth: 0.8, bevelEnabled: false, curveSegments: 14 }), stone)
  pane.rotation.y = Math.PI / 2
  pane.position.set(6.6, 0, -long / 2 + 5)
  pane.castShadow = pane.receiveShadow = true
  render.add(pane)
  // Pointed arches on two rows of columns. They cut the light a second time on its way across.
  const pointed = (p: THREE.Path, c: number, half: number, from: number, top: number, bottom = from) =>
    p
      .moveTo(c - half, bottom)
      .lineTo(c - half, from)
      .bezierCurveTo(c - half, lerp(from, top, 0.5), c - half * 0.42, lerp(from, top, 0.84), c, top)
      .bezierCurveTo(c + half * 0.42, lerp(from, top, 0.84), c + half, lerp(from, top, 0.5), c + half, from)
      .lineTo(c + half, bottom)
  const BAYS = 7
  const CAPITAL = 5.5
  const extrude = (shape: THREE.Shape, depth: number) =>
    new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSize: 0.05,
      bevelThickness: 0.05,
      bevelSegments: 2,
      curveSegments: 20,
    }).translate(0, 0, -depth / 2)
  const arcade = new THREE.Shape()
    .moveTo(-long / 2, CAPITAL)
    .lineTo(-long / 2, 11.2)
    .lineTo(long / 2, 11.2)
    .lineTo(long / 2, CAPITAL)
  // Notches from below leave the wall standing on the capitals.
  for (let i = BAYS - 1; i >= 0; i--) {
    const c = -long / 2 + 4.1 + i * 5
    if (c + 2.1 > long / 2) continue
    const notch = pointed(new THREE.Path(), c, 2.12, CAPITAL, 9.1).getPoints(20)
    for (const q of notch.reverse()) arcade.lineTo(q.x, q.y)
  }
  const arches = extrude(arcade, 0.5)
  // The vault springs from the capitals. Its height is the higher of two pointed barrels, one along the hall and one across each bay.
  // Keep it well under the roof. Closer than the shadow bias, and sunlight leaks in along the ridge.
  const [SPRING, TOP, WIDE] = [6.3, 10.3, 4.55]
  const profile = pointed(new THREE.Path(), 0, 1, 0, 1).getPoints(60)
  const rise = (s: number) => {
    const x = Math.min(1, Math.abs(s))
    const i = profile.findIndex((q, k) => k > 1 && q.x >= -x && q.x <= 0)
    const [p0, p1] = [profile[i - 1], profile[i]]
    return lerp(SPRING, TOP, lerp(p0.y, p1.y, clamp((-x - p0.x) / Math.max(1e-5, p1.x - p0.x), 0, 1)))
  }
  const rib = new THREE.Shape()
  for (let k = -24; k <= 24; k++) {
    const q = Math.sin((k / 24) * (Math.PI / 2))
    if (k === -24) rib.moveTo(q * WIDE, SPRING)
    rib.lineTo(q * WIDE, rise(q) + 0.05)
  }
  for (let k = 24; k >= -24; k--) {
    const q = Math.sin((k / 24) * (Math.PI / 2))
    rib.lineTo(q * (WIDE - 0.34), rise(q) - 0.34)
  }
  const ribs = extrude(rib, 0.24)
  const vault = new THREE.PlaneGeometry(1, 1, 44, (BAYS - 1) * 24)
  const vp = vault.attributes.position
  for (let i = 0; i < vp.count; i++) {
    // Bunch the grid where the vault is steep.
    const u = Math.sin(vp.getX(i) * Math.PI)
    const along = (vp.getY(i) + 0.5) * (BAYS - 1)
    const bay = Math.min(BAYS - 2, Math.floor(along + 1e-6))
    const w = Math.sin((along - bay - 0.5) * Math.PI)
    vp.setXYZ(i, u * WIDE, Math.max(rise(u), rise(w)), 3.4 - (bay + 0.5 + w * 0.5) * 5)
  }
  vault.computeVertexNormals()
  const seams: THREE.BufferGeometry[] = []
  for (const turn of [-1, 1]) {
    const line = Array.from({ length: 33 }, (_, k) => {
      const q = Math.sin((k / 16 - 1) * (Math.PI / 2))
      return new THREE.Vector3(q * WIDE, rise(q) - 0.04, q * 2.5 * turn)
    })
    seams.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 48, 0.1, 8))
  }
  const cross = mergeGeometries(seams) as THREE.BufferGeometry
  const solid = (g: THREE.BufferGeometry, x: number, y: number, z: number, turn = 0) => {
    const m = new THREE.Mesh(g, stone)
    m.castShadow = m.receiveShadow = true
    render.add(place(m, x, y, z, 1, turn))
  }
  // Clustered shafts: four slim ones around a core.
  const shafts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.3, 0.3, CAPITAL, 18).toNonIndexed()]
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2
    shafts.push(new THREE.CylinderGeometry(0.115, 0.115, CAPITAL, 12).translate(Math.cos(a) * 0.31, 0, Math.sin(a) * 0.31).toNonIndexed())
  }
  const cluster = (mergeGeometries(shafts) as THREE.BufferGeometry).translate(0, CAPITAL / 2, 0)
  const turned = (points: [number, number][]) =>
    new THREE.LatheGeometry(
      points.map(([x, y]) => new THREE.Vector2(x, y)),
      8,
    )
  const foot = turned([
    [0.62, 0],
    [0.62, 0.3],
    [0.54, 0.36],
    [0.54, 0.5],
    [0.44, 0.6],
    [0.3, 0.62],
  ])
  const crown = turned([
    [0.3, -0.62],
    [0.44, -0.54],
    [0.4, -0.46],
    [0.44, -0.3],
    [0.62, -0.1],
    [0.62, 0.02],
    [0, 0.02],
  ])
  for (const side of [-1, 1]) {
    solid(arches, side * 4.6, 0, -long / 2 + 5, Math.PI / 2)
    for (let i = 0; i < BAYS; i++) {
      const z = 3.4 - i * 5
      solid(cluster, side * 4.6, 0, z)
      solid(foot, side * 4.6, 0, z, Math.PI / 8)
      solid(crown, side * 4.6, CAPITAL, z, Math.PI / 8)
    }
  }
  for (let i = 0; i < BAYS; i++) solid(ribs, 0, 0, 3.4 - i * 5)
  for (let i = 0; i < BAYS - 1; i++) solid(cross, 0, 0, 0.9 - i * 5)
  solid(vault, 0, 0, 0)
  const end = new THREE.Shape().moveTo(-7.4, 0).lineTo(7.4, 0).lineTo(7.4, 11.6).lineTo(-7.4, 11.6)
  end.holes.push(new THREE.Path().absarc(0, 7.1, 2.1, 0, Math.PI * 2, true))
  const back = new THREE.Mesh(new THREE.ExtrudeGeometry(end, { depth: 0.8, bevelEnabled: false, curveSegments: 40 }), stone)
  back.position.set(0, 0, -29.6)
  back.castShadow = back.receiveShadow = true
  render.add(back)
  for (let i = 0; i < 8; i++) {
    const spoke = box(0, 7.1, -29.2, 0.1, 4.2, 0.16)
    spoke.rotation.z = (i * Math.PI) / 8
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.07, 10, 40), stone)
  ring.position.set(0, 7.1, -29.2)
  render.add(ring)
  box(0, 0.35, -24, 5, 0.7, 4)
  box(0, 0.95, -24.6, 3.6, 0.6, 2.6)
  // The throne stays below the round window.
  box(0, 2.6, -25.6, 1.8, 3, 0.4)
  box(0, 1.8, -25, 1.8, 0.5, 1.2)
  render.add(place(traveler('#a8382e'), 0.4, 0, -7.6, 1, 0))
  const env = render.environment
  env.sunDirection.set(0.8, 0.5, -0.12).normalize()
  Object.assign(env.fog, { density: 0.0001, dust: 0.028, shafts: 3 })
  env.clouds.cover = 0.05
  env.exposureBias = 0
  render.skyLightGain = 0.16
  env.rebuildSky()
  look([-3.1, 1.5, 2.6], [0.75, 3.7, -13], 60)
}

const scenes: Record<string, (c: DemoContext) => void> = { forest, hall }

export default demo({
  title: 'Volumetric light',
  about:
    'Fog that sunlight actually passes through. Trunks and leaves cut it into shafts, and the lantern glows in the mist. Add &scene=hall for windows.',
  techniques: ['volumetric-lighting', 'soft-shadows'],
  setup(ctx) {
    scenes[new URLSearchParams(location.search).get('scene') ?? 'forest'](ctx)
  },
})
