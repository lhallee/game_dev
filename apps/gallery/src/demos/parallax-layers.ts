import { defineColorScript, ParallaxScene } from '@gf/render'
import { demo } from '../demo.ts'

/** The same layers under different skies. Pass `&look=night` or `&look=noon`. */
const looks = defineColorScript({
  dusk: {
    sun: { bearing: 11.5, height: 3.1 },
    clouds: { cover: 0.34, density: 1.3, cirrus: 1 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 5 },
    exposure: -0.55,
    grade: { saturation: 1.14, contrast: 1.12, shadows: '#2b3a78', highlights: '#ffd9a8', splitTone: 0.24, vignette: 0.26 },
  },
  night: {
    sun: { bearing: 180, height: -40 },
    moon: { bearing: 9.5, height: 7.6 },
    clouds: { cover: 0.28, density: 1, cirrus: 0.9 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 4 },
    exposure: 0.2,
    grade: { saturation: 1.05, shadows: '#1c2a66', highlights: '#cfe6ff', splitTone: 0.22, vignette: 0.3 },
  },
  noon: {
    sun: { bearing: -70, height: 46 },
    clouds: { cover: 0.44, density: 1.1, cirrus: 0.5 },
    fog: { density: 0.000012, height: 900, dust: 0, shafts: 0.4 },
    weather: { wind: 6 },
    grade: { saturation: 1.12, vibrance: 0.25 },
  },
})

export default demo({
  title: 'Parallax layers',
  about:
    'A title screen with no art files. Every ridge, tree, tower, and bank of mist is a flat layer drawn from code, set at its real distance.',
  techniques: ['parallax-layers', 'color-script'],
  shotAt: 3,
  setup({ render }) {
    const asked = new URLSearchParams(location.search).get('look') as keyof typeof looks | null
    render.playColorScript(looks).goTo(asked && asked in looks ? asked : 'dusk')
    new ParallaxScene(render, {
      fov: 32,
      layers: [
        {
          kind: 'ridge',
          depth: 9000,
          base: 0.45,
          height: 0.27,
          peaks: 4,
          roughness: 0.62,
          snow: 0.6,
          haze: 0.66,
          mist: 0.9,
          color: '#4a5870',
          seed: 12,
        },
        { kind: 'mist', depth: 8000, base: 0.43, height: 0.09, amount: 0.8, drift: 0.12 },
        {
          kind: 'ridge',
          depth: 5200,
          base: 0.37,
          height: 0.2,
          peaks: 6,
          roughness: 0.55,
          haze: 0.5,
          mist: 0.9,
          color: '#3d4f5e',
          seed: 31,
        },
        { kind: 'birds', depth: 2600, base: 0.66, height: 0.1, x: 0.02, count: 13, haze: 0.25, mist: 0, drift: 1.6, color: '#1b2028' },
        { kind: 'castle', depth: 3000, base: 0.31, height: 0.38, x: 0.2, towers: 8, haze: 0.3, mist: 0.75, color: '#3a4048', seed: 5 },
        { kind: 'mist', depth: 2700, base: 0.32, height: 0.1, amount: 0.95, drift: 0.3 },
        {
          kind: 'ridge',
          depth: 1800,
          base: 0.22,
          height: 0.15,
          peaks: 5,
          roughness: 0.3,
          haze: 0.24,
          mist: 0.75,
          color: '#2f4246',
          seed: 8,
        },
        {
          kind: 'forest',
          depth: 1000,
          base: 0.15,
          height: 0.08,
          tree: 0.095,
          count: 120,
          haze: 0.13,
          mist: 0.7,
          color: '#223a3a',
          seed: 2,
        },
        { kind: 'mist', depth: 700, base: 0.14, height: 0.11, amount: 0.8, drift: 0.7 },
        {
          kind: 'forest',
          depth: 280,
          base: -0.02,
          height: 0.07,
          tree: 0.3,
          count: 30,
          clearing: 0.62,
          haze: 0.03,
          mist: 0.3,
          color: '#14262a',
          seed: 9,
        },
        {
          kind: 'ridge',
          depth: 62,
          base: -0.04,
          height: 0.17,
          peaks: 1,
          roughness: 0.08,
          x: -0.24,
          haze: 0,
          mist: 0,
          grass: 1,
          color: '#0d191c',
          seed: 4,
        },
        { kind: 'figure', depth: 61, base: 0.118, height: 0.19, x: -0.2, haze: 0, mist: 0, color: '#3a1c1e' },
        { kind: 'tree', depth: 36, base: -0.06, height: 1.02, x: -0.5, lean: 0.55, haze: 0, mist: 0, color: '#0b1416', seed: 21 },
      ],
    })
    const title = document.createElement('div')
    title.style.cssText =
      'position:absolute;left:0;right:0;top:13%;text-align:center;color:#fff6e6;font-family:"Cormorant Garamond","Palatino Linotype",Palatino,"Liberation Serif",Georgia,serif;text-shadow:0 2px 28px #1a1030aa'
    title.innerHTML =
      '<div style="font-size:clamp(34px,7.4vw,96px);letter-spacing:.2em;margin-right:-.2em;line-height:1">LANTERN ROAD</div>'
    const hint = document.createElement('div')
    hint.style.cssText = `${title.style.cssText};top:auto;bottom:7%;font-size:clamp(11px,1.35vw,18px);letter-spacing:.42em;opacity:.85`
    hint.textContent = 'PRESS ANY KEY'
    document.getElementById('ui')?.append(title, hint)
  },
})
