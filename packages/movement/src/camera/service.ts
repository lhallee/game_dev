import { angleDelta, clamp, DEG, type Entity, type Game, type GameModule, Order, Player, Transform } from '@gf/core'
import { Vector3 } from 'three'
import { Motor } from '../motor.ts'
import { comfort } from './comfort.ts'
import { FollowRig } from './follow.ts'
import { copyPose, direction, easeInOut, mixPose, type Pose, pose } from './pose.ts'
import { FixedRig } from './rigs.ts'
import { type Kick, Shaker } from './shake.ts'
import { zoneAt } from './zones.ts'

declare module '@gf/core' {
  interface ServiceMap {
    camera: CameraService
  }
  interface GameEvents {
    /** One sharp push to the view, in degrees and meters. For recoil, blows, and heavy landings. */
    'camera:kick': Kick
    /** Widen the view for a moment, in degrees. */
    'camera:punch': { fov: number }
  }
}

/** Anything that decides where the camera is. Rigs are blended, so one never needs to know about another. */
export interface Rig {
  /** The player still turns the view with the mouse or stick, and moves relative to it. */
  readonly steers?: boolean
  /** It is about to take over from this view. */
  enter?(cam: CameraService, from: Pose): void
  /** Write the view for this frame. */
  update(dt: number, out: Pose, cam: CameraService): void
}

export interface BlendOptions {
  /** 0 cuts. */
  seconds?: number
  ease?: (t: number) => number
}

interface Layer {
  rig: Rig
  pose: Pose
  /** Laid on top for a while, instead of being the main rig. */
  over: boolean
  leaving: boolean
  /** Progress of the blend, 0..1. */
  weight: number
  seconds: number
  ease: (t: number) => number
}

const scratch = pose()
const away = new Vector3()

/**
 * The game's camera. It holds a stack of rigs and blends between them: a
 * follow camera at the bottom, with cutscenes, photo mode, and boss intros
 * laid on top for as long as they last.
 */
export class CameraService {
  readonly game: Game
  /** The final view this frame, shake included. */
  readonly view: Pose = pose()
  /** The view before shake, for aiming. */
  readonly steady: Pose = pose()
  /** Where the player is looking, in radians. Movement is relative to this even while a cutscene shows something else. */
  yaw = 0
  pitch = -10 * DEG
  /** How far the view tilts with the hillside on top of that, in radians. */
  tilt = 0
  /** Who the camera follows. Defaults to the player. */
  target: Entity | null = null
  /** Kept in view together with the target. Set it with `lockOn`. */
  locked: Entity | null = null
  /** Over-the-shoulder view for aiming. */
  aiming = false
  /** The default rig. */
  readonly follow = new FollowRig()
  readonly shaker = new Shaker()
  /** Seconds since the player last turned the camera. */
  idle = 99
  private readonly layers: Layer[] = []
  private fresh = true
  private room: { entity: Entity; release: (back?: BlendOptions) => void } | null = null

  constructor(game: Game) {
    this.game = game
    this.use(this.follow, { seconds: 0 })
  }

  /** Replace the main rig. */
  use(rig: Rig, o: BlendOptions = {}) {
    const mains = this.layers.filter((l) => !l.over)
    if (mains.at(-1)?.rig === rig) return
    this.add(rig, o, false)
  }

  /** Lay a rig over the current one. Call the returned function to give the view back. */
  push(rig: Rig, o: BlendOptions = {}): (back?: BlendOptions) => void {
    const layer = this.add(rig, o, true)
    return (back = {}) => {
      if (layer.leaving) return
      layer.leaving = true
      layer.seconds = back.seconds ?? layer.seconds
      if (back.ease) layer.ease = back.ease
      if (layer.seconds <= 0) layer.weight = 0
    }
  }

  private add(rig: Rig, o: BlendOptions, over: boolean): Layer {
    const seconds = o.seconds ?? 0.6
    const layer: Layer = {
      rig,
      pose: copyPose(this.steady, pose()),
      over,
      leaving: false,
      weight: seconds <= 0 ? 1 : 0,
      seconds,
      ease: o.ease ?? easeInOut,
    }
    rig.enter?.(this, this.steady)
    // Main rigs go under anything laid on top.
    let at = this.layers.length
    if (!over) while (at > 0 && this.layers[at - 1].over) at--
    this.layers.splice(at, 0, layer)
    return layer
  }

  /** The rig that decides most of the view right now. */
  get rig(): Rig {
    for (let i = this.layers.length - 1; i > 0; i--) if (this.layers[i].weight > 0.5) return this.layers[i].rig
    return this.layers[0].rig
  }
  get blending() {
    return this.layers.length > 1 && this.layers.some((l) => l.weight > 0 && l.weight < 1)
  }

  /** Which way the player is looking, as a unit vector. */
  forward(out = new Vector3()) {
    return direction(this.yaw, this.pitch + this.tilt, out)
  }
  /** Turn to face a heading at once or over the next moments. */
  face(yaw: number, pitch = this.pitch) {
    this.yaw = yaw
    this.pitch = pitch
  }
  lockOn(e: Entity | null) {
    this.locked = e
  }

  /** Forget all smoothing, after a teleport or a scene change. */
  snap() {
    this.fresh = true
  }

  /** 1 is a heavy explosion nearby. With `at`, it fades with distance. */
  shake(strength: number, seconds = 0.45, at?: Vector3) {
    if (at) {
      const d = away.copy(at).sub(this.steady.position).length()
      strength /= 1 + (Math.max(0, d - 4) / 13) ** 2
    }
    this.shaker.add(strength, seconds)
  }
  kick(k: Kick) {
    this.shaker.kick(k)
  }
  punch(degrees: number) {
    this.shaker.punch(degrees)
  }

  /** @internal Look input is applied before the simulation runs, so movement follows the freshest view. */
  _look() {
    const { input, time } = this.game
    const { x, y } = input.look
    this.idle = Math.abs(x) + Math.abs(y) > 1e-5 ? 0 : this.idle + time.realDt
    if (this.rig !== this.follow && !this.rig.steers) return
    const k = this.aiming ? 0.62 : 1
    this.yaw = angleDelta(0, this.yaw - x * k)
    this.pitch = clamp(this.pitch + y * k, -78 * DEG, 74 * DEG)
  }

  /** Rooms with a viewpoint of their own take the camera while the player is inside. */
  private enterRoom() {
    const t = this.target === null ? undefined : this.game.world.get(this.target, Transform)
    const inside = t ? zoneAt(this.game.world, t.viewPosition) : null
    const next = inside?.zone.from ? inside : null
    if (next?.entity === this.room?.entity) return
    this.room?.release({ seconds: next ? next.zone.seconds : 0.8 })
    this.room = null
    if (next?.zone.from) {
      const rig = new FixedRig(next.zone.from, 45 + next.zone.fov)
      this.room = { entity: next.entity, release: this.push(rig, { seconds: next.zone.seconds }) }
    }
  }

  /** @internal */
  _update() {
    const { game, layers } = this
    const { world } = game
    if (this.target === null || !world.exists(this.target)) {
      this.target = world.first(Player, Transform) ?? null
      if (this.target !== null) this.fresh = true
    }
    if (this.locked !== null && !world.exists(this.locked)) this.locked = null
    // Real time, so the view stays smooth through hit stop and slow motion.
    const dt = Math.min(0.1, game.time.realDt)
    this.enterRoom()
    if (this.fresh) for (const l of layers) l.rig.enter?.(this, this.steady)
    this.fresh = false
    this.tilt = 0

    for (const l of layers) {
      const step = l.seconds <= 0 ? 1 : dt / l.seconds
      l.weight = clamp(l.weight + (l.leaving ? -step : step), 0, 1)
    }
    // Drop rigs that have handed over: ones that left, and main rigs that a newer one has replaced.
    const main = layers.findLastIndex((l) => !l.over && l.weight >= 1)
    for (let i = layers.length - 1; i >= 0; i--) {
      if ((layers[i].leaving && layers[i].weight <= 0) || (i < main && !layers[i].over)) layers.splice(i, 1)
    }
    const covered = layers.findLastIndex((l) => l.weight >= 1 && !l.leaving)
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]
      // The follow rig keeps running unseen, so returning to it never jumps.
      if (i < covered && l.rig !== this.follow) continue
      l.rig.update(dt, l.pose, this)
      if (i <= covered || i === 0) copyPose(l.pose, scratch)
      else mixPose(scratch, l.pose, l.ease(l.weight), scratch)
    }
    copyPose(scratch, this.steady)
    copyPose(scratch, this.view)
    this.shaker.apply(this.view, dt, comfort.shake, comfort.motion)

    const render = game.maybe('render')
    if (!render) return
    render.view.position.copy(this.view.position)
    render.view.quaternion.copy(this.view.quaternion)
    render.view.fov = this.view.fov
    const t = this.target === null ? undefined : world.get(this.target, Transform)
    if (t) render.focus.copy(t.viewPosition)
    // Whatever gets between the player's own camera and their character opens up. Films show the world as it is.
    let own = 0
    for (const l of layers) own += ((l.rig === this.follow ? 1 : 0) - own) * l.weight
    if (!t || this.target === null) own = 0
    else {
      const tall = world.get(this.target, Motor)?.bodyHeight ?? 1.75
      const { at } = render.window
      at.copy(t.viewPosition)
      render.window.floor = at.y + tall * 0.25
      at.y += tall * 0.55
      render.window.size = tall * 0.85 * own
    }
    render.window.near = 1.3 * own
  }
}

/** Settings that other packages broadcast by id. Only the ones the camera understands are read. */
function onSetting(id: string, value: unknown) {
  if (id === 'camera.fov' && typeof value === 'number') comfort.fov = value
  else if (id === 'camera.distance' && typeof value === 'number') comfort.distance = value
  else if (id === 'camera.shake' && typeof value === 'number') comfort.shake = value
  else if (id === 'camera.follow' && typeof value === 'number') comfort.follow = value
  else if (id === 'camera.shoulder' && typeof value === 'string') comfort.shoulder = value
  else if (id === 'accessibility.reduceMotion') comfort.motion = value ? 0 : 1
}

/** Listen for an event declared by a package this one doesn't depend on. */
export function listen<T>(game: Game, name: string, fn: (e: T) => void) {
  ;(game.events as unknown as { on(n: string, f: (e: T) => void): void }).on(name, fn)
}

/** Installs the camera. It follows the player on its own; use the `camera` service for everything else. */
export function cameraModule(): GameModule {
  return {
    name: 'camera',
    init(game) {
      const cam = new CameraService(game)
      game.provide('camera', cam)
      game.system('input', 0, 'camera:look', () => cam._look())
      game.system('update', Order.update.camera, 'camera', () => cam._update())
      game.events.on('camera:shake', (e) => cam.shake(e.strength, e.seconds, e.at))
      game.events.on('camera:kick', (e) => cam.kick(e))
      game.events.on('camera:punch', (e) => cam.punch(e.fov))
      game.events.on('player:spawn', (e) => {
        cam.target = e.entity
        cam.snap()
      })
      game.events.on('move', (e) => {
        if (e.entity === cam.target) cam.follow.react(e, cam)
      })
      listen<{ entity: Entity; target: Entity | null }>(game, 'combat:lockOn', (e) => {
        if (e.entity === cam.target) cam.locked = e.target
      })
      listen<{ id: string; value: unknown }>(game, 'settings:change', (e) => onSetting(e.id, e.value))
    },
  }
}
