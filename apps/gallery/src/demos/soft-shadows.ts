import { hash01, lerp, Rng } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { abs, float, fract, length, max, mix, positionLocal, positionWorld, smoothstep, vec2, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { cat } from './lib/animals.ts'
import { color, place } from './lib/props.ts'

/** A small olive tree in a clay pot. */
function olive(seed: number): THREE.Group {
  const g = new THREE.Group()
  const rng = new Rng(seed)
  const bark = new SurfaceMaterial({ color: '#6d5a48', roughness: 0.95 })
  const clay = new SurfaceMaterial({ roughness: 0.85 })
  clay.colorNode = mix(color('#a85a38'), color('#c98a62'), noiseAt(positionWorld.xy.mul(2.3)).x)
  const pot = new THREE.LatheGeometry(
    [
      [0, 0],
      [0.17, 0],
      [0.205, 0.05],
      [0.255, 0.3],
      [0.262, 0.36],
      [0.29, 0.37],
      [0.292, 0.425],
      [0.262, 0.43],
      [0.245, 0.37],
      [0, 0.36],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    48,
  )
  const tips: THREE.Vector3[] = []
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number) => {
    const to = from.clone().addScaledVector(dir, length)
    const mid = from
      .clone()
      .lerp(to, 0.5)
      .add(new THREE.Vector3(rng.range(-0.05, 0.05), 0, rng.range(-0.05, 0.05)).multiplyScalar(length * 2))
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, mid, to]), 8, radius, 7), bark)
    tube.castShadow = tube.receiveShadow = true
    g.add(tube)
    if (depth === 0) {
      tips.push(to, mid)
      return
    }
    const n = depth > 1 ? 3 : 4
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(0, 1.4)
      const out = new THREE.Vector3(Math.cos(a), rng.range(0.35, 1), Math.sin(a)).normalize()
      grow(to, dir.clone().lerp(out, 0.62).normalize(), length * rng.range(0.55, 0.75), radius * 0.6, depth - 1)
    }
  }
  grow(new THREE.Vector3(0, 0.35, 0), new THREE.Vector3(0.12, 1, 0.05).normalize(), 0.74, 0.042, 3)
  const leaf = new THREE.PlaneGeometry(0.022, 0.085, 2, 3)
  const lp = leaf.attributes.position
  for (let i = 0; i < lp.count; i++) {
    const t = lp.getY(i) / 0.085 + 0.5
    lp.setX(i, lp.getX(i) * Math.sin(Math.PI * (t * 0.86 + 0.07)))
    lp.setZ(i, Math.abs(lp.getX(i)) * 0.4 - (t - 0.5) ** 2 * 0.03)
  }
  leaf.computeVertexNormals()
  const lm = new SurfaceMaterial({
    side: THREE.DoubleSide,
    roughness: 0.62,
    traits: { translucency: color('#a9b85c'), rim: 0.2, wrap: 0.2 },
  })
  lm.colorNode = mix(color('#5b6b3c'), color('#97a56a'), noiseAt(positionWorld.xy.mul(3.1)).y)
  const COUNT = 2300
  const leaves = new THREE.InstancedMesh(leaf, lm, COUNT)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  for (let i = 0; i < COUNT; i++) {
    const p = tips[i % tips.length]
      .clone()
      .add(new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).multiplyScalar(0.125))
    q.setFromEuler(new THREE.Euler(rng.range(-1.3, 1.3), rng.range(0, 6.3), rng.range(-1.3, 1.3)))
    const s = rng.range(0.7, 1.25)
    leaves.setMatrixAt(i, m.compose(p, q, new THREE.Vector3(s, s, s)))
  }
  leaves.castShadow = leaves.receiveShadow = true
  const base = new THREE.Mesh(pot, clay)
  base.castShadow = base.receiveShadow = true
  return g.add(base, leaves)
}

/** Pass `&hard` to compare with plain shadows of even width. */
export default demo({
  title: 'Soft shadows',
  about: 'Shadows start crisp where things touch and melt with distance, the way sunlight does it.',
  techniques: ['soft-shadows'],
  setup({ render, look }) {
    const plaster = new SurfaceMaterial({ roughness: 0.94, traits: { rim: 0 } })
    const at = positionWorld
    const big = noiseAt(at.xy.add(at.zz.mul(0.7)).div(2.3))
    const fine = noiseAt(at.xy.add(at.zz).mul(2.1))
    plaster.colorNode = mix(color('#e2cfae'), color('#f7eedc'), big.x.mul(0.75).add(fine.y.mul(0.25))).mul(
      smoothstep(-0.15, 0.7, at.y.add(big.y.mul(0.5)))
        .mul(0.24)
        .add(0.76),
    )
    const tiles = new SurfaceMaterial({ roughness: 0.78, traits: { rim: 0 } })
    const p = vec2(at.x.add(at.z), at.z.sub(at.x)).mul(Math.SQRT1_2 / 0.36)
    const edge = abs(fract(p).sub(0.5)).mul(2)
    const seam = smoothstep(0.93, 0.975, max(edge.x, edge.y))
    const each = noiseAt(p.floor().mul(0.0731), 0)
    tiles.colorNode = mix(mix(color('#a4553a'), color('#cf8a62'), each.x.mul(0.7).add(fine.x.mul(0.3))), color('#b9a184'), seam)
    tiles.roughnessNode = mix(each.y.mul(0.2).add(0.55), 0.95, seam)
    const wood = (c: string) => {
      const m = new SurfaceMaterial({ roughness: 0.7, traits: { rim: 0.15 } })
      m.colorNode = color(c).mul(
        noiseAt(positionLocal.yx.mul(vec2(0.4, 5)))
          .x.mul(0.5)
          .add(0.74),
      )
      return m
    }
    const blue = wood('#2e6f8e')
    const beam = wood('#8a6a4c')
    const iron = new SurfaceMaterial({ color: '#22252b', roughness: 0.5, metalness: 0.6, traits: { rim: 0.2 } })
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, turn = 0) => {
      const o = new THREE.Mesh(g, m)
      o.castShadow = o.receiveShadow = true
      render.add(place(o, x, y, z, 1, turn))
      return o
    }
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
    add(new THREE.PlaneGeometry(16, 16).rotateX(-Math.PI / 2), tiles, 0, 0, 0)
    // The back wall, with an arched doorway cut through it.
    const wall = new THREE.Shape([new THREE.Vector2(-5, 0), new THREE.Vector2(6, 0), new THREE.Vector2(6, 4.6), new THREE.Vector2(-5, 4.6)])
    const door = new THREE.Path()
    door.moveTo(-1.98, 0)
    door.lineTo(-1.98, 1.72)
    door.absarc(-1.42, 1.72, 0.56, Math.PI, 0, true)
    door.lineTo(-0.86, 0)
    door.closePath()
    wall.holes.push(door)
    add(
      new THREE.ExtrudeGeometry(wall, {
        depth: 0.32,
        bevelEnabled: true,
        bevelSize: 0.012,
        bevelThickness: 0.012,
        bevelSegments: 2,
        curveSegments: 28,
      }),
      plaster,
      0,
      0,
      -2.0,
    )
    add(box(0.35, 4.6, 9), plaster, -3.1, 2.3, 2)
    add(box(11, 0.14, 0.08), plaster, 0.5, 0.07, -1.63)
    // The door stands ajar.
    const leaf = new THREE.Shape()
    leaf.moveTo(0, 0)
    leaf.lineTo(0, 1.72)
    leaf.absarc(0.55, 1.72, 0.55, Math.PI, 0, true)
    leaf.lineTo(1.1, 0)
    add(new THREE.ExtrudeGeometry(leaf, { depth: 0.05, bevelEnabled: false, curveSegments: 24 }), blue, -1.97, 0.01, -1.72, -0.42)
    add(box(2, 3, 0.1), new SurfaceMaterial({ color: '#1b1714', roughness: 1 }), -1.4, 1.5, -2.6)
    // A lattice overhead throws the big shadows.
    for (let i = 0; i < 9; i++) add(box(0.07, 0.11, 3.3), beam, -2.4 + i * 0.62, 2.98, -0.2).rotation.y = (hash01(i) - 0.5) * 0.03
    for (const z of [-1.2, 0.95]) add(box(5.6, 0.13, 0.1), beam, 0.1, 2.87, z)
    for (const x of [-2.45, 2.65]) add(new THREE.CylinderGeometry(0.055, 0.07, 2.85, 14), beam, x, 1.42, 0.95)
    render.add(place(olive(5), 1.62, 0, -1.02, 1.05, 0.6))
    // A round iron table with a jug and a bowl of lemons, and a stool.
    add(new THREE.CylinderGeometry(0.36, 0.36, 0.022, 56), iron, 0.12, 0.72, -0.72)
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + 0.4
      const legs = new THREE.CatmullRomCurve3([
        new THREE.Vector3(Math.cos(a) * 0.05, 0.71, Math.sin(a) * 0.05),
        new THREE.Vector3(Math.cos(a) * 0.05, 0.4, Math.sin(a) * 0.05),
        new THREE.Vector3(Math.cos(a) * 0.14, 0.12, Math.sin(a) * 0.14),
        new THREE.Vector3(Math.cos(a) * 0.3, 0.012, Math.sin(a) * 0.3),
      ])
      add(new THREE.TubeGeometry(legs, 24, 0.012, 8), iron, 0.12, 0, -0.72)
    }
    const glaze = new SurfaceMaterial({ roughness: 0.22, traits: { rim: 0.2 } })
    glaze.colorNode = mix(
      color('#f3efe4'),
      color('#2c5f8c'),
      smoothstep(0.02, 0, abs(positionLocal.y.sub(0.1)).sub(0.012))
        .add(smoothstep(0.02, 0, abs(positionLocal.y.sub(0.2)).sub(0.005)))
        .clamp(0, 1),
    )
    const jug = [
      [0, 0],
      [0.055, 0],
      [0.085, 0.045],
      [0.092, 0.1],
      [0.075, 0.165],
      [0.046, 0.21],
      [0.044, 0.245],
      [0.06, 0.28],
      [0.054, 0.28],
      [0.038, 0.245],
    ].map(([x, y]) => new THREE.Vector2(x, y))
    add(new THREE.LatheGeometry(jug, 48), glaze, 0.02, 0.731, -0.8)
    const sprig = new SurfaceMaterial({
      color: '#a24a74',
      roughness: 0.7,
      side: THREE.DoubleSide,
      traits: { translucency: color('#d95f98'), wrap: 0.3 },
    })
    const stem = new SurfaceMaterial({ color: '#66743c', roughness: 0.8 })
    const petal = new THREE.CircleGeometry(0.021, 7)
    const rng = new Rng(11)
    const petals = new THREE.InstancedMesh(petal, sprig, 170)
    const m4 = new THREE.Matrix4()
    for (let s = 0, k = 0; s < 5; s++) {
      const a = s * 1.26
      const reach = rng.range(0.1, 0.24)
      const c = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0.2, 0),
        new THREE.Vector3(Math.cos(a) * reach * 0.4, 0.42, Math.sin(a) * reach * 0.4),
        new THREE.Vector3(Math.cos(a) * reach, rng.range(0.46, 0.62), Math.sin(a) * reach),
      )
      add(new THREE.TubeGeometry(c, 14, 0.0035, 5), stem, 0.02, 0.731, -0.8)
      for (let i = 0; i < 34; i++, k++) {
        const t = c.getPoint(lerp(0.45, 1, i / 33))
        t.add(new THREE.Vector3(rng.range(-0.028, 0.028), rng.range(-0.02, 0.02), rng.range(-0.028, 0.028)))
        petals.setMatrixAt(
          k,
          m4.compose(
            t,
            new THREE.Quaternion().setFromEuler(new THREE.Euler(rng.range(0, 6), rng.range(0, 6), 0)),
            new THREE.Vector3(1, 1, 1),
          ),
        )
      }
    }
    petals.castShadow = true
    render.add(place(petals, 0.02, 0.731, -0.8))
    const lemon = new SurfaceMaterial({
      color: '#e8b821',
      roughness: 0.5,
      traits: { rim: 0.2, scatter: vec3(0.8, 0.5, 0.1), scatterDepth: 0.02 },
    })
    for (const [x, y, z] of [
      [0.27, 0.76, -0.6],
      [0.2, 0.76, -0.55],
      [0.33, 0.76, -0.68],
    ])
      add(new THREE.SphereGeometry(0.031, 24, 18).scale(1.25, 1, 1), lemon, x, y, z, x * 20)
    const fur = new SurfaceMaterial({ roughness: 0.9, traits: { rim: 0.6, wrap: 0.15 } })
    const l = positionLocal
    const stripes = smoothstep(
      0.35,
      0.62,
      l.x
        .mul(26)
        .add(l.y.mul(19))
        .add(noiseAt(l.xy.mul(2.3)).x.mul(5))
        .sin()
        .mul(0.5)
        .add(0.5),
    )
    const bib = smoothstep(0.02, 0.05, l.x.sub(l.y.mul(0.16)).add(0.0)).mul(smoothstep(0.32, 0.2, l.y))
    // Eyes, nose, and a pale muzzle are drawn onto the fur.
    const face = vec3(l.x, l.y, abs(l.z))
    const spot = (x: number, y: number, z: number, r: number) => smoothstep(r, r * 0.8, length(face.sub(vec3(x, y, z))))
    const pupil = smoothstep(0.0024, 0.0014, length(face.sub(vec3(0.1, 0.353, 0.0262)).mul(vec3(1, 0.3, 1))))
    const eye = spot(0.0985, 0.353, 0.0245, 0.0098)
    const coat = mix(mix(color('#c98242'), color('#8d4f22'), stripes.mul(0.75)), color('#f1e2cb'), max(bib, spot(0.106, 0.325, 0, 0.026)))
    const drawn = mix(mix(coat, color('#2a1a10'), spot(0.0985, 0.353, 0.0245, 0.0122)), mix(color('#a9b43c'), color('#0b0a08'), pupil), eye)
    fur.colorNode = mix(drawn, color('#b5625a'), spot(0.12, 0.337, 0, 0.0062))
    fur.roughnessNode = mix(float(0.9), 0.12, eye)
    add(cat(), fur, 0.78, 0, 0.12, -0.62).scale.setScalar(1.12)
    const env = render.environment
    env.sunDirection.set(0.62, 0.72, 0.56).normalize()
    Object.assign(env.clouds, { cover: 0.1, density: 0.5, cirrus: 0.4 })
    env.sunSoftness = 0.032
    env.rebuildSky()
    if (new URLSearchParams(location.search).has('hard'))
      render.setQuality({ ...render.quality, shadows: { ...render.quality.shadows, soft: false } })
    look([1.05, 1.12, 3.05], [-0.12, 1.02, -1.0], 44)
  },
})
