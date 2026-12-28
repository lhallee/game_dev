import { Order } from '@gf/core'
import { Layer } from '@gf/physics'
import { rocks } from '@gf/procgen'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { solid } from './lib/anim-course.ts'
import { Overlay } from './lib/anim-overlay.ts'
import { panel } from './lib/anim-panel.ts'
import { meadowStage } from './lib/anim-scene.ts'
import { ROCK, Windy } from './lib/anim-windy.ts'

const query = new URLSearchParams(location.search)

export default demo({
  title: 'Secondary motion',
  about: 'Hair, a scarf, coats, a cape, ears, and tails that follow the body a moment late and swing on when it stops.',
  techniques: ['secondary-motion'],
  shotAt: 5.4,
  async setup(ctx) {
    const { game, render, look } = ctx
    const { put } = await meadowStage(ctx, {
      sun: [-0.72, 0.4, 0.56],
      hour: 17.6,
      wind: 8.5,
      clouds: 0.5,
      grass: 0.24,
      lush: '#7f9a3e',
      dry: '#cfae5a',
      // Short where they run, long behind them.
      cover: (_x, z) => 0.45 + 0.55 * Math.min(1, Math.max(0, Math.abs(z - 0.55) - 0.6)),
      trees: [[11, -16, 9, 4]],
      season: 'autumn',
    })
    const e = render.environment
    e.wind.direction.set(-1, 0.14).normalize()
    e.wind.gust = 0.6

    const boulder = rocks.make({ kind: 'slab', size: [1.7, 0.8, 1.5], seed: 3 })
    put(boulder, ROCK.x, ROCK.z, { yaw: 0.5 })
    solid(game, boulder, new THREE.Vector3(ROCK.x, 0, ROCK.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5))
    const top = game.service('physics').raycast(new THREE.Vector3(ROCK.x, 3, ROCK.z), new THREE.Vector3(0, -1, 0), 4, {
      layers: Layer.static,
    })
    await game.service('anim').prepare(['traveler', 'hound', 'caped-captain'])
    const windy = new Windy(game)
    if (top) game.service('movement').place(windy.captain, ROCK.x, top.point.y, ROCK.z)
    look([0.1, 1.22, 6.5], [0.1, 1.08, 0], 27)

    let swinging = !query.has('off')
    const says = () =>
      swinging
        ? 'Only the bodies are animated. Hair, coats, the cape, the ears and tail are chains of points that follow a moment late, swing past when the body stops, and catch the wind.'
        : 'Without it, everything moves as one piece with the body, like a carved figure.'
    const page = panel('Secondary motion', says())
    const overlay = new Overlay(ctx, (o) => {
      for (const body of bodies())
        body.strands((points, kind) => {
          const color = COLORS.find(([k]) => k.test(kind))?.[1] ?? '#6ff0e0'
          for (let i = 1; i < points.length; i++) o.line(points[i - 1], points[i], color, 1.3)
          for (const p of points) o.dot(p, 1.7, color)
        })
    })
    overlay.shown = query.has('points')
    const bodies = () => windy.everyone.flatMap((who) => game.service('anim').of(who) ?? [])
    page.toggle('Hair, cloth, and ears swing', swinging, (on) => {
      swinging = on
      page.caption(says())
    })
    page.toggle('Show the points', overlay.shown, (on) => {
      overlay.shown = on
    })
    page.slider('Wind', { min: 0, max: 16, step: 0.5, value: e.wind.speed, unit: ' m/s' }, (v) => {
      e.wind.speed = v
    })
    page.choice({ '1': 'Full speed', '0.3': 'Slow' }, '1', (v) => {
      game.time.baseScale = Number(v)
    })
    game.system('update', Order.update.anim - 1, 'page', () => {
      for (const body of bodies()) body.swinging = swinging
    })
  },
})

const COLORS: [RegExp, string][] = [
  [/hair|lock|tail|braid|bang/, '#ffd166'],
  [/ear/, '#ff8fab'],
]
