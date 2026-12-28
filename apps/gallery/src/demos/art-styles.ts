import { looks, perform } from '@gf/anim'
import { hash01, hypot, simplex2, smoothstep } from '@gf/core'
import { buildings, props, rocks } from '@gf/procgen'
import { type StyleName, styles } from '@gf/render'
import { demo } from '../demo.ts'
import { meadowStage, still } from './lib/anim-scene.ts'
import { choices } from './lib/choices.ts'
import { facing } from './lib/showroom.ts'

/** The path from the well to the door, as a distance from its middle. */
const path = (x: number, z: number) => Math.abs(x - 1.5 + Math.sin(z * 0.55) * 0.5 + z * 0.1)

export default demo({
  title: 'Art styles',
  about:
    'One scene and one set of materials under every style. A style is plain data: how light turns to shadow, what color shadows lean toward, rims, ink lines, and color. Click a picture, or add &style=cel.',
  techniques: ['pbr-textures', 'rim-lighting', 'hdri-sky', 'soft-shadows', 'color-grading'],
  // A moment when nobody blinks.
  shotAt: 3.2,
  async setup(ctx) {
    const { game, render, look } = ctx
    const { put, light, land } = await meadowStage(ctx, {
      sun: [-0.62, 0.52, 0.5],
      level: 11,
      grass: 0.17,
      lush: '#7da23f',
      cover: (x, z) =>
        Math.min(
          smoothstep(0.55, 1.05, path(x, z) + simplex2(x * 0.8, z * 0.8, 4) * 0.2),
          smoothstep(1.5, 2.1, hypot(x - 1.95, z + 0.9) + simplex2(x, z, 6) * 0.2),
        ),
      trees: [
        [-4.6, -5.2, 7.5, 2],
        [9.5, -15, 9, 5],
        [-14, -17, 10, 3],
        [-9.5, -21, 11, 4],
        [17, -23, 11, 6],
      ],
      season: 'autumn',
      clouds: 0.42,
    })
    const thing = (name: string, x: number, z: number, yaw: number, o = {}, y = 0) =>
      put(props.make(name, { seed: 3, ...o }), x, z, { yaw, y: land(x, z) + y })

    put(buildings.make({ style: 'cottage', seed: 4 }), 3.6, -8.6, { yaw: Math.PI + 0.32, y: -0.03 })
    thing('well', 1.95, -0.9, 0.5)
    thing('bucket', 1.02, -0.2, 0.4)
    thing('barrel', 5.1, -4.6, 0.2)
    thing('barrel', 5.75, -4.25, 1.1, { variant: 'open' })
    thing('crate', 4.4, -4.35, 0.35)
    thing('anvil', -2.7, -1.75, 0.7)
    thing('grindstone', -3.7, -2.7, -0.5)
    const lamp = props.make('lamp-post', { seed: 2 })
    light(lamp, put(lamp, 3.35, -2.1, { yaw: 2.4 }), { gain: 0.5, reach: 5, most: 1 })
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + 0.6
      const r = 3.4 + hash01(i, 2) * 4
      const [x, z] = [Math.cos(a) * r - 1.5, Math.sin(a) * r - 2.5]
      if (z > 1.5 || path(x, z) < 1.2) continue
      put(rocks.make({ kind: 'boulder', seed: i, size: 0.35 + hash01(i, 3) * 0.5 }), x, z, { yaw: a, y: land(x, z) - 0.06 })
    }

    const def = looks.get('traveler')
    if (!def) throw new Error('The traveler is missing from @gf/anim/cast.')
    const hero = perform(def, { seed: 1 })
    hero.position.set(-0.55, 0, 1.5)
    hero.yaw = facing(-0.55, 1.5, 0.9, 4.4)
    hero.express('smile')
    hero.teleported()
    render.add(hero.object)
    game.system('update', 0, 'page:hero', (dt) => hero.update(dt))
    look([0.3, 1.42, 4.2], [0.22, 1.16, 0], 42)

    const names = Object.keys(styles) as StyleName[]
    const asked = new URLSearchParams(location.search).get('style') as StyleName | null
    choices(ctx, {
      names,
      now: asked && names.includes(asked) ? asked : names[0],
      relit: true,
      show: (name) => render.setStyle(name as StyleName),
    })
    if (still) hero.update(0)
  },
})
