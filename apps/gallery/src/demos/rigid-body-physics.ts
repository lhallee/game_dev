/** A quay where everything is loose: stacked barrels, a wrecking ball on a chain, a seesaw, a swinging sign, a wagon, and flotsam. */
import { at, type Entity, Order, Rng } from '@gf/core'
import { Body, bodyOf, buoys, destructionModule, Layer, mechanicsModule, physicsModule } from '@gf/physics'
import { type Model, makeModel, procgenModule, props } from '@gf/procgen'
import { View } from '@gf/render'
import { destructionViewModule, liveProp, vfxModule } from '@gf/vfx'
import { Floats, landModule } from '@gf/world'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { Mannequin } from './lib/mannequin.ts'
import { crane, DECK, EDGE, gallows, plank, quay, shore, signBoard, TIP, trestle, wagonBed, wreckingBall } from './lib/quay.ts'

const params = new URLSearchParams(location.search)
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const X = V(1, 0, 0)
const Z = V(0, 0, 1)
/** Lays an upright barrel down along the quay's width. */
const LYING = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), X)

/** Extra URL parameter: `hour`. Click to throw a stone. */
export default demo({
  title: 'Rigid bodies',
  about:
    'A wrecking ball on a chain meets twenty barrels and a wooden figure. Hinges, wheels, ropes, ragdolls, and things that float all share one solver.',
  techniques: ['rigid-body-physics'],
  shotAt: 1.78,
  async setup({ game, render, look }) {
    await game.use(procgenModule(), physicsModule())
    await game.use(landModule({ source: shore, palette: 'summer', viewDistance: 5000 }))
    await game.use(vfxModule(), destructionModule(), mechanicsModule(), destructionViewModule())
    const [physics, mechanics, surfaces, land] = [
      game.service('physics'),
      game.service('mechanics'),
      game.service('surfaces'),
      game.service('land'),
    ]
    render.environment.setTimeOfDay(Number(params.get('hour') ?? 16.4))
    Object.assign(render.environment.clouds, { cover: 0.42 })
    render.environment.wind.speed = 5
    render.environment.rebuildSky()
    await land.load(0, 0, 70)

    const show = (m: Model, x: number, y: number, z: number, yaw = 0) => {
      const mesh = surfaces.mesh(m, { lods: false })
      mesh.position.set(x, y, z)
      mesh.rotation.y = yaw
      render.add(mesh)
      return mesh
    }
    const still = (half: [number, number, number], x: number, y: number, z: number, surface = 'stone') =>
      physics.addStatic({ kind: 'box', half }, V(x, y, z), null, { layer: Layer.static, surface })
    /** A model drawn for a body with simple shapes of its own. */
    const alive = (
      m: Model,
      place: ReturnType<typeof at>,
      body: Parameters<typeof Body>[0],
      ...more: Parameters<typeof game.world.spawn>
    ) => game.world.spawn(place, Body(body), View({ object: surfaces.mesh(m, { lods: false }) }), ...more)

    show(quay(), 0, 0, 0)
    still([EDGE / 2 + 0.7, 2, 7.6], EDGE / 2 - 0.7, DECK - 2, -0.5)

    // The ball hangs from the crane, pulled back and held until it's let go.
    const tip = V(7.4 - TIP.z, DECK + TIP.y, -0.9)
    show(crane(), 7.4, DECK, tip.z, -Math.PI / 2)
    still([0.2, 3.7, 0.2], 7.4, DECK + 3.7, tip.z, 'wood')
    const [r, chain] = [0.6, 4.5]
    const swing = 1.08
    const reach = chain + r + 0.2
    const held = V(tip.x, tip.y - Math.cos(swing) * reach, tip.z - Math.sin(swing) * reach)
    const ballPlace = at(held.x, held.y, held.z)
    ballPlace.value.quaternion.setFromAxisAngle(X, swing)
    const ball = alive(wreckingBall(r), ballPlace, {
      shape: { kind: 'sphere', radius: r },
      density: 2300,
      friction: 0.5,
      surface: 'stone',
      angularDamping: 0.3,
    })
    const ring = V(0, r + 0.2, 0)
      .applyQuaternion(ballPlace.value.quaternion)
      .add(held)
    mechanics.rope({ from: { at: tip }, to: { on: ball, at: ring }, length: chain, radius: 0.034, kind: 'chain' })
    const hold = mechanics.weld(null, ball, { at: held })

    // Twenty barrels, two deep, wedged at the bottom.
    const rng = new Rng(11)
    const barrels = [0, 1, 2].map((i) => props.make('barrel', { seed: 3 + i }))
    const [rb, high, wide] = [0.335, 0.915, 0.676]
    for (let rank = 0; rank < 2; rank++)
      for (let row = 0; row < 4; row++)
        for (let i = 0; i < 4 - row; i++) {
          const y = DECK + rb + row * wide * 0.866
          liveProp(game, barrels[(row + i + rank) % 3], {
            at: [tip.x - 0.98 + rank * (high + 0.06), y, 0.32 + (i + row / 2) * wide],
            turn: LYING,
            load: 12,
            breaks: { toughness: 7, seed: 5 + row * 4 + i },
            with: [Floats({ points: buoys(barrels[0]) })],
          })
        }
    for (const z of [0.32 - rb - 0.03, 0.32 + 3 * wide + rb + 0.03]) {
      const m = makeModel((b) => b.use({ surface: 'wood-dark', bevel: 0.01 }).box([1.9, 0.14, 0.12]), { seed: z, lods: false })
      show(m, tip.x, DECK + 0.07, z)
      still([0.95, 0.07, 0.06], tip.x, DECK + 0.07, z, 'wood')
    }

    // The seesaw: somebody stands on the low end, and a rock comes down on the high one.
    const see = V(1.6, DECK, -3.7)
    show(trestle(), see.x, see.y, see.z)
    const tilt = 0.29
    const board = at(see.x, see.y + 0.76, see.z)
    board.value.quaternion.setFromAxisAngle(X, tilt)
    const lever = alive(plank(), board, { shape: { kind: 'box', half: [0.33, 0.04, 2.2] }, density: 620, surface: 'wood', friction: 0.9 })
    mechanics.hinge(null, lever, { at: V(see.x, see.y + 0.72, see.z), axis: X, limits: [-tilt * 2, 0.01] })
    const rock = makeModel((b) => b.use({ surface: 'rock', bevel: 0.03 }).stone([0.95, 0.85, 0.95], { rounded: 0.85, cuts: 16 }), {
      seed: 12,
      lods: false,
      collide: 'hull',
    })

    // Two wooden figures, in the wrong places.
    const figures = [new Mannequin(surfaces), new Mannequin(surfaces)]
    for (const f of figures) render.add(f.group)
    figures[0].pose(V(tip.x, DECK + rb * 2 + 3 * wide * 0.866, 0.32 + 1.5 * wide), Math.PI / 2 + 0.3, {
      leftUpperArm: [0, 0, 0.35],
      rightUpperArm: [0, 0, 0.3],
      leftUpperLeg: [0.3, 0, 0],
      rightUpperLeg: [0.1, 0, 0.1],
      leftLowerLeg: [-0.45, 0, 0],
      rightLowerLeg: [-0.2, 0, 0],
      head: [-0.1, 0.5, 0],
    })
    const end = V(see.x, see.y + 0.8 - Math.sin(tilt) * 1.95, see.z + Math.cos(tilt) * 1.95)
    figures[1].pose(end, Math.PI / 2 + 0.5, {
      leftUpperArm: [0, 0, 1],
      rightUpperArm: [0, 0, -1.1],
      leftUpperLeg: [0.9, 0, 0],
      rightUpperLeg: [0.8, 0, 0],
      leftLowerLeg: [-1.5, 0, 0],
      rightLowerLeg: [-1.4, 0, 0],
      spine: [-0.25, 0, 0],
    })

    // A sign that swings in the wind, and a lantern.
    const post = V(1.2, DECK, 5.5)
    show(gallows(), post.x, post.y, post.z)
    still([0.09, 1.8, 0.09], post.x, post.y + 1.8, post.z, 'wood')
    const sign = alive(signBoard(), at(post.x, post.y + 2.56, post.z - 0.8), {
      shape: { kind: 'box', half: [0.03, 0.3, 0.49] },
      density: 500,
      surface: 'wood',
    })
    mechanics.hang(sign, { at: V(post.x, post.y + 3.06, post.z - 0.8), axis: Z, sail: 0.6, drag: 0.35 })
    for (const s of [-1, 1])
      mechanics.rope({
        from: { at: V(post.x, post.y + 3.06, post.z - 0.8 + s * 0.38) },
        to: { on: sign, at: V(post.x, post.y + 2.92, post.z - 0.8 + s * 0.38) },
        length: 0.15,
        radius: 0.008,
        kind: 'chain',
        points: 3,
      })
    const lantern = props.make('lantern', { variant: 'hanging', seed: 4, scale: 1.3 } as Parameters<typeof props.make>[1])
    const lamp = liveProp(game, lantern, { at: [post.x, post.y + 3.02, post.z + 0.6], breaks: false })
    mechanics.hang(lamp, { at: V(post.x, post.y + 3.06, post.z + 0.6), sail: 0.05 })

    // A loaded wagon, rolling.
    const wheel = props.make('wheel', { seed: 5, scale: 0.8 } as Parameters<typeof props.make>[1])
    const size = wheel.geometry.boundingBox as THREE.Box3
    const hub = (size.max.y + size.min.y) / 2
    const radius = (size.max.y - size.min.y) / 2
    const cart = V(6.1, DECK + radius + 0.01, 4.4)
    const roll = V(0, 0, -1.7)
    const bed = alive(wagonBed(), at(cart.x, cart.y, cart.z), {
      parts: [
        { shape: { kind: 'box', half: [0.6, 0.04, 1.16] }, position: [0, 0.2, 0] },
        ...[-0.6, 0.6].map((x) => ({ shape: { kind: 'box', half: [0.04, 0.17, 1.16] } as const, position: [x, 0.42, 0] as const })),
        ...[-1.16, 1.16].map((z) => ({ shape: { kind: 'box', half: [0.6, 0.17, 0.03] } as const, position: [0, 0.42, z] as const })),
      ],
      density: 700,
      surface: 'wood',
      velocity: roll.clone(),
    })
    const round = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), Z).toArray() as [number, number, number, number]
    mechanics.cart(bed, {
      axle: X,
      drag: 0.1,
      wheels: [-0.79, 0.79].flatMap((x) =>
        [-0.78, 0.78].map((z) => {
          const place = V(cart.x + x, cart.y, cart.z + z)
          const e = alive(wheel, at(place.x, place.y - hub, place.z, Math.PI / 2), {
            parts: [{ shape: { kind: 'cylinder', halfHeight: 0.045, radius: radius - 0.005 }, position: [0, hub, 0], quaternion: round }],
            density: 520,
            friction: 0.9,
            surface: 'wood',
            velocity: roll.clone(),
          })
          return { wheel: e, at: place }
        }),
      ),
    })
    for (const [name, x, y, z] of [
      ['crate', -0.12, 0.23, -0.62],
      ['sack', 0.2, 0.23, 0.42],
      ['sack', -0.26, 0.23, 0.66],
      ['basket', 0.1, 0.96, -0.6],
    ] as const)
      liveProp(game, props.make(name, { seed: 6 }), {
        at: [cart.x + x, cart.y + y, cart.z + z],
        yaw: x * 3,
        body: { velocity: roll.clone() },
        with: [Floats({ points: buoys(props.make(name, { seed: 6 })) })],
      })

    // Things that fell in earlier, and a boat on a rope.
    const crates = [1, 2].map((i) => props.make('crate', { seed: i }))
    for (let i = 0; i < 9; i++) {
      const m = i % 3 === 2 ? crates[i % 2] : barrels[i % 3]
      const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(i % 3 === 0 ? 1.5 : rng.range(-0.2, 0.2), rng.range(0, 6), 0))
      liveProp(game, m, {
        at: [EDGE + 1.6 + rng.range(0, 9), 0.05, -8 + i * 2.1 + rng.range(-0.6, 0.6)],
        turn,
        load: rng.range(30, 90),
        with: [Floats({ points: buoys(m) })],
      })
    }
    const boat = props.make('rowboat', { seed: 2 })
    const moored = V(EDGE + 1.5, 0.02, 3.2)
    const dinghy = liveProp(game, boat, {
      at: moored.toArray(),
      yaw: 0.12,
      load: 220,
      breaks: { toughness: 12 },
      with: [Floats({ lift: 0.55, points: buoys(boat) })],
    })
    mechanics.rope({
      from: { at: V(EDGE - 0.25, DECK + 0.42, 1.4) },
      to: { on: dinghy, at: V(moored.x, 0.72, moored.z - 1.8) },
      length: 1.9,
      radius: 0.02,
    })

    look([-5.6, DECK + 1.25, 0.9], [4.4, DECK + 2.1, -0.35], 52)

    game.timeline.after(0.3, () => mechanics.remove(hold))
    game.timeline.after(0.65, () => liveProp(game, rock, { at: [see.x, see.y + 3.9, see.z - 1.95], mass: 900, breaks: false }))
    game.timeline.after(1.3, () => figures[0].drop(mechanics))
    game.timeline.after(1.1, () => figures[1].drop(mechanics))
    game.system('render', Order.render.prepare - 1, 'demo:figures', () => {
      for (const f of figures) f.update(game.time.alpha)
    })

    // Throw a stone where the pointer is.
    const pebble = makeModel((b) => b.use({ surface: 'stone', bevel: 0.01 }).stone([0.4, 0.36, 0.4], { rounded: 0.9 }), {
      seed: 1,
      lods: false,
      collide: 'hull',
    })
    const thrown: Entity[] = []
    render.canvas.addEventListener('pointerdown', (e) => {
      const box = render.canvas.getBoundingClientRect()
      const way = V(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2, 0.5).unproject(
        render.camera,
      )
      way.sub(render.camera.position).normalize()
      const { position } = render.view
      thrown.push(
        game.world.spawn(
          at(position.x + way.x, position.y + way.y - 0.3, position.z + way.z),
          Body({ ...bodyOf(pebble), velocity: way.multiplyScalar(26) }),
          View({ object: surfaces.mesh(pebble, { lods: false }) }),
        ),
      )
      if (thrown.length > 24) game.world.destroy(thrown.shift() as Entity)
    })
    await land.settled()
  },
})
