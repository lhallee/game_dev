import { hash01, simplex2, smoothstep } from '@gf/core'
import { type PropOptions, procgenModule, props, rocks, weapons } from '@gf/procgen'
import { Flora } from '@gf/procgen/flora/index'
import { vfxModule } from '@gf/vfx'
import { demo } from '../demo.ts'
import { place, rolling } from './lib/props.ts'
import { facing, field, showroom } from './lib/showroom.ts'

const q = new URLSearchParams(location.search)

export default demo({
  title: 'Props',
  about:
    'A camp made of generated things: more than a hundred recipes for furniture, food, tools, carts, lights, and signs. Each takes a seed, an age, and a color, and comes apart when hit.',
  techniques: ['pbr-textures', 'ambient-occlusion', 'procedural-instancing'],
  shotAt: 1.6,
  async setup(ctx) {
    const { game, render, look } = ctx
    await game.use(procgenModule())
    await game.use(vfxModule())
    const vfx = game.service('vfx')
    const { put, light, points } = showroom(ctx)
    const { environment: env } = render
    const seed = Number(q.get('seed') ?? 0)
    const height = (x: number, z: number) => {
      const far = Math.hypot(x, z)
      return rolling(x, z, 40, 2) * 1.3 * smoothstep(7, 26, far) + smoothstep(60, 420, far) * (18 + rolling(x, z, 160, 6) * 34)
    }
    interface Spot extends PropOptions {
      y?: number
      yaw?: number
      tilt?: [number, number]
      /** Face this point instead of using `yaw`. */
      to?: [number, number]
    }
    const thing = (name: string, x: number, z: number, o: Spot = {}) => {
      const { y = 0, yaw, tilt, to, ...rest } = o
      const model = props.make(name, { seed: seed + Math.round(Math.abs(x * 17 + z * 31)), ...rest })
      const turn = to ? facing(x, z, to[0], to[1]) : (yaw ?? 0)
      return { model, object: put(model, x, z, { y: height(x, z) + y, yaw: turn, tilt }) }
    }
    const fire: [number, number] = [0, 0]

    // --- the fire, and somewhere to sit ---
    const pot = thing('cook-pot', 0, 0, { yaw: 0.5 })
    light(pot.model, pot.object, { gain: 1.15, reach: 13, glow: 0.8, flicker: 1, most: 1 })
    for (const at of points(pot.model, pot.object, 'flame')) vfx.play('campfire', { at, scale: 0.7, quiet: true })
    thing('log-seat', -1.75, 0.75, { to: fire })
    thing('log-seat', -1.0, -1.75, { to: fire })
    thing('stool', 1.35, 1.35, { yaw: 0.7 })
    thing('mug', 1.32, 1.32, { y: 0.42, variant: 'tankard', yaw: 1 })
    thing('kettle', 0.72, 0.46, { yaw: 2.2 })
    thing('bowl', -1.55, 1.35, { variant: 'stew' })
    thing('bucket', 1.05, -1.15)

    // --- where people sleep ---
    thing('tent', -4.0, -2.9, { to: [0.4, 0.6], variant: 'ridge', color: '#c9b48c' })
    thing('bedroll', -2.75, -1.6, { yaw: 0.9 })
    thing('lantern', -2.35, -2.55, { variant: 'standing' })
    thing('chest', -3.4, 1.35, { variant: 'treasure', yaw: Math.PI - 0.55, wear: 0.5 })
    thing('coins', -2.75, 1.85, { variant: 'heap' })
    thing('scroll', -2.55, 1.45, { variant: 'open', yaw: 0.8 })
    thing('skull', -3.0, 2.3, { yaw: Math.PI - 0.2 })
    thing('orb', -2.25, 2.05)

    // --- the cart and its load ---
    thing('cart', 4.1, -2.7, { variant: 'loaded', yaw: -0.75, wear: 0.45 })
    thing('barrel', 2.45, -3.0)
    thing('barrel', 2.95, -3.75, { variant: 'open' })
    thing('crate', 1.75, -3.55, { yaw: 0.35 })
    thing('crate', 1.8, -3.55, { yaw: 0.05, y: 0.7, scale: 0.72 })
    thing('sack', 2.05, -2.45, { yaw: 0.5 })
    thing('sack', 1.55, -2.65)
    thing('wheel', 5.45, -1.05, { tilt: [0.22, 0], yaw: 0.9 })
    const lamp = thing('lantern', 1.82, -3.5, { variant: 'standing', y: 1.21 })
    light(lamp.model, lamp.object, { gain: 1.3, reach: 6, glow: 0.7 })
    thing('banner', 5.6, -4.6, { variant: 'standing', color: '#9c3b34', yaw: Math.PI + 0.2 })

    // --- supper ---
    const top = 0.79
    const [tx, tz] = [3.05, 0.95]
    const table = -0.28
    thing('table', tx, tz, { variant: 'trestle', yaw: table })
    const [c, s] = [Math.cos(table), Math.sin(table)]
    const on = (name: string, x: number, z: number, o: Spot = {}) => thing(name, tx + x * c + z * s, tz - x * s + z * c, { y: top, ...o })
    on('bread', -0.5, 0.12, { variant: 'round' })
    on('bread', -0.3, -0.16, { variant: 'long', yaw: 0.6 })
    on('cheese', -0.06, 0.12, { yaw: 0.6 })
    on('ham', 0.22, -0.12, { yaw: 0.4 })
    on('bottle', 0.42, 0.16, { variant: 'wine' })
    on('bottle', 0.55, 0.06, { variant: 'jug' })
    on('mug', 0.26, 0.2, { variant: 'goblet' })
    on('bowl', -0.68, -0.14, { variant: 'fruit' })
    const glow = on('candles', 0.02, -0.2, { variant: 'cluster' })
    light(glow.model, glow.object, { reach: 3.5, glow: 0.5, flicker: 0.6 })
    on('books', 0.68, -0.18, { yaw: 0.4 })
    thing('bench', tx + 0.25, tz + 0.95, { yaw: table })
    thing('basket', 2.2, 2.0, { variant: 'full' })
    thing('gourd', 4.75, 1.75, { variant: 'pumpkin' })
    thing('gourd', 4.4, 2.15, { variant: 'necked' })
    thing('urn', 5.0, 0.95, { variant: 'amphora' })
    thing('urn', 5.35, 1.45, { variant: 'pot' })

    // --- work ---
    thing('woodpile', -5.7, 0.6, { to: [0, 1.5] })
    thing('chopping-block', -4.75, 2.3, { yaw: 0.9 })
    thing('drying-rack', -1.35, -4.9, { variant: 'herbs', yaw: 0.2 })
    thing('anvil', 0.4, -4.6, { yaw: 0.5 })
    thing('tires', 6.8, -0.1)
    thing('signpost', 6.4, -2.9, { yaw: Math.PI - 0.4 })
    thing('rail-fence', -6.3, -5.6, { yaw: 0.3, length: 4 })
    thing('rail-fence', -9.2, -4.2, { yaw: 0.65, length: 4 })
    const spear = weapons.make({ type: 'spear', seed: 4 })
    put(spear, 2.35, -3.35, { y: 0.92, tilt: [0.12, 0.16] })
    put(weapons.make({ type: 'shield', style: 'round', seed: 6 }), 4.55, -1.15, { y: 0.42, yaw: Math.PI + 0.3, tilt: [-0.28, 0] })
    put(weapons.make({ type: 'sword', seed: 3 }), -1.62, 0.33, { y: 0.98, yaw: 0.5, tilt: [Math.PI - 0.24, 0.1] })

    // --- the clearing ---
    for (const [x, z, k, n] of [
      [-7.6, -2.0, 1.5, 3],
      [7.6, -5.2, 2.1, 5],
      [-9.4, -8.2, 2.6, 7],
      [6.2, 3.4, 0.8, 9],
    ])
      put(rocks.make({ kind: 'boulder', size: k, seed: n }), x, z, { y: height(x, z) - 0.05, yaw: n })
    const flora = new Flora(render)
    const trees = [
      ['white pine', -7.5, -9.5, 2, 1],
      ['white pine', -12, -7, 3, 1.1],
      ['oak', 9.6, -10.5, 5, 0.9],
      ['white pine', 3.5, -14, 1, 1.05],
      ['birch', -2.6, -12.5, 2, 1],
      ['white pine', 13.5, -7, 4, 1],
    ] as const
    for (const [species, x, z, n, k] of trees) render.add(place(flora.make(species, { seed: n }).mesh(0), x, height(x, z) - 0.1, z, k, n))
    for (let i = 0; i < 60; i++) {
      const a = Math.PI * (1.04 + hash01(i, 1) * 0.92)
      const r = 24 + hash01(i, 2) * 90
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r]
      render.add(
        place(
          flora.make(['white pine', 'spruce', 'birch'][i % 3], { seed: (i % 2) + 1 }).mesh(2),
          x,
          height(x, z) - 0.2,
          z,
          0.9 + hash01(i, 3) * 0.4,
          i,
        ),
      )
    }
    field(ctx, {
      land: height,
      reach: 45,
      cover: (x, z) => {
        const worn = Math.min(Math.hypot(x, z) - 2.6, Math.hypot(x - 3.3, z - 1) - 1.5, Math.hypot(x + 3, z + 1.6) - 1.4)
        return smoothstep(0, 1.5, worn + simplex2(x / 1.7, z / 1.7, 5) * 0.5)
      },
    })

    env.setTimeOfDay(Number(q.get('hour') ?? 19.05))
    env.clouds.cover = 0.4
    env.fog.dust = 0.006
    env.rebuildSky()
    look([0.5, 1.95, 7.6], [0.25, 0.75, -0.4], 44)
  },
})
