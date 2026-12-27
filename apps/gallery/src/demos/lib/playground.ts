/**
 * A training ground where one unbroken line uses every move: shapes, colliders,
 * and a bot that plays the line through the same input a person uses. No
 * rendering in here, so a test can run it.
 */
import { angleDelta, at, clamp, type Entity, type Game, lerp, Order, Player, smoothstep, Transform, yawOf } from '@gf/core'
import {
  type CameraService,
  GrapplePoint,
  Motor,
  type MotorData,
  type MovementService,
  MoveState,
  type MoveStateData,
  Updraft,
  WaterVolume,
} from '@gf/movement'
import { Body, Layer } from '@gf/physics'
import { Euler, Quaternion, Vector3 } from 'three'

type Spot = [number, number, number]

/** What a piece is made of. `surface` is what footsteps and dust hear. */
export type Look = 'stone' | 'wood' | 'wall' | 'accent' | 'vine'

export interface Block {
  center: Spot
  size: Spot
  /** Degrees around X, then Y. */
  tilt?: number
  turn?: number
  look: Look
}

export const START: Spot = [0, 9.05, 60]
export const POOL = { x: 0, z: 22, halfX: 12, halfZ: 8, top: -0.35, depth: 3.6 }
export const ARCH: Spot = [0, 24, -90]
export const DRAFT = { x: 0, z: -124, radius: 13, height: 48, speed: 15 }
const HILL = { x: 66, z: -62, height: 27, radius: 56 }

/** Size and detail of the ground. */
export const LAND = { size: 360, cells: 144 }

const surfaceOf: Record<Look, string> = { stone: 'stone', wood: 'wood', wall: 'stone', accent: 'stone', vine: 'vine' }

/** Height of the ground: level under the course, a hill to slide down in the east, and a rim of hills around it all. */
export function groundAt(x: number, z: number): number {
  const hill = Math.hypot(x - HILL.x, z - HILL.z) / HILL.radius
  let y = HILL.height * smoothstep(1, 0.06, hill)
  const out = Math.hypot(x * 0.95, z + 34)
  const roll = Math.sin(x * 0.031 + 1.3) * Math.cos(z * 0.027) * 5 + Math.sin(x * 0.011 - z * 0.017) * 9
  y += smoothstep(122, 200, out) * (11 + roll) + smoothstep(40, 110, out) * Math.sin(x * 0.09) * Math.cos(z * 0.08) * 0.5
  // The basin the pool stands in. Its stone edge hides the slope.
  const wet = Math.max(Math.abs(x - POOL.x) - POOL.halfX - 1.6, Math.abs(z - POOL.z) - POOL.halfZ - 1.6)
  return lerp(-4.2, y, smoothstep(0, 2.4, wet))
}

/** A box from its lowest corner to its highest. */
const from = (a: Spot, b: Spot, look: Look): Block => ({
  center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
  size: [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
  look,
})

/** A plank from one edge to another, along Z. `high` and `low` are heights of its top. */
function ramp(x: number, width: number, zHigh: number, high: number, zLow: number, low: number, look: Look): Block {
  const run = zHigh - zLow
  const length = Math.hypot(run, high - low)
  const angle = Math.atan2(high - low, run)
  const thick = 0.4
  return {
    center: [x, (high + low) / 2 - (Math.cos(angle) * thick) / 2, (zHigh + zLow) / 2 + (Math.sin(angle) * thick) / 2],
    size: [width, thick, length],
    tilt: (-angle * 180) / Math.PI,
    look,
  }
}

function layout(): Block[] {
  const { halfX, halfZ, z: pz } = POOL
  const list: Block[] = [
    // The tower, its deck, and the long slide off it.
    from([-3, -1, 50.5], [3, 8.6, 62], 'stone'),
    from([-3.4, 8.6, 50], [3.4, 9, 62.4], 'wood'),
    ramp(0, 6, 50.1, 9, 33.4, 1.6, 'wood'),
    from([-3, -1, 30.6], [3, 1.6, 33.5], 'stone'),
    // The pool's stone edge.
    from([-halfX - 4, -4.5, pz - halfZ], [-halfX, 0.2, pz + halfZ], 'stone'),
    from([halfX, -4.5, pz - halfZ], [halfX + 4, 0.2, pz + halfZ], 'stone'),
    from([-halfX - 4, -4.5, pz + halfZ], [halfX + 4, 0.2, pz + halfZ + 4], 'stone'),
    from([-halfX - 4, -4.5, pz - halfZ - 4], [halfX + 4, 0.2, pz - halfZ], 'stone'),
    // Across the water: a wall to vault and a beam to slide under.
    from([-4, 0, -10], [4, 1.6, 14], 'stone'),
    from([-4, 1.6, 7.4], [4, 2.6, 7.9], 'accent'),
    from([-4, 1.6, -5.4], [-3.3, 5.4, -4.6], 'wood'),
    from([3.3, 1.6, -5.4], [4, 5.4, -4.6], 'wood'),
    from([-3.3, 2.75, -5.3], [3.3, 3.7, -4.7], 'accent'),
    // A long wall to run along, over a drop.
    from([3.4, -1, -35], [4.6, 10, -11.4], 'wall'),
    // Its far side, and a wall to run up.
    from([-6, -1, -52], [3, 2.4, -36], 'stone'),
    from([-6, -1, -66], [5, 7.9, -52], 'wall'),
    from([-6.3, 7.9, -66.3], [5.3, 8.2, -51.8], 'wood'),
    // The arch to swing from.
    from([-10, -1, -92], [-7.4, 25, -88], 'wall'),
    from([7.4, -1, -92], [10, 25, -88], 'wall'),
    from([-12, 25, -92.4], [12, 27, -87.6], 'accent'),
    // Two walls to bounce between, and a roof to reach.
    from([-33, -1, -34], [-31, 14, -26], 'wall'),
    from([-27, -1, -34], [-25, 11, -26], 'wall'),
    from([-25, 10.6, -34], [-17, 11, -26], 'wood'),
    // A wall of vines up to it.
    from([-20, -1, -26], [-17.6, 10.9, -25.7], 'vine'),
    from([-20.4, -1, -26.6], [-17.2, 10.6, -26], 'wall'),
  ]
  // Steps up the back of the tower.
  for (let i = 0; i < 24; i++) {
    const y = (i + 1) * 0.375
    list.push(from([4.2, -1, 50.4 + i * 0.5], [6.6, y, 51 + i * 0.5], 'stone'))
  }
  list.push(from([3.3, 8.6, 60.4], [6.6, 9, 63], 'wood'))
  // Pillars of different heights to hop across.
  for (let i = 0; i < 7; i++) {
    const a = i * 0.72
    list.push(
      from(
        [-26 - i * 2.2 - 1, -1, 34 - i * 6.4 - 1],
        [-26 - i * 2.2 + 1, 1.2 + i * 0.9 + Math.sin(a) * 0.4, 34 - i * 6.4 + 1],
        i % 2 ? 'wall' : 'stone',
      ),
    )
  }
  // Slopes from easy to too steep.
  for (const [i, degrees] of [15, 30, 45, 60].entries()) {
    const high = 6 * Math.tan((degrees * Math.PI) / 180)
    const top = Math.min(high, 6)
    const run = top / Math.tan((degrees * Math.PI) / 180)
    list.push(ramp(24 + i * 5, 4, 46 + run, top, 46, 0, i % 2 ? 'wood' : 'stone'))
    list.push(from([22 + i * 5, -1, 46 + run], [26 + i * 5, top, 50 + run], 'stone'))
  }
  return list
}

export const BLOCKS: Block[] = layout()

/** A half-pipe along Z, as one triangle mesh: positions and indices around its own middle. */
export function halfPipe(radius = 6.5, flat = 4, length = 40, sides = 14) {
  const edge: [number, number][] = []
  for (let i = 0; i <= sides; i++) {
    const a = (i / sides) * (Math.PI / 2) * 0.96
    edge.push([-flat / 2 - Math.sin(a) * radius, radius - Math.cos(a) * radius])
  }
  const profile = [...edge.reverse(), ...edge.map(([x, y]) => [-x, y] as [number, number]).reverse()]
  const [topX, topY] = profile[0]
  // Decks along both lips, and outer walls down to the ground.
  const shape: [number, number][] = [[topX - 3, -1], [topX - 3, topY], ...profile, [-topX + 3, topY], [-topX + 3, -1]]
  const vertices: number[] = []
  const indices: number[] = []
  for (const [x, y] of shape) vertices.push(x, y, -length / 2, x, y, length / 2)
  for (let i = 0; i < shape.length - 1; i++) {
    const a = i * 2
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
  }
  // Close both ends.
  for (const end of [0, 1]) {
    const base = vertices.length / 3
    const z = end ? length / 2 : -length / 2
    for (const [x, y] of shape) vertices.push(x, y, z, x, -1, z)
    for (let i = 0; i < shape.length - 1; i++) {
      const a = base + i * 2
      if (end) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}
export const PIPE: Spot = [-46, 0.02, 52]

export interface Playground {
  player: Entity
  lift: Entity
  crates: Entity[]
}

/** Add everything solid, the player, the wind, and the water. */
export function buildPlayground(game: Game): Playground {
  const physics = game.service('physics')
  const { world } = game
  const { size, cells } = LAND
  const heights = new Float32Array((cells + 1) ** 2)
  for (let j = 0; j <= cells; j++) {
    for (let i = 0; i <= cells; i++) heights[j * (cells + 1) + i] = groundAt(-size / 2 + (i * size) / cells, -size / 2 + (j * size) / cells)
  }
  physics.addStatic({ kind: 'heightfield', cells, size, heights }, new Vector3(), null, { layer: Layer.terrain, surface: 'grass' })
  const p = new Vector3()
  for (const b of BLOCKS) {
    physics.addStatic({ kind: 'box', half: [b.size[0] / 2, b.size[1] / 2, b.size[2] / 2] }, p.set(...b.center), turnOf(b), {
      surface: surfaceOf[b.look],
    })
  }
  physics.addStatic({ kind: 'mesh', ...halfPipe() }, p.set(...PIPE), null, { surface: 'stone' })

  world.spawn(at(...ARCH), GrapplePoint())
  world.spawn(at(DRAFT.x, 0, DRAFT.z), Updraft({ radius: DRAFT.radius, height: DRAFT.height, speed: DRAFT.speed }))
  world.spawn(at(POOL.x, POOL.top - POOL.depth, POOL.z), WaterVolume({ halfX: POOL.halfX, halfZ: POOL.halfZ, depth: POOL.depth }))

  const lift = world.spawn(at(-12, 3, -20), Body({ type: 'kinematic', shape: { kind: 'box', half: [2, 0.25, 2] }, surface: 'wood' }))
  const t = world.need(lift, Transform)
  game.system('fixed', Order.fixed.intent - 1, 'playground:lift', () => {
    const k = game.time.elapsed * 0.45
    t.position.set(-12 + Math.sin(k) * 3, 5.6 - Math.cos(k * 2) * 5, -20 + Math.cos(k) * 9)
  })
  const crates: Entity[] = []
  for (const [x, y, z] of [
    [-18, 0.55, 6],
    [-18, 0.55, 7.3],
    [-18.2, 1.65, 6.6],
    [-19.4, 0.55, 5],
  ]) {
    crates.push(world.spawn(at(x, y, z), Body({ shape: { kind: 'box', half: [0.5, 0.5, 0.5] }, density: 60, surface: 'wood' })))
  }
  const player = world.spawn(at(...START), Player(), Motor({ profile: 'hero' }))
  return { player, lift, crates }
}

export function turnOf(b: Block): Quaternion | null {
  if (!b.tilt && !b.turn) return null
  return new Quaternion().setFromEuler(new Euler(((b.tilt ?? 0) * Math.PI) / 180, ((b.turn ?? 0) * Math.PI) / 180, 0, 'YXZ'))
}

// --- the bot ---

export interface Runner {
  m: MotorData
  s: MoveStateData
  feet: Vector3
  /** Seconds in the current leg. */
  time: number
}

interface Leg {
  name: string
  /** Look and run toward this spot. */
  to: [number, number]
  /** How far up to look, in degrees. */
  pitch?: number
  /** Pressed once at the start of the leg. */
  tap?: string[]
  /** Held for the whole leg. */
  hold?: string[]
  /** Done once this is true. */
  until: (r: Runner) => boolean
  /** Runs each frame, for anything out of the ordinary. */
  each?: (r: Runner, bot: LineBot) => void
}

const beyond = (z: number) => (r: Runner) => r.feet.z < z
const landed = (r: Runner) => r.m.grounded && r.time > 0.1

export const LINE: Leg[] = [
  { name: 'sprint', to: [0, 0], hold: ['sprint'], until: beyond(51.5) },
  { name: 'slide down', to: [0, 0], hold: ['slide'], pitch: -8, until: beyond(31.3) },
  { name: 'jump the pool', to: [0, -90], tap: ['jump'], hold: ['jump'], until: (r) => r.m.velocity.y < 1 && r.time > 0.1 },
  { name: 'jump again', to: [0, -90], tap: ['jump'], hold: ['jump'], until: (r) => r.time > 0.9 },
  { name: 'vault', to: [0, -90], hold: ['sprint'], until: (r) => r.m.grounded },
  { name: 'slide under', to: [0, -90], hold: ['slide'], until: beyond(-5) },
  { name: 'carve right', to: [60, -100], hold: ['slide'], until: beyond(-8.8) },
  {
    name: 'jump to the wall',
    to: [56, -110],
    tap: ['jump'],
    hold: ['jump', 'sprint'],
    until: (r) => r.m.mode === 'wallrun' || r.time > 1.2,
  },
  { name: 'run the wall', to: [6, -110], hold: ['jump', 'sprint'], until: (r) => r.feet.z < -30.5 || r.m.mode !== 'wallrun' },
  { name: 'leave the wall', to: [-8, -60], tap: ['jump'], hold: ['jump', 'sprint'], until: landed },
  { name: 'to the climb', to: [-2, -110], hold: ['sprint'], until: beyond(-49.6) },
  { name: 'climb', to: [-2, -110], tap: ['jump'], hold: ['jump', 'sprint'], pitch: 6, until: (r) => r.m.grounded && r.feet.y > 7.8 },
  { name: 'to the edge', to: [0, -110], hold: ['sprint'], pitch: 22, until: beyond(-64.6) },
  { name: 'leap', to: [0, -110], tap: ['jump'], hold: ['jump'], pitch: 31, until: (r) => r.time > 0.3 },
  { name: 'swing', to: [0, -200], tap: ['grapple'], pitch: 28, until: (r) => r.m.mode !== 'grapple' && r.time > 0.4 },
  { name: 'glide', to: [DRAFT.x + 7, DRAFT.z], tap: ['glide'], pitch: 4, until: (r) => r.feet.z < DRAFT.z + 9 },
  {
    name: 'ride the updraft',
    to: [DRAFT.x, DRAFT.z],
    pitch: 7,
    until: (r) =>
      r.feet.y > 37 && Math.abs(angleDelta(yawOf(r.m.velocity.x, r.m.velocity.z), yawOf(HILL.x - r.feet.x, HILL.z - r.feet.z))) < 0.5,
    each: (r, bot) => {
      // Around the middle, about seven meters out.
      const x = r.feet.x - DRAFT.x
      const z = r.feet.z - DRAFT.z
      const away = Math.max(0.5, Math.hypot(x, z))
      const pull = clamp((away - 7) / 5, -1, 1.2)
      bot.yaw = yawOf(-z / away - (x / away) * pull, x / away - (z / away) * pull)
    },
  },
  { name: 'cross to the hill', to: [HILL.x, HILL.z], pitch: -5, until: (r) => Math.hypot(r.feet.x - HILL.x, r.feet.z - HILL.z) < 9 },
  { name: 'fold the wing', to: [16, 14], hold: ['slide'], pitch: -14, until: landed },
  { name: 'slide the hill', to: [16, 14], hold: ['slide'], pitch: -8, until: (r) => r.feet.y < 1.5 || r.time > 7 },
  { name: 'home', to: [9, 45], hold: ['sprint'], until: (r) => Math.hypot(r.feet.x - 9, r.feet.z - 45) < 5 || r.time > 9 },
]

/** Plays the line by turning the view, pushing the stick, and pressing buttons. */
export class LineBot {
  /** Where the view should point. Legs may set this themselves. */
  yaw = 0
  leg = 0
  done = false
  readonly log: { name: string; seconds: number; mode: string; speed: number }[] = []
  private readonly game: Game
  private readonly player: Entity
  private time = 0
  private readonly held = new Set<string>()
  private readonly stop: () => void

  constructor(game: Game, player: Entity) {
    this.game = game
    this.player = player
    this.stop = game.system('input', -10, 'playground:bot', (dt) => this.step(dt))
  }

  end() {
    this.done = true
    for (const a of this.held) this.game.input.release(a)
    this.game.input.setMove(null)
    this.stop()
  }

  private step(dt: number) {
    const { input, world } = this.game
    const cam = this.game.service('camera') as CameraService
    const m = world.need(this.player, Motor)
    const r: Runner = { m, s: world.need(this.player, MoveState), feet: world.need(this.player, Transform).position, time: this.time }
    let leg = LINE[this.leg]
    if (leg.until(r)) {
      this.log.push({ name: leg.name, seconds: this.time, mode: m.mode, speed: Math.hypot(m.velocity.x, m.velocity.z) })
      if (++this.leg >= LINE.length) {
        this.end()
        return
      }
      leg = LINE[this.leg]
      this.time = r.time = 0
    }
    this.yaw = yawOf(leg.to[0] - r.feet.x, leg.to[1] - r.feet.z)
    leg.each?.(r, this)
    // Turn the view smoothly, like a hand on a mouse.
    const quick = 1 - Math.exp(-9 * dt)
    cam.yaw += angleDelta(cam.yaw, this.yaw) * quick
    cam.pitch += (((leg.pitch ?? 0) * Math.PI) / 180 - cam.pitch) * quick
    input.setMove(0, 1)
    // A tap needs a frame with the button up first, then goes down with whatever is held.
    const wanted = new Set(this.time === 0 ? [] : leg.hold)
    if (this.time > 0 && this.time < 0.06) for (const a of leg.tap ?? []) wanted.add(a)
    for (const a of leg.hold ?? []) if (this.time === 0 && this.held.has(a) && !leg.tap?.includes(a)) wanted.add(a)
    for (const a of this.held) if (!wanted.has(a)) input.release(a)
    for (const a of wanted) if (!this.held.has(a)) input.press(a)
    this.held.clear()
    for (const a of wanted) this.held.add(a)
    this.time += dt
  }
}

/** Put the player back at the top of the tower. */
export function restart(game: Game, player: Entity) {
  ;(game.service('movement') as MovementService).place(player, ...START, 0)
  const cam = game.service('camera') as CameraService
  cam.face(0, -0.1)
  cam.snap()
}
