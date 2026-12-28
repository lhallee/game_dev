import { hash01, Order } from '@gf/core'
import type { Magic } from '@gf/magic'
import { biomeOf, defineBiome, plantsModule } from '@gf/world'
import { Raycaster, Vector2, Vector3 } from 'three'
import { type DemoContext, demo } from '../demo.ts'
import { groundHeight, PLACES, type Theater, theater, WATER } from './lib/theater.ts'

const params = new URLSearchParams(location.search)

/** What each number key pours. */
const ELEMENTS: { name: string; color: string; pour(m: Magic, at: Vector3, strength: number): void }[] = [
  { name: 'Fire', color: '#ff9a4a', pour: (m, p, k) => m.paint(p.x, p.z, 2.4, { heat: k }) },
  { name: 'Frost', color: '#a8e4ff', pour: (m, p, k) => m.paint(p.x, p.z, 4, { frost: k }) },
  { name: 'Water', color: '#5aa8ff', pour: (m, p, k) => m.paint(p.x, p.z, 3.4, { wet: k }) },
  { name: 'Growth', color: '#9be36a', pour: (m, p, k) => m.paint(p.x, p.z, 3.6, { growth: k }) },
  { name: 'Lightning', color: '#d9ccff', pour: (m, p, k) => k >= 1 && strike(m, p) },
]

/** A bolt out of the sky, and the current it leaves in whatever conducts. */
function strike(m: Magic, at: Vector3) {
  const [dx, dz] = [(hash01(at.x, at.z, 1) - 0.5) * 12, (hash01(at.x, at.z, 2) - 0.5) * 12]
  m.vfx
    .spawn({ at, palette: 'lightning', seconds: 1 })
    .bolt({ at: [dx, 46, dz], to: [-dx, -46, -dz], width: 0.7, branches: 9, arc: 0.08, jag: 0.15, life: 0.5, strikes: 4, hold: 0.07 })
    .flare({
      size: [
        [0, 7],
        [1, 1],
      ],
      style: 'burst',
      life: 0.3,
    })
    .light({
      at: [0, 3, 0],
      bright: [
        [0, 3],
        [0.3, 1],
        [0.45, 2.2],
        [1, 0],
      ],
      reach: 44,
      life: 0.7,
      priority: 2,
    })
    .sound('thunder/near')
    .shake(0.4)
  m.shock(at, 1, 16)
}

/** Where the caster stands, and which way they face: the lake on one hand, and the fire on the other. */
const HERE: [x: number, z: number, yaw: number] = [5, 12.5, -0.66]

/** One afternoon by the lake, in order. Times are in seconds, and the page starts over when it's done. */
const SCRIPT: [time: number, act: (m: Magic) => void][] = [
  [
    0.1,
    (m) => {
      for (const z of [-15, -11, -7, -3]) m.paint(-10 + hash01(z, 1) * 2, z, 2.2, { heat: 1 })
    },
  ],
  // Wet grass around the caster. The fire has to go around.
  [0.1, (m) => m.paint(HERE[0], HERE[1], 3.6, { wet: 1 })],
  [0.2, (m) => m.paint(5.4, -7.5, 4.2, { growth: 1 })],
  // Thin frost creeps a few meters and stops, where a spell would take the whole lake.
  [0.4, (m) => m.paint(28, -4, 8, { frost: 0.6 })],
  [
    1.6,
    (m) => {
      for (const [x, z] of [
        [9, -14],
        [9.6, -9.5],
        [10.8, -5],
        [12.6, -1],
      ])
        m.paint(x, z, 2.6, { wet: 1 })
    },
  ],
  [7, (m) => m.paint(28, -4, 12, { frost: 0.13 })],
  [9, (m) => m.paint(-9.5, -4.5, 4, { growth: 1, heat: -1 })],
  // Water on the burning front.
  [
    11.2,
    (m) => {
      for (const [x, z] of [
        [6.6, -14.5],
        [8.6, -11.5],
        [9, -3.5],
      ])
        m.paint(x, z, 2.6, { wet: 0.9 })
    },
  ],
  [12, (m) => strike(m, new Vector3(28, WATER, -17))],
  [13, (m) => m.paint(HERE[0], HERE[1], 3.6, { wet: 1 })],
]
const AGAIN = 34

/** Tall dry grass and wildflowers, with no trees in the way of the view. */
const meadow = defineBiome({
  ...biomeOf('prairie'),
  name: 'lakeside meadow',
  layers: biomeOf('prairie').layers.filter((l) => l.name === 'herbs'),
})

export default demo({
  title: 'Element interplay',
  about:
    'Fire runs with the wind, flares in the roots, and goes up in steam at the wet shore. Ice covers the lake and stops the lightning that water carries, and what burned turns green again. Hold 1 to 5 to pour each element where you point.',
  techniques: ['element-interplay'],
  shotAt: 12.12,
  /** `?land=0` draws plain hills, which is many times faster. */
  async setup(ctx) {
    const env = ctx.render.environment
    env.wind.direction.set(1, -0.12)
    env.wind.speed = 7
    const land = params.get('land') !== '0'
    const stage = await theater(ctx, {
      hour: 17.7,
      bias: -0.1,
      caster: HERE,
      targets: [],
      tower: false,
      wood: false,
      land,
    })
    ctx.look([-3.4, 8.4, 18.5], [14.5, 0, -9.5], 56)
    if (land) {
      // Something for the elements to act on: grass burns off, bends in the wind, and comes back green.
      await ctx.game.use(plantsModule({ biome: meadow, season: 'autumn', seed: 7, lowReach: 40 }))
      stage.magic.trees = ctx.game.service('plants')
      await ctx.game.service('plants').settled()
    }
    const show = new Show(stage)
    ctx.game.system('fixed', Order.fixed.intent, 'elements:script', (dt) => show.step(dt))
    if (!params.has('shot')) pouring(ctx, stage, show)
  },
})

class Show {
  private readonly stage: Theater
  private t = 0
  private next = 0
  /** Someone is pouring, so the script stays out of the way. */
  busy = false

  constructor(stage: Theater) {
    this.stage = stage
  }
  step(dt: number) {
    if (this.busy) return
    while (this.next < SCRIPT.length && this.t >= SCRIPT[this.next][0]) SCRIPT[this.next++][1](this.stage.magic)
    this.t += dt
    if (this.t > AGAIN) this.restart()
  }
  restart() {
    this.stage.reset()
    this.t = this.next = 0
    this.busy = false
  }
}

/** Hold a number to pour that element under the pointer. */
function pouring({ game, render }: DemoContext, { magic }: Theater, show: Show) {
  const canvas = render.renderer.domElement as HTMLCanvasElement
  const mouse = new Vector2()
  const ray = new Raycaster()
  let held = -1
  let fresh = false
  canvas.addEventListener(
    'pointermove',
    (e) => void mouse.set((e.offsetX / canvas.clientWidth) * 2 - 1, 1 - (e.offsetY / canvas.clientHeight) * 2),
  )
  window.addEventListener('keydown', (e) => {
    const n = Number(e.code.replace('Digit', '')) - 1
    if (e.code === 'KeyR') show.restart()
    if (e.repeat || !(n in ELEMENTS)) return
    held = n
    fresh = show.busy = true
  })
  window.addEventListener('keyup', (e) => {
    if (e.code === `Digit${held + 1}`) held = -1
  })
  const help = document.createElement('p')
  help.style.cssText =
    'position:absolute;left:0;right:0;bottom:20px;margin:0;text-align:center;font:500 14px/1.6 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c;pointer-events:none'
  for (const [i, e] of ELEMENTS.entries())
    help.append(
      Object.assign(document.createElement('span'), { textContent: `${i + 1} ${e.name}`, style: `color:${e.color};margin:0 10px` }),
    )
  help.append(Object.assign(document.createElement('span'), { textContent: 'R Start over', style: 'margin:0 10px;opacity:.75' }))
  document.getElementById('ui')?.append(help)

  const at = new Vector3()
  game.system('fixed', Order.fixed.intent + 1, 'elements:pour', (dt) => {
    if (held < 0) return
    ray.setFromCamera(mouse, render.camera)
    const eye = render.view.position
    for (let d = 1; d < 160; d += 0.5) {
      at.copy(eye).addScaledVector(ray.ray.direction, d)
      const lake = Math.hypot(at.x - PLACES.lake.x, at.z - PLACES.lake.z) < 40
      const floor = Math.max(groundHeight(at.x, at.z), lake ? WATER : -99)
      if (at.y > floor) continue
      at.y = floor
      ELEMENTS[held].pour(magic, at, fresh ? 1 : dt * 3)
      break
    }
    fresh = false
  })
}
