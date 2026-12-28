import { hypot } from '@gf/core'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { type DemoContext, demo } from '../demo.ts'
import { land, meadow, pine, place, rock, rolling, stoneMaterial, traveler } from './lib/props.ts'
import { uiStage } from './lib/ui-stage.ts'

const height = (x: number, z: number) => rolling(x, z, 34, 7) * 1.4 * Math.min(1, hypot(x, z) / 12)

/** Two people and a lantern, just after sunset. */
function meeting({ game, render, look }: DemoContext) {
  render.add(land({ size: 240, segments: 80, height, grass: '#566b48', dry: '#8d8258' }))
  render.add(meadow({ count: 2600, x: [-12, 12], z: [-22, 1], height, where: (x, z) => Math.min(1, hypot(x, z + 1) / 5), size: 0.4 }))
  const stone = stoneMaterial('#7d7c76', '#616f48')
  for (const [x, z, s] of [
    [-2.7, -3.2, 0.7],
    [3.6, -5.5, 1.2],
    [4.9, -4.6, 0.5],
  ])
    render.add(place(rock(s, x * 5, stone), x, height(x, z) + s * 0.2, z))
  for (const [x, z, h] of [
    [-9, -17, 10],
    [-13, -20, 12],
    [-6, -24, 11],
    [7, -19, 11],
    [12, -22, 13],
    [2.5, -29, 12],
    [16, -17, 9],
  ])
    render.add(place(pine(h, x + h), x, height(x, z) - 0.2, z))
  const speaker = traveler('#5b4a6e', '#d9c8a0')
  render.add(place(speaker, -0.42, 0, -0.7, 1, Math.PI - 0.32))
  render.add(place(traveler('#3d5a80', '#e9dcc0'), 0.98, 0, 1.35, 1, 0.42))

  const glow = new SurfaceMaterial({ color: '#000000', emissive: '#ffb45e', emissiveIntensity: 9 })
  const iron = new SurfaceMaterial({ color: '#2a2622', roughness: 0.5, metalness: 0.8 })
  const lamp = new THREE.Group()
  lamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.15, 12), glow))
  for (const y of [-0.095, 0.095]) lamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.025, 12), iron).translateY(y))
  const light = new THREE.PointLight('#ffb266', 5, 9, 1.7)
  lamp.add(light)
  render.add(place(lamp, -1.18, 1.02, -0.45))
  render.add(place(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.92, 10).translate(0, 0.46, 0), iron), -1.18, 0, -0.45))
  let t = 0
  game.system('update', 40, 'demo:lantern', (dt) => {
    t += dt
    light.intensity = 5 + Math.sin(t * 9) * 0.25 + Math.sin(t * 23.7) * 0.2
    // Breathing, and a slight lean toward whoever is listening.
    speaker.scale.y = 1 + Math.sin(t * 1.7) * 0.004
    speaker.rotation.x = Math.sin(t * 0.6) * 0.012
  })
  render.environment.setTimeOfDay(18.4)
  look([0.72, 1.7, 2.75], [-0.16, 1.4, -0.7], 31)
}

export default demo({
  title: 'Dialogue',
  about:
    'A conversation with choices, skill checks, and a history. Text pauses where a speaker would. Press Enter or click to go on, R for the history, F to let it run by itself.',
  techniques: ['ui', 'dialogue'],
  shotAt: 1,
  async setup(ctx) {
    meeting(ctx)
    const ui = await uiStage(ctx)
    ui.screens.open('dialogue')
    // Pictures show the moment of choice.
    if (new URLSearchParams(location.search).has('shot')) ui.menus.dialogue.actions.skip()
  },
})
