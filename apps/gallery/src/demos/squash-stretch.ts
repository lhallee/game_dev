import { hypot } from '@gf/core'
import { weapons } from '@gf/procgen'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { Overlay } from './lib/anim-overlay.ts'
import { panel } from './lib/anim-panel.ts'
import { meadowStage, still } from './lib/anim-scene.ts'
import { Spar } from './lib/anim-spar.ts'

const query = new URLSearchParams(location.search)
/** Middle of each half of the picture. */
const HALF = 2.6

export default demo({
  title: 'Squash and stretch',
  about: 'The same jump, dash, landing, and blow, stiff on the left and alive on the right.',
  techniques: ['squash-stretch'],
  // Just after the sword connects.
  shotAt: 3.07,
  async setup(ctx) {
    const { game, look } = ctx
    await meadowStage(ctx, {
      sun: [-0.45, 0.62, 0.64],
      hour: 9.5,
      level: 12,
      cover: (x, z) => {
        // A trampled ring to fight in.
        const d = hypot(x * 0.42, z) - 2.1 + Math.sin(x * 2.3) * 0.12 + Math.sin(z * 3.1 + x) * 0.1
        return Math.min(1, Math.max(0, d * 1.4))
      },
      lush: '#6d9a3f',
      earth: '#a08762',
      trees: [
        [-9, -12, 10, 3],
        [-3, -17, 12, 6],
        [6.5, -13, 9, 1],
        [14, -16, 11, 8],
        [-18, -14, 12, 4],
      ],
    })
    const surfaces = game.service('surfaces')
    const spar = new Spar(
      game,
      [
        { x: -HALF, squash: 0 },
        { x: HALF, squash: 1 },
      ],
      () => surfaces.mesh(weapons.make({ type: 'claymore', length: 1.6, seed: 4 })),
    )
    look([0.25, 1.95, 10.6], [0.25, 1.52, 0], 30)

    const page = panel(
      'Squash and stretch',
      'Bodies draw out as they leave the ground or dash, and flatten when they land or are struck, always keeping their volume. The dashed lines show how tall each one stands at rest.',
    )
    const overlay = new Overlay(ctx, (o) => {
      const { g, unit } = o
      const top = o.at(new THREE.Vector3(0, 3.6, 0))
      const foot = o.at(new THREE.Vector3(0, 0, 0))
      if (top && foot) {
        g.fillStyle = 'rgba(255,255,255,.5)'
        g.fillRect(top[0] - 0.75 * unit, top[1], 1.5 * unit, foot[1] - top[1])
      }
      for (const [x, text] of [
        [-HALF, 'Without'],
        [HALF, 'With'],
      ] as const) {
        const at = o.at(new THREE.Vector3(x, 0, 1.2))
        if (!at) continue
        g.font = `650 ${19 * unit}px system-ui, sans-serif`
        g.textAlign = 'center'
        g.fillStyle = '#fff'
        g.shadowColor = 'rgba(4,8,18,.8)'
        g.shadowBlur = 8 * unit
        g.fillText(text, at[0], at[1] + 20 * unit)
        g.shadowBlur = 0
        g.textAlign = 'left'
      }
      if (!lines) return
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      for (const pair of spar.pairs)
        for (const e of [pair.hero, pair.wolf]) {
          const body = spar.body(e)
          if (!body) continue
          const { x, y, z } = body.position
          const half = e === pair.hero ? 0.34 : 0.6
          o.line(a.set(x - half, y + body.height, z), b.set(x + half, y + body.height, z), 'rgba(255,255,255,.85)', 1.6, [5, 5])
        }
    })
    let lines = !query.has('plain')

    page.slider('Strength', { min: 0, max: 3, step: 0.1, value: 1, unit: '×' }, (v) => {
      spar.strength = v
    })
    if (query.has('strength')) spar.strength = Number(query.get('strength'))
    page.choice({ '1': 'Full speed', '0.5': '1/2', '0.25': '1/4', '0.1': '1/10' }, '0.25', (v) => {
      game.time.baseScale = Number(v)
    })
    page.toggle('Height at rest', lines, (on) => {
      lines = on
    })
    page.button('Again', () => spar.restart())
    if (!still) game.time.baseScale = 0.25
    void overlay

    // Bodies are made on the first frames. Begin once everyone is there.
    let begun = false
    game.system('update', 0, 'page:begin', () => {
      if (begun || spar.pairs.some((p) => !spar.body(p.hero) || !spar.body(p.wolf))) return
      begun = true
      spar.restart()
    })
  },
})
