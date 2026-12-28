import { angleDelta, defineComponent, type Entity, type Game, type GameModule, hypot, Order, Player, Transform, yawOf } from '@gf/core'
import { Layer, Solid } from '@gf/physics'
import { Vector3 } from 'three'
import { type CameraService, focusOf } from './camera/index.ts'
import { listen } from './camera/service.ts'
import { Motor, type MotorData, requestMove } from './motor.ts'
import { assist, movementProfile } from './profile.ts'
import { MoveState } from './state.ts'
import { LockTarget } from './zones.ts'

/** What the player's buttons have switched on. Added to the player automatically; the HUD can read it. */
export const PlayerControl = defineComponent('PlayerControl', () => ({
  /** Off while something else drives the character, such as a cutscene that walks it somewhere. */
  enabled: true,
  sprint: false,
  slide: false,
  /** A toggled slide has begun, so it lets go by itself when it runs out. */
  slid: false,
  glide: false,
  /** Fly instead of falling, for characters that can. */
  fly: false,
  /** The glider was opened with the jump button, so that button also holds it open. */
  byJump: false,
}))

/** The part of the combat service used here, so movement works with or without it. */
interface Fights {
  near(at: Vector3, radius: number, accept?: (e: Entity) => boolean): Entity[]
  hostile(a: Entity, b: Entity): boolean
  lockOn(e: Entity, target: Entity | null): void
}

const LOCK_RANGE = 32
const LOCK_LOST = 45

const DOWN = new Vector3(0, -1, 0)
const look = new Vector3()
const from = new Vector3()
const chest = new Vector3()
const to = new Vector3()

/** Turns the player's input into the character's intent, the same thing AI writes, so both obey the same rules. */
export class PlayerDriver {
  private readonly game: Game
  private swipe = 0

  constructor(game: Game) {
    this.game = game
  }

  private get cam(): CameraService | undefined {
    return this.game.maybe('camera')
  }

  /** @internal */
  _step() {
    const { world } = this.game
    world.each([Player, Motor, Transform, PlayerControl], (e, _p, m, t, c) => {
      if (c.enabled) this.drive(e, m, t.position, c)
    })
  }

  /** @internal Look input arrives once per frame, however many simulation steps the frame holds. */
  _look(dt: number) {
    this.swipe = this.swipe * Math.exp(-7 * dt) + this.game.input.look.x
  }

  private drive(e: Entity, m: MotorData, feet: Vector3, c: ReturnType<typeof PlayerControl.make>) {
    const { game, cam } = this
    const { input, world } = game
    const i = m.intent
    const s = world.get(e, MoveState)
    const playing = input.context === 'gameplay'
    const wait = 0.14 + assist.leniency
    const down = (action: string) => playing && input.down(action)

    // --- where to go ---
    const yaw = cam?.yaw ?? 0
    const cos = Math.cos(yaw)
    const sin = Math.sin(yaw)
    const { x, y } = input.move
    i.move.set(x * cos - y * sin, 0, -x * sin - y * cos)
    this.aim(e, m, feet, i.look)
    if (c.fly) {
      // Flying follows the view up and down as well.
      const pitch = cam?.pitch ?? 0
      i.move.multiplyScalar(1 - Math.abs(y) + Math.abs(y) * Math.cos(pitch))
      i.move.y = y * Math.sin(pitch)
    }
    i.fly = c.fly

    // --- held and toggled buttons ---
    const moving = hypot(x, y) > 0.6
    if (assist.toggleSprint) {
      if (playing && input.consume('sprint', 0.2)) c.sprint = !c.sprint
      if (!moving) c.sprint = false
    } else c.sprint = down('sprint')
    const locked = cam !== undefined && cam.locked !== null
    const running = assist.autoSprint && !locked && !cam?.aiming && (s?.running ?? 0) > 0.3
    i.sprint = c.sprint || running

    if (assist.toggleSlide) {
      if (playing && input.consume('slide', 0.2)) {
        c.slide = !c.slide
        c.slid = false
      }
      // Stand up again when a slide runs out. A crouch stays until pressed again.
      if (m.mode === 'slide') c.slid = true
      else if (c.slid && m.mode === 'ground' && m.modeTime > 0.25) c.slide = c.slid = false
    } else c.slide = down('slide')
    const tucked = c.slide && !i.slide
    i.slide = c.slide
    i.jumpHeld = down('jump')

    // --- glider: its own button, or jump once more with no jumps left ---
    const aloft = movementProfile(m.profile).glide.on && !m.grounded && m.mode !== 'swim' && m.mode !== 'climb' && m.mode !== 'mantle'
    const nearWall = (s?.wallTime ?? 9) < 0.3
    const again =
      playing &&
      aloft &&
      !nearWall &&
      ((m.mode === 'air' && s?.airJumps === 0 && s.airTime > 0.15) || m.mode === 'glide') &&
      !this.landing(m, feet, wait) &&
      input.consume('jump', 0.1)
    // Pressing slide folds the wing, to land in a slide.
    if (!aloft || (tucked && c.glide)) c.glide = c.byJump = false
    else if (assist.toggleGlide) {
      if (again || (playing && input.consume('glide', 0.2))) c.glide = !c.glide
    } else {
      if (again) c.byJump = true
      c.byJump &&= down('jump')
      c.glide = down('glide') || c.byJump
    }
    i.glide = c.glide

    // --- presses ---
    if (playing) {
      if (input.consume('jump', wait)) requestMove(m, 'jump', wait)
      if (input.consume('dodge', wait)) requestMove(m, 'dodge', wait)
      if (input.consume('grapple', wait)) requestMove(m, 'grapple', wait)
      if (cam && input.consume('lockOn', 0.2)) this.lock(e, cam.locked === null ? this.pick(e, cam, 0) : null)
    }
    if (cam) this.watch(e, cam, feet)

    // --- which way to face ---
    i.face = null
    if (cam?.aiming) i.face = cam.yaw
    else if (cam && cam.locked !== null && !(c.sprint && moving)) {
      const box = focusOf(cam, cam.locked)
      if (box) i.face = yawOf(box.center.x - feet.x, box.center.z - feet.z)
    }
  }

  /** Is the ground less than `seconds` away? Then a jump pressed now is meant for the landing, not for the glider. */
  private landing(m: MotorData, feet: Vector3, seconds: number): boolean {
    const drop = seconds * (0.5 * movementProfile(m.profile).jump.fall * seconds - m.velocity.y)
    if (drop <= 0) return false
    from.copy(feet)
    from.y += 0.2
    return !!this.game.maybe('physics')?.raycast(from, DOWN, drop + 0.2, { layers: Solid })
  }

  /**
   * Point from the character's chest at whatever is under the crosshair. The
   * camera sits off to one side, so its own direction would miss.
   */
  private aim(e: Entity, m: MotorData, feet: Vector3, out: Vector3) {
    const { cam } = this
    if (!cam) {
      out.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw))
      return
    }
    chest.copy(feet)
    chest.y += m.bodyHeight * 0.7
    cam.forward(look)
    const eye = cam.steady.position
    // Start level with the character, so nothing between it and the camera counts.
    const skip = Math.max(0, from.subVectors(chest, eye).dot(look)) + 0.4
    from.copy(eye).addScaledVector(look, skip)
    const hit = this.game.maybe('physics')?.raycast(from, look, 80, { layers: Solid | Layer.character, ignore: e })
    to.copy(from).addScaledVector(look, hit ? hit.distance : 80)
    out.subVectors(to, chest)
    // Something pressed against the crosshair gives no useful direction.
    if (out.length() < 1.5 || out.dot(look) <= 0) out.copy(look)
    out.normalize()
  }

  /** Lock on, or let go with null. */
  lock(e: Entity, target: Entity | null) {
    const { cam } = this
    if (cam) cam.locked = target
    this.fights()?.lockOn(e, target)
    this.swipe = 0
  }

  private fights(): Fights | undefined {
    return (this.game as unknown as { maybe(n: string): unknown }).maybe('combat') as Fights | undefined
  }

  /** The best thing to lock on to: near the middle of the view, close, and visible. `side` looks only left (1) or right (-1) of the current one. */
  private pick(e: Entity, cam: CameraService, side: number): Entity | null {
    const { world } = this.game
    const t = world.get(e, Transform)
    if (!t) return null
    const fights = this.fights()
    const list: Entity[] = fights ? fights.near(t.position, LOCK_RANGE, (o) => fights.hostile(e, o)) : []
    if (!list.length) {
      world.each([LockTarget, Transform], (o) => void (o !== e && list.push(o)))
      if (!fights && !list.length) world.each([Motor, Transform], (o) => void (o !== e && !world.has(o, Player) && list.push(o)))
    }
    const eye = cam.steady.position
    const physics = this.game.maybe('physics')
    let best: Entity | null = null
    let score = Number.POSITIVE_INFINITY
    for (const o of list) {
      if (side !== 0 && o === cam.locked) continue
      const box = focusOf(cam, o)
      if (!box) continue
      to.copy(box.center)
      const away = to.distanceTo(t.position)
      if (away > LOCK_RANGE) continue
      const off = angleDelta(cam.yaw, yawOf(to.x - eye.x, to.z - eye.z))
      if (side === 0 ? Math.abs(off) > 1.15 : Math.sign(off) !== side || Math.abs(off) > 1.6) continue
      const rank = Math.abs(off) * 1.3 + away / 28
      if (rank >= score) continue
      if (physics && !physics.clear(chest.copy(t.position).setY(t.position.y + 1.5), to, { layers: Layer.terrain | Layer.static })) continue
      score = rank
      best = o
    }
    return best
  }

  /** While locked on: a flick changes target, and distance or death lets go. */
  private watch(e: Entity, cam: CameraService, feet: Vector3) {
    if (cam.locked === null) return
    const box = focusOf(cam, cam.locked)
    if (!box || box.center.distanceTo(feet) > LOCK_LOST) {
      this.lock(e, null)
      return
    }
    if (Math.abs(this.swipe) < 0.32) return
    const next = this.pick(e, cam, this.swipe > 0 ? -1 : 1)
    this.swipe = 0
    if (next !== null) this.lock(e, next)
  }

  /** @internal A locked target fell. Move on to another one close by, or let go. */
  _fell(dead: Entity) {
    const { cam } = this
    if (!cam || cam.locked !== dead || cam.target === null) return
    const me = this.game.world.get(cam.target, Transform)
    const next = this.pick(cam.target, cam, 0)
    const near = next !== null && next !== dead && me && (focusOf(cam, next)?.center.distanceTo(me.position) ?? 99) < 14
    this.lock(cam.target, near ? next : null)
  }
}

/**
 * Lets a person play the entity that has `Player` and `Motor`. Works with a
 * keyboard and mouse, a gamepad, or touch, since it only reads named actions.
 */
export function playerModule(): GameModule {
  return {
    name: 'player',
    needs: ['movement'],
    init(game) {
      const driver = new PlayerDriver(game)
      game.provide('player', driver)
      game.system('fixed', Order.fixed.intent, 'player:intent', () => driver._step())
      game.system('input', 1, 'player:look', (dt) => driver._look(dt))
      game.world.onAdd(Player, (e) => void (game.world.has(e, PlayerControl) || game.world.add(e, PlayerControl())))
      listen<{ entity: Entity }>(game, 'combat:death', (e) => driver._fell(e.entity))
      listen<{ id: string; value: unknown }>(game, 'settings:change', ({ id, value }) => {
        if (id === 'accessibility.toggleSprint') assist.toggleSprint = value === 'toggle'
        else if (id === 'accessibility.toggleSlide') assist.toggleSlide = value === 'toggle'
      })
    },
  }
}

declare module '@gf/core' {
  interface ServiceMap {
    player: PlayerDriver
  }
}
