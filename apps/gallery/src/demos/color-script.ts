import { hash01, hypot, lerp, smoothstep } from '@gf/core'
import { colorScriptStrip, defineColorScript } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { land, meadow, oak, pine, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'

/** One journey in seven beats. Each has a feeling, and the colors follow from that. */
const journey = defineColorScript({
  'setting out': {
    palette: ['#6fa3c9', '#ffe0a3', '#8c9a86', '#5d7a3a', '#c8432f'],
    sun: { bearing: 78, height: 11 },
    clouds: { cover: 0.36, density: 1, cirrus: 0.8 },
    fog: { density: 0.0006, height: 36, shafts: 1 },
    exposure: -0.15,
    grade: { temperature: 0.05, saturation: 1.1, contrast: 1.1 },
  },
  'high noon': {
    palette: ['#2f7fd0', '#bfe6f2', '#5f93a8', '#6f9c35', '#e0482e'],
    sun: { bearing: -115, height: 54 },
    clouds: { cover: 0.44, density: 1.1, cirrus: 0.4 },
    fog: { density: 0.0001, height: 200, shafts: 0.6 },
    grade: { saturation: 1.18, vibrance: 0.3 },
  },
  'first doubt': {
    palette: ['#8d9a9a', '#c9cfc4', '#7f8f8a', '#56654a', '#a04a3a'],
    sun: { bearing: -60, height: 40 },
    clouds: { cover: 0.95, density: 1.2, cirrus: 0 },
    fog: { density: 0.007, height: 55, shafts: 0.4 },
    sky: '#eef4ea',
    grade: { saturation: 0.74, contrast: 1, temperature: -0.04 },
  },
  ambush: {
    palette: ['#3a0d14', '#f0552a', '#5c1a1c', '#1c0d10', '#ffd27a'],
    sun: { bearing: -9, height: 2.2 },
    clouds: { cover: 0.56, density: 2.2, cirrus: 1 },
    fog: { density: 0.0022, height: 60, shafts: 1.6 },
    sky: '#ffd9d2',
    exposure: -0.75,
    weather: { wind: 14 },
    grade: { contrast: 1.3, saturation: 1.12, shadows: '#3a0a18', highlights: '#ffb05e', splitTone: 0.4, vignette: 0.4 },
  },
  loss: {
    palette: ['#1f3346', '#7f9cb0', '#3c566b', '#1f2f38', '#8a5a5a'],
    sun: { bearing: 160, height: 16 },
    clouds: { cover: 0.98, density: 2, cirrus: 0 },
    fog: { density: 0.012, height: 60, shafts: 0 },
    sky: '#c4d8f0',
    exposure: -0.9,
    weather: { wetness: 0.9, wind: 7 },
    grade: { saturation: 0.6, contrast: 1.12, temperature: -0.16, shadows: '#16294a', splitTone: 0.3, vignette: 0.36 },
  },
  'the gate': {
    palette: ['#141236', '#5c4fa0', '#2b2660', '#12112c', '#8fe0ff'],
    sun: { bearing: 180, height: -40 },
    moon: { bearing: 15.2, height: 12.6 },
    clouds: { cover: 0.26, density: 1, cirrus: 1 },
    fog: { density: 0.003, height: 26, shafts: 2 },
    sky: '#ece2ff',
    exposure: -0.35,
    grade: { saturation: 1.05, shadows: '#2a1a66', highlights: '#b8e4ff', splitTone: 0.3, bloom: { strength: 0.6 } },
  },
  home: {
    palette: ['#8fa8dc', '#ffc9c0', '#b08aa8', '#6f7f5a', '#e8604a'],
    sun: { bearing: 15.2, height: 7.5 },
    clouds: { cover: 0.34, density: 0.8, cirrus: 1 },
    fog: { density: 0.0022, height: 26, shafts: 1.2 },
    sky: '#fff0f2',
    exposure: 0.1,
    grade: { saturation: 1.12, contrast: 1.04, shadows: '#5a4a8a', highlights: '#ffd2c2', splitTone: 0.3 },
  },
})

/** Pass `&beat=<name>` to start on another beat. Click a panel to fade to it. */
export default demo({
  title: 'Color script',
  about: 'The palette of a whole story as data. Each beat sets sky, light, fog, weather, and grade, and the game fades between them.',
  techniques: ['color-script', 'color-grading'],
  setup({ render, look }) {
    const hill = (x: number, z: number) => Math.exp(-(((x - 9) / 17) ** 2) - ((z + 34) / 15) ** 2) * 6.4
    const range = (x: number, z: number) => {
      const d = hypot(x, z)
      return smoothstep(130, 620, d) * (34 + rolling(x, z, 210, 3) * 46) + smoothstep(600, 2200, d) * (210 + rolling(x, z, 760, 8) * 330)
    }
    const trail = (z: number) => Math.sin(z * 0.075) * 3.2 + smoothstep(-4, -34, z) * 9
    const onTrail = (x: number, z: number) => Math.exp(-(((x - trail(z)) / 1.1) ** 2)) * smoothstep(-39, -30, z)
    const height = (x: number, z: number) => hill(x, z) + range(x, z) + rolling(x, z, 26, 5) * 0.55 - onTrail(x, z) * 0.16
    render.add(land({ size: 7000, segments: 230, height, grass: '#5d8038', dry: '#a59a4c', rock: '#77706c' }))

    // An old gate on the rise.
    const stone = stoneMaterial('#b3a899', '#6d7a45')
    const gate = new THREE.Group()
    const block = (w: number, h: number, d: number, x: number, y: number, tilt = 0) => {
      const g = new THREE.BoxGeometry(w, h, d, 6, 12, 6)
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) {
        const k = 1 + rolling(p.getX(i) * 3 + x, p.getY(i) * 2 + p.getZ(i) * 3, 2.5, 4) * 0.07 - (p.getY(i) / h + 0.5) * 0.1
        p.setX(i, p.getX(i) * k)
        p.setZ(i, p.getZ(i) * k)
      }
      g.computeVertexNormals()
      const m = new THREE.Mesh(g, stone)
      m.position.set(x, y, 0)
      m.rotation.z = tilt
      m.castShadow = m.receiveShadow = true
      gate.add(m)
    }
    block(1.9, 9.4, 1.9, -3, 4.4, 0.02)
    block(1.9, 9.4, 1.9, 3, 4.4, -0.025)
    block(9.2, 1.5, 2.2, 0, 9.7, 0.012)
    render.add(place(gate, 9, height(9, -36) - 0.4, -36, 1, -0.16))
    for (const [x, z, s] of [
      [2.8, -34, 1.1],
      [16.4, -33, 1.5],
      [15, -30.5, 0.7],
      [-5.4, -7, 0.9],
      [5.7, -8.5, 0.65],
      [-6.7, -8.2, 0.5],
      [6.4, -2.6, 0.5],
    ])
      render.add(place(rock(s, x * 3 + z, stone), x, height(x, z) + s * 0.15, z))
    render.add(place(oak(11.5, 5, '#3f6130', '#a9b04a'), -11.5, height(-11.5, -23) - 0.3, -23, 1, 0.6))
    for (let i = 0; i < 46; i++) {
      const a = lerp(-2.9, -0.25, hash01(i, 1))
      const r = lerp(62, 210, hash01(i, 2))
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      render.add(place(pine(lerp(9, 17, hash01(i, 3)), i, '#24443a', '#577f56'), x, height(x, z) - 0.4, z))
    }
    render.add(
      meadow({
        count: 9000,
        x: [-20, 20],
        z: [-34, 3.5],
        height,
        where: (x, z) => 0.95 - onTrail(x, z) * 1.6,
        size: 0.46,
        dark: '#40602c',
        light: '#b9b358',
      }),
    )
    render.add(place(traveler(), trail(-6.5) + 0.05, height(trail(-6.5), -6.5), -6.5, 1, -0.4))

    const colors = render.playColorScript(journey)
    const asked = new URLSearchParams(location.search).get('beat') as keyof typeof journey | null
    colors.goTo(asked && asked in journey ? asked : 'the gate')
    const strip = document.createElement('div')
    strip.style.cssText =
      'position:absolute;left:24px;right:24px;bottom:16px;padding:10px 12px 4px;border-radius:12px;background:#0b0a12b0;backdrop-filter:blur(8px)'
    const draw = () => {
      strip.innerHTML = colorScriptStrip(journey, { width: 1220, height: 128, current: colors.current ?? '' })
      const svg = strip.firstElementChild as SVGElement
      svg.style.cssText = 'display:block;width:100%;height:auto'
    }
    draw()
    strip.addEventListener('click', (e) => {
      const beat = (e.target as Element).closest('[data-beat]')?.getAttribute('data-beat')
      if (!beat) return
      colors.goTo(beat as keyof typeof journey, 3)
      draw()
    })
    document.getElementById('ui')?.append(strip)
    look([-1.6, height(-1.6, 3.4) + 1.75, 3.4], [2.6, 3.6, -22], 54)
  },
})
