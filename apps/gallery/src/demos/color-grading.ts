import { clamp, hash01, lerp, Order, Rng } from '@gf/core'
import { type GradeProfile, mixGrades, noiseAt, SurfaceMaterial, styles } from '@gf/render'
import { abs, attribute, fract, max, mix, positionLocal, positionWorld, sin, smoothstep, vec2, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { boat } from './lib/boat.ts'
import { house } from './lib/house.ts'
import { color, moving, oak, place, rolling, traveler } from './lib/props.ts'
import { pool } from './lib/water.ts'

const base = styles.painterly.grade
const grade = (g: Partial<GradeProfile>): GradeProfile => ({ ...base, ...g })

/** One finished frame, seven meanings. */
const GRADES: Record<string, GradeProfile> = {
  'as shot': grade({}),
  memory: grade({
    temperature: 0.42,
    contrast: 0.96,
    saturation: 1.02,
    shadows: '#6b4038',
    highlights: '#ffd791',
    splitTone: 0.42,
    bloom: { strength: 0.6, radius: 0.75, threshold: 1.1 },
    vignette: 0.3,
  }),
  storybook: grade({
    saturation: 1.3,
    vibrance: 0.45,
    contrast: 1.05,
    shadows: '#3b3f9c',
    highlights: '#fff2b5',
    splitTone: 0.26,
    vignette: 0.1,
  }),
  adventure: grade({ contrast: 1.14, saturation: 1.1, shadows: '#0c4a5e', highlights: '#ffae6b', splitTone: 0.5, vignette: 0.28 }),
  'cold dawn': grade({ temperature: -0.55, saturation: 0.72, contrast: 1.02, shadows: '#1d3a78', highlights: '#dfeaff', splitTone: 0.42 }),
  dread: grade({
    temperature: -0.12,
    saturation: 0.58,
    contrast: 1.24,
    vibrance: 0,
    shadows: '#0e3a33',
    highlights: '#dde2a0',
    splitTone: 0.5,
    vignette: 0.5,
    grain: 0.04,
  }),
  silver: grade({ saturation: 0.16, vibrance: 0, contrast: 1.3, splitTone: 0.1, vignette: 0.34, grain: 0.05 }),
}

/** Pass `&grade=dread` to open with another look. Click a frame to fade to it. */
export default demo({
  title: 'Color grading',
  about: 'The same finished frame, regraded. Color tells the viewer what to feel before anything happens.',
  techniques: ['color-grading'],
  setup({ game, render, look }) {
    // A canal between two rows of houses, with a bridge and a tower beyond.
    pool(render, { size: 150, y: 0, tint: '#17323a', roughness: 0.05, ripple: 0.8, height: 0.03 })
    const at = positionWorld
    const stone = new SurfaceMaterial({ roughness: 0.88, traits: { rim: 0.15 } })
    const row = at.y.div(0.27)
    const brick = vec2(at.z.add(at.x).div(0.62).add(row.floor().mul(0.5)), row)
    const joint = max(
      smoothstep(0.86, 0.96, abs(fract(brick.x).sub(0.5)).mul(2)),
      smoothstep(0.78, 0.94, abs(fract(brick.y).sub(0.5)).mul(2)),
    )
    const each = noiseAt(brick.floor().mul(vec2(0.0713, 0.0391)), 0).w
    const wet = smoothstep(0.5, 0.05, at.y)
    stone.colorNode = mix(mix(color('#8f8576'), color('#bcae98'), each), color('#5c544b'), joint.mul(0.7)).mul(wet.mul(-0.5).add(1))
    const paving = new SurfaceMaterial({ roughness: 0.85, traits: { rim: 0 } })
    paving.colorNode = mix(color('#8b7f70'), color('#b6a68f'), noiseAt(at.xz.div(1.7)).x)
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const o = new THREE.Mesh(g, m)
      o.position.set(x, y, z)
      o.castShadow = o.receiveShadow = true
      render.add(o)
      return o
    }
    const plasters = ['#d9b27c', '#c98a6a', '#e0cfae', '#9fb0a0', '#c7756a', '#b9a7b8', '#dcc58f', '#8fa6b4']
    const flaps = ['#2f6b66', '#7c2f34', '#35507e', '#59713e', '#b0762c']
    for (const s of [-1, 1]) {
      mesh(new THREE.BoxGeometry(9, 2.2, 92), paving, s * 9.3, -0.18, -36)
      mesh(new THREE.BoxGeometry(0.42, 2.34, 92), stone, s * 4.75, -0.14, -36)
      let z = s > 0 ? -1.6 : -3.4
      for (let i = 0; i < 12; i++) {
        const w = lerp(3.8, 5.6, hash01(i, s + 21))
        z -= w / 2
        const h = house({
          w: w - 0.05,
          d: 4.2,
          floors: i === 3 ? 4 : hash01(i, s + 33) < 0.4 ? 2 : 3,
          plaster: plasters[(i * 3 + (s > 0 ? 2 : 0)) % plasters.length],
          seed: i * 17 + s * 5 + 40,
          glow: 0.9,
          lit: 0.2,
          shutters: flaps[(i * 2 + (s > 0 ? 1 : 0)) % flaps.length],
        })
        render.add(place(h, s * 9.1, 0.92, z, 1, -s * (Math.PI / 2)))
        z -= w / 2
      }
    }
    const span = new THREE.Shape()
    span.moveTo(-5.6, 0.4)
    for (let i = 0; i <= 30; i++) {
      const x = lerp(-5.6, 5.6, i / 30)
      span.lineTo(x, 1.15 + 2.55 * (1 - (x / 5.6) ** 2))
    }
    span.lineTo(5.6, 0.4)
    const under = new THREE.Path()
    for (let i = 0; i <= 30; i++) {
      const a = Math.PI * (i / 30)
      const [x, y] = [Math.cos(a) * 3.9, 0.05 + Math.sin(a) * 2.75]
      if (i === 0) under.moveTo(x, y)
      else under.lineTo(x, y)
    }
    span.lineTo(3.9, 0.4)
    for (const p of under.getPoints()) span.lineTo(p.x, Math.max(0.05, p.y))
    span.lineTo(-3.9, 0.4)
    mesh(
      new THREE.ExtrudeGeometry(span, {
        depth: 2.4,
        bevelEnabled: true,
        bevelSize: 0.05,
        bevelThickness: 0.05,
        bevelSegments: 1,
        curveSegments: 24,
      }),
      stone,
      0,
      0,
      -20.5,
    )
    for (const z of [-18.1, -20.5]) {
      const rail = new THREE.CatmullRomCurve3(
        Array.from(
          { length: 21 },
          (_, i) => new THREE.Vector3(lerp(-5.4, 5.4, i / 20), 1.98 + 2.55 * (1 - (lerp(-5.4, 5.4, i / 20) / 5.6) ** 2), z),
        ),
      )
      mesh(new THREE.TubeGeometry(rail, 60, 0.11, 8), stone, 0, 0, 0)
      for (let i = 0; i < 17; i++) {
        const x = lerp(-5, 5, i / 16)
        mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.86, 8), stone, x, 1.55 + 2.55 * (1 - (x / 5.6) ** 2), z)
      }
    }
    render.add(place(traveler('#b1402f', '#f2e4c6'), 0.9, 3.63, -19.2, 1, 0.3))
    // A bell tower on the axis of the canal.
    const tower = new SurfaceMaterial({ roughness: 0.9, traits: { rim: 0.2 } })
    tower.colorNode = mix(color('#b98f6c'), color('#d9bd92'), noiseAt(at.xy.div(4.3)).x)
    const roof = new SurfaceMaterial({ color: '#4f7f76', roughness: 0.6, traits: { rim: 0.4 } })
    mesh(new THREE.BoxGeometry(5.2, 26, 5.2), tower, -1.6, 13, -78)
    mesh(new THREE.BoxGeometry(6, 1.1, 6), stone, -1.6, 26.3, -78)
    mesh(new THREE.BoxGeometry(4.3, 5.2, 4.3), tower, -1.6, 29.2, -78)
    for (const [x, z] of [
      [-1.6, -75.8],
      [-3.8, -78],
      [0.6, -78],
    ])
      mesh(
        new THREE.BoxGeometry(x === -1.6 ? 1.7 : 0.1, 3.1, x === -1.6 ? 0.1 : 1.7),
        new SurfaceMaterial({ color: '#2a2024', roughness: 1 }),
        x,
        29.1,
        z,
      )
    mesh(new THREE.ConeGeometry(3.7, 9.5, 4).rotateY(Math.PI / 4), roof, -1.6, 36.5, -78)
    // Hills beyond the town.
    const far = new SurfaceMaterial({ color: '#6f8a62', roughness: 1, traits: { rim: 0 } })
    const hills = new THREE.PlaneGeometry(900, 260, 120, 20).rotateX(-Math.PI / 2)
    const hp = hills.attributes.position
    for (let i = 0; i < hp.count; i++) hp.setY(i, Math.max(0, 1 - (hp.getZ(i) / 130) ** 2) * (34 + rolling(hp.getX(i), 3, 70, 2) * 17))
    hills.computeVertexNormals()
    mesh(hills, far, 0, -3, -300)
    for (const [x, z, turn, a, b] of [
      [-3.45, -4.4, 1.5, '#26424a', '#3f7076'],
      [3.4, -8.2, 1.62, '#5a2a24', '#a3483a'],
      [-3.4, -12.6, 1.55, '#3b2a22', '#7a5638'],
      [3.35, -14.4, 1.5, '#3f4a2c', '#74834a'],
    ] as const)
      render.add(place(boat(a, b), x, -0.05, z, 1, turn))
    render.add(place(oak(5.4, 3, '#3f6430', '#a3b455'), 6.35, 0.92, 1.4))
    // Bunting across the water.
    const rng = new Rng(8)
    const t = render.environment.u.time
    for (const [z, y] of [
      [-7.4, 5.7],
      [-13.6, 6.3],
    ]) {
      const line = new THREE.CatmullRomCurve3(
        Array.from({ length: 9 }, (_, i) => new THREE.Vector3(lerp(-7, 7, i / 8), y - (1 - (i / 4 - 1) ** 2) * 1.1, z)),
      )
      mesh(new THREE.TubeGeometry(line, 40, 0.012, 5), new SurfaceMaterial({ color: '#2b2422' }), 0, 0, 0)
      for (let i = 0; i < 19; i++) {
        const c = rng.pick(['#c23b35', '#f1c04a', '#2f8f8a', '#f4ead6', '#3f5fa8', '#e07b3a'])
        const cloth = new SurfaceMaterial({ side: THREE.DoubleSide, roughness: 0.8, traits: { rim: 0.2, translucency: color(c).mul(0.9) } })
        cloth.colorNode = color(c)
        const k = positionLocal.y.negate()
        cloth.positionNode = moving(
          positionLocal.add(
            vec3(
              0,
              0,
              sin(t.mul(2.6).add(attribute('sway', 'float')))
                .mul(k)
                .mul(0.35),
            ),
          ),
        )
        const p = line.getPointAt((i + 0.7) / 19.4)
        const flag = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-0.2, 0, 0),
          new THREE.Vector3(0, -0.52, 0),
          new THREE.Vector3(0.2, 0, 0),
        ])
        flag.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
        flag.setAttribute('sway', new THREE.Float32BufferAttribute(new Array(3).fill(p.x * 1.7), 1))
        mesh(flag, cloth, p.x, p.y, p.z).receiveShadow = false
      }
    }
    const env = render.environment
    env.sunDirection.set(-0.62, 0.4, 0.42).normalize()
    Object.assign(env.clouds, { cover: 0.42, density: 1, cirrus: 0.6 })
    Object.assign(env.fog, { density: 0.0011, height: 60 })
    env.rebuildSky()

    const names = Object.keys(GRADES)
    let now = new URLSearchParams(location.search).get('grade') ?? 'adventure'
    if (!GRADES[now]) now = names[0]
    let shown = GRADES[now]
    let from = shown
    let fade = 1
    const bar = document.createElement('div')
    bar.style.cssText =
      'position:absolute;left:0;right:0;bottom:16px;display:flex;justify-content:center;gap:10px;padding:0 16px;font:500 11.5px/1 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c;letter-spacing:.03em'
    const frames = names.map((name) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.style.cssText = 'all:unset;cursor:pointer;pointer-events:auto;text-align:center;flex:0 1 128px'
      const picture = document.createElement('img')
      picture.alt = ''
      picture.style.cssText =
        'display:block;width:100%;aspect-ratio:16/9;border-radius:6px;margin-bottom:7px;background:#0006;transition:box-shadow .3s'
      b.append(picture, name)
      b.onclick = () => {
        from = shown
        fade = 0
        now = name
        mark()
      }
      bar.append(b)
      return { name, picture }
    })
    const mark = () => {
      for (const f of frames)
        f.picture.style.boxShadow = f.name === now ? '0 0 0 2px #fff,0 6px 18px #000a' : '0 0 0 1px #ffffff45,0 4px 12px #0007'
    }
    mark()
    document.getElementById('ui')?.append(bar)
    render.pipeline.setGrade(shown)
    game.system('update', 0, 'grade:fade', () => {
      if (fade >= 1) return
      fade = clamp(fade + game.time.realDt / 0.9, 0, 1)
      shown = mixGrades(from, GRADES[now], fade * fade * (3 - 2 * fade))
      render.pipeline.setGrade(shown)
    })
    // Take the little pictures from the real thing, once it has settled.
    let wait = 2
    game.system('render', Order.render.after, 'grade:frames', () => {
      if (wait-- !== 0) return
      const source = render.renderer.domElement
      for (const f of frames) {
        render.pipeline.setGrade(GRADES[f.name])
        render._draw()
        f.picture.src = source.toDataURL('image/jpeg', 0.8)
      }
      render.pipeline.setGrade(shown)
    })
    look([1.15, 2.15, 6.6], [-0.35, 3.5, -16], 50)
  },
})
