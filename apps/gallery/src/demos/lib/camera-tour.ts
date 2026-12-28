import { at, type Entity, type Game, hypot, Order, Transform, yawOf } from '@gf/core'
import {
  bossIntro,
  type CameraService,
  defineMovement,
  FirstPersonRig,
  LockTarget,
  Motor,
  OrbitRig,
  playShots,
  RailRig,
  requestMove,
} from '@gf/movement'
import { Vector3 } from 'three'

/**
 * A walk through every camera, on the lawn beside the training ground, with
 * someone to fight and something very large to look up at. Nothing here draws.
 */

defineMovement({
  name: 'giant',
  extends: 'heavy',
  body: { radius: 2, height: 12, crouch: 11, step: 2 },
  run: { speed: 3.4, sprint: 7 },
})
export const GIANT = 12

/** Clear ground beside the course. The giant stands in the middle, and the player runs laps around it. */
const LAWN = new Vector3(34, 0, 2)
const LAP = 12.5

export interface Cast {
  player: Entity
  rival: Entity
  giant: Entity
}
export interface View {
  name: string
  note: string
  seconds: number
  /** Whom to keep in view, if anyone. */
  lock?: 'rival' | 'giant'
  /** Which way to push the stick while nobody plays: across and forward. */
  stick: [number, number]
  /** Switch to it. Returns how to leave. */
  enter?: (cam: CameraService, cast: Cast) => () => void
}

export const VIEWS: View[] = [
  { name: 'Follow', note: 'Looks ahead, pulls back with speed, and slips past walls', seconds: 3.5, stick: [0, 1] },
  {
    name: 'Aim',
    note: 'Over the shoulder, for bows and spells',
    seconds: 2.5,
    stick: [0.5, 0.25],
    enter(cam) {
      cam.aiming = true
      return () => {
        cam.aiming = false
      }
    },
  },
  { name: 'Lock on', note: 'Keeps both fighters in the picture', seconds: 3, lock: 'rival', stick: [0.9, 0.1] },
  { name: 'Lock on, giant', note: 'Backs away and looks up to fit twelve meters of it', seconds: 3.5, lock: 'giant', stick: [-0.9, 0.1] },
  {
    name: 'Boss introduction',
    note: 'Three shots worked out from its size and what stands around it',
    seconds: 5.6,
    stick: [0, 0],
    enter: (cam, { giant }) => bossIntro(cam, giant).stop,
  },
  {
    name: 'Shots',
    note: 'Tilted, handheld, and tied to a moving character',
    seconds: 5,
    stick: [0, 1],
    enter: (cam, { player }) =>
      playShots(cam, [
        {
          from: { entity: player, offset: new Vector3(1.1, 0.35, -3.4) },
          to: { entity: player, offset: new Vector3(-0.7, 0.5, -2.6) },
          look: { entity: player, offset: new Vector3(0, 1.15, 0) },
          seconds: 2.4,
          fov: 40,
          dutch: 9,
          dutchTo: -3,
          handheld: 0.7,
        },
        {
          from: { entity: player, offset: new Vector3(-6, 2, 5) },
          to: { entity: player, offset: new Vector3(-3, 7, 8) },
          look: { entity: player, offset: new Vector3(0, 1, -2) },
          seconds: 2.8,
          fov: 42,
          blend: 0.8,
        },
      ]).stop,
  },
  {
    name: 'Rail',
    note: 'Rides beside the player along a path',
    seconds: 3.5,
    stick: [0, 1],
    enter: (cam, { player }) => {
      // An arc outside the lap, from where the player is now to well past where the lap will end.
      const p = cam.game.world.need(player, Transform).position
      const now = Math.atan2(p.z - LAWN.z, p.x - LAWN.x)
      const points = Array.from({ length: 12 }, (_, i) => {
        const a = now + 0.3 - i * 0.32
        return new Vector3(LAWN.x + Math.cos(a) * (LAP + 5), 1.7 + i * 0.16, LAWN.z + Math.sin(a) * (LAP + 5))
      })
      return cam.push(new RailRig(points, { lead: 1.5 }), { seconds: 0.9 })
    },
  },
  {
    name: 'Orbit',
    note: 'For menus and showing off a character',
    seconds: 3,
    stick: [0, 0],
    enter: (cam, { player }) => {
      const center = () =>
        cam.game.world
          .need(player, Transform)
          .viewPosition.clone()
          .add(new Vector3(0, 1.05, 0))
      return cam.push(new OrbitRig({ center, yaw: cam.yaw + 2.4, distance: 3.4, spin: 0.5, fov: 36 }))
    },
  },
  {
    name: 'First person',
    note: 'With a gentle bob that the motion setting turns off',
    seconds: 3,
    stick: [0, 1],
    enter(cam) {
      cam.use(new FirstPersonRig())
      return () => cam.use(cam.follow)
    },
  },
]

export class CameraTour {
  readonly cast: Cast
  /** False once someone takes the controls. */
  auto = true
  /** Stay with one view instead of moving on to the next. */
  hold = false
  index = -1
  onChange: ((view: View, index: number) => void) | null = null
  private left = 0
  private leave: (() => void) | undefined
  private readonly game: Game
  private readonly cam: CameraService

  constructor(game: Game, player: Entity) {
    this.game = game
    this.cam = game.service('camera')
    const { world } = game
    const rival = world.spawn(at(LAWN.x - 3, 0.05, LAWN.z + LAP - 3), Motor({ profile: 'hero' }), LockTarget({ height: 1.3, half: 0.9 }))
    const giant = world.spawn(at(LAWN.x, 0.05, LAWN.z), Motor({ profile: 'giant' }), LockTarget({ height: GIANT * 0.6, half: GIANT / 2 }))
    this.cast = { player, rival, giant }
    game.service('movement').place(player, LAWN.x, 0.05, LAWN.z + LAP, 0)
    this.cam.face(0, -0.12)
    this.cam.snap()
    game.system('fixed', Order.fixed.intent, 'tour:cast', () => {
      this.circle(rival, 4.5)
      this.circle(giant, LAP)
    })
    game.system('input', -10, 'tour:play', (dt) => this.play(dt))
  }

  show(i: number) {
    this.leave?.()
    this.index = (i + VIEWS.length) % VIEWS.length
    const view = VIEWS[this.index]
    this.left = view.seconds
    this.cam.lockOn(view.lock ? this.cast[view.lock] : null)
    this.leave = view.enter?.(this.cam, this.cast)
    this.onChange?.(view, this.index)
  }

  private play(dt: number) {
    if (!this.auto) return
    const { cam, game } = this
    const before = this.left
    this.left -= dt
    if (this.index < 0 || (this.left <= 0 && !this.hold)) this.show(this.index + 1)
    const [x, y] = VIEWS[this.index].stick
    game.input.setMove(x, y)
    if (cam.locked !== null) {
      if (this.left < 1.2 && before >= 1.2) requestMove(game.world.need(this.cast.player, Motor), 'dodge')
      return
    }
    if (y < 0.5) return
    // Laps of the lawn.
    const { position } = game.world.need(this.cast.player, Transform)
    const next = Math.atan2(position.z - LAWN.z, position.x - LAWN.x) - 0.75
    const want = yawOf(LAWN.x + Math.cos(next) * LAP - position.x, LAWN.z + Math.sin(next) * LAP - position.z)
    const off = Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw))
    cam.yaw += off * (1 - Math.exp(-3.5 * dt))
  }

  /** Face the player, keep a distance, and walk around. */
  private circle(who: Entity, gap: number) {
    const { world } = this.game
    const m = world.need(who, Motor)
    const a = world.need(who, Transform).position
    const b = world.need(this.cast.player, Transform).position
    const x = b.x - a.x
    const z = b.z - a.z
    const d = hypot(x, z) || 1
    const near = Math.max(-1, Math.min(1, (d - gap) / 3))
    m.intent.move.set((x / d) * near - (z / d) * 0.45, 0, (z / d) * near + (x / d) * 0.45).clampLength(0, 1)
    m.intent.sprint = d > gap * 1.5
    m.intent.face = m.intent.sprint ? null : yawOf(x, z)
  }
}
