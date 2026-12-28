import { SurfaceMaterial } from '@gf/render'
import { defineParticles, type SpriteName, spriteNames } from '@gf/vfx'
import { fallen, motes, sand, tide } from '@gf/vfx/library/index'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { at, loop, stage } from './lib/fx-stage.ts'
import { place, rock, stoneMaterial, traveler } from './lib/props.ts'

/** Sparks that ride a current: dark where it starts, and white-hot by the time they reach the middle. */
const current = defineParticles({
  ...tide,
  id: 'current',
  life: [2.6, 4.2],
  size: [0.012, 0.045],
  shape: { kind: 'sphere', radius: 0.34 },
  speed: [0, 0.5],
  turbulence: { amount: 0.55, size: 1.1, speed: 0.6 },
  stretch: 0.11,
  heatOver: [
    [0, 0.6],
    [0.5, 0.38],
    [1, 0.08],
  ],
  sizeOver: [
    [0, 0],
    [0.08, 1],
    [0.85, 0.9],
    [1, 0],
  ],
})

/** Extra URL parameters: `t=sprites` for every built-in sprite, or `t=sand` for grains that pile up and slide off things. */
export default demo({
  title: 'Particle systems',
  about:
    'Sparks remember where they are, so they wind into a whirlpool and part around whatever wades through it. Leaves lie still until a gust reaches them. The GPU moves tens of thousands at once.',
  techniques: ['particle-systems', 'gpu-instancing', 'procedural-wind'],
  shotAt: 4.2,
  async setup(ctx) {
    const { look, render, game } = ctx
    const t = new URLSearchParams(location.search).get('t')
    const vfx = await stage(ctx, {
      hour: t === 'sand' ? 17.6 : 20.2,
      bias: t === 'sprites' ? -1 : -0.2,
      figure: false,
      stones: t !== 'sprites',
    })
    const forever = Number.POSITIVE_INFINITY

    if (t === 'sprites') {
      const names = spriteNames
      const cols = 9
      const gap = 1.15
      names.forEach((sprite: SpriteName, i) => {
        const p = at(((i % cols) - (cols - 1) / 2) * gap, 4.2 - Math.floor(i / cols) * gap, 0)
        const one = defineParticles({
          id: `sheet-${sprite}`,
          sprite,
          life: 60,
          size: 0.8,
          speed: 0,
          spin: 0,
          shape: { kind: 'point' },
          palette: ['smoke', 'smoke2', 'puff', 'dust'].includes(sprite) ? 'dust' : 'arcane',
          glow: 0.9,
          cover: 0.8,
          crisp: 0.5,
        })
        loop(ctx, 55, () => void vfx.spawn({ at: p, seconds: 1 }).burst(one, 1))
      })
      look([0, 3, 8.4], [0, 3, 0], 50)
      return
    }

    const stone = stoneMaterial('#6d6a70', '#4b5a40')
    if (t === 'sand') {
      const ball = rock(1.15, 77, stone)
      render.add(place(ball, 0, 0.72, -3))
      vfx.spawn({ at: at(0, 0.72, -3), seconds: forever }).solid({ radius: 1.12 })
      vfx
        .spawn({ at: at(0.1, 5.2, -3), seconds: forever })
        .stream(sand, 2200, undefined, { shape: { kind: 'disc', radius: 0.4 }, speed: 0.3, size: 0.6 })
      const gust = vfx.spawn({ at: at(-3, 0.6, -2), dir: at(1, 0, 0), frame: 'flight', seconds: forever })
      gust
        .force({ look: 'swirl', up: [0, 1, 0], strength: 4, reach: 2.4, inward: 0.3, lift: 0.7 })
        .tick(() => gust.move(at(Math.sin(gust.age * 0.6) * 4, 0.6, -2 + Math.cos(gust.age * 0.6) * 2)))
      look([0.6, 1.9, 5.2], [0, 1.7, -3], 52)
      return
    }

    // Four streams of sparks wind into a tilted whirlpool, and two orbs wade through it against the flow.
    render.add(place(traveler('#3c3158', '#e6c98e'), -1.75, 0, -0.7, 1, -0.6))
    const heart = at(0.9, 2.75, -4.4)
    const axis = at(0.16, 0.74, 0.65).normalize()
    const u = at(0, 0, 1).cross(axis).normalize()
    const v = axis.clone().cross(u)
    const onDisc = (angle: number, r: number) =>
      heart
        .clone()
        .addScaledVector(u, Math.cos(angle) * r)
        .addScaledVector(v, -Math.sin(angle) * r)
    vfx
      .spawn({ at: heart, seconds: forever, palette: 'arcane' })
      .force({ look: 'swirl', up: [axis.x, axis.y, axis.z], strength: 3.3, reach: 9, grip: 3.2, inward: 0.3, lift: 0 })
      .flare({ size: 1.5, glow: 0.8 })
      .light({ bright: 1.1, reach: 11 })
      .stream(motes, 10, undefined, { spread: 6 })
    // Fire runs around the outside and starlight inside it, so the two colors stay two shapes.
    const arms = [
      { palette: 'arcane', far: 1.9, count: 460 },
      { palette: 'fire', far: 3.5, count: 720 },
      { palette: 'arcane', far: 1.9, count: 460 },
      { palette: 'fire', far: 3.5, count: 720 },
    ].map(({ palette, far, count }) => ({ far, fx: vfx.spawn({ at: heart, seconds: forever, palette }).stream(current, count) }))
    const glass = new SurfaceMaterial({ color: '#20242e', roughness: 0.12, metalness: 0.2 })
    const orbs = [
      { r: 0.46, far: 1.75 },
      { r: 0.3, far: 2.5 },
    ].map(({ r, far }) => {
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 5), glass)
      mesh.castShadow = true
      render.add(mesh)
      return { mesh, far, fx: vfx.spawn({ at: heart, seconds: forever }).solid({ radius: r * 1.2 }) }
    })
    // Leaves on the ground, and a whirl that wanders over them.
    vfx
      .spawn({ at: at(0.5, 0, -3), seconds: forever })
      .burst(fallen, 700)
      .stream(fallen, 36, undefined, { at: [0, 3, 0] })
    const whirl = vfx
      .spawn({ at: at(3, 0.2, -2), seconds: forever, palette: 'physical' })
      .force({ look: 'swirl', strength: 5.5, reach: 2.6, grip: 6, inward: 0.25, lift: 0.75 })
    const arrange = () => {
      const t = vfx.now
      arms.forEach(({ fx, far }, i) => void fx.move(onDisc(t * 0.22 + (i * Math.PI) / 2, far)))
      orbs.forEach(({ mesh, fx, far }, i) => {
        const p = onDisc(-t * 0.5 + 0.6 + i * 2.6, far)
        mesh.position.copy(p).sub(game.origin)
        fx.move(p)
      })
      whirl.move(at(0.5 + Math.cos(t * 0.7) * 3.6, 0.2, -3 + Math.sin(t * 0.7) * 3))
    }
    arrange()
    game.system('update', 400, 'gallery:orbs', arrange)
    look([0, 1.6, 4.2], [0.5, 2.15, -4], 54)
  },
})
