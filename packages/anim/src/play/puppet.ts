import { clamp, hash01, lerp, smoothstep, TAU } from '@gf/core'
import { pinOn } from '@gf/render/pin'
import { Matrix4, type Object3D, Quaternion, Vector3, Vector4 } from 'three'
import { B, bone, type Side } from '../bones.ts'
import { type Clip, findClip } from '../clip/clip.ts'
import { REFERENCE } from '../clip/posing.ts'
import { type Hold, holdOf, withShield } from '../clip/swing.ts'
import { type CharacterAsset, makePerson, type PersonView } from '../look/person.ts'
import { EXPRESSIONS, type ExpressionName } from '../model/face.ts'
import { Cloth } from '../rig/cloth.ts'
import { aimSpine, Feet, Gaze, type GroundAt, type GroundHit, gripHand, leanTo, reachOut } from '../rig/ik.ts'
import { qAxis, qMul, qRot } from '../rig/quat.ts'
import type { Rig, SocketName } from '../rig/skeleton.ts'
import { toward } from '../rig/smooth.ts'
import { findAct } from './acts.ts'
import { Animator, type Playing, type PlayOptions, setHand } from './animator.ts'
import { Carried, type Carrying, inHand, placeOf, UPRIGHT, uprightTurn } from './carry.ts'
import { FaceDriver } from './expression.ts'
import { Locomotion, type LocomotionOptions, type MoveState, moveState, readyClip, STANDING } from './locomotion.ts'
import type { HandGoal, Surroundings } from './performer.ts'
import { Stretch, smear } from './stretch.ts'

const DEG = Math.PI / 180
const v = new Vector3()
const w = new Vector3()
const u = new Vector3()
const q = new Quaternion()
const turnQ = new Quaternion()
const r0 = new Float32Array(4)
const r1 = new Float32Array(4)
const UP = new Vector3(0, 1, 0)
const spot: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0 }

export interface ActorOptions extends LocomotionOptions {
  /** Size multiplier. Bigger bodies move more slowly, as they should. */
  scale?: number
  /** Liveliness of squash and stretch. 0 turns it off; 1 is an anime hero. */
  squash?: number
  /** Id of the look, so clips made for it (`<look>/<name>`) are found first. */
  look?: string
}

/**
 * A person's body in motion. It owns the rig, plays clips over locomotion,
 * plants the feet, moves the eyes, and swings the hair and cloth. `Actor` adds
 * how it responds to what happens in a game.
 */
export class Puppet {
  readonly view: PersonView
  readonly rig: Rig
  readonly object: Object3D
  readonly clips: Animator
  readonly legs: Locomotion
  readonly feet = new Feet()
  readonly gaze = new Gaze()
  readonly face: FaceDriver
  readonly stretch: Stretch
  readonly cloth: Cloth
  readonly asset: CharacterAsset
  /** Feet, in world coordinates. */
  readonly position = new Vector3()
  yaw = 0
  readonly scale: number
  readonly height: number
  /** How it moves when no `Motor` says otherwise. */
  readonly state: MoveState = moveState()
  /** Moveset or weapon type in hand, which decides stances. `unarmed` while the weapon is put away. */
  weapon = 'unarmed'
  /** Standing ready to fight. */
  alert = false
  /** Feet find the ground under them. Off, they stay where the animation puts them. */
  planted = true
  private footed = 1
  /** Hair and cloth swing. Off, they keep their resting shape. */
  swinging = true
  /** Called for footfalls, `hit`, and other named moments. */
  onEvent: ((name: string, playing: Playing | null) => void) | null = null
  /** Level of detail in use. */
  level = 0

  readonly look: string
  private readonly size: number
  private readonly center: number
  protected hold: Hold = holdOf('unarmed')
  /** What it owns, whether or not that is in its hands. */
  private kind = 'unarmed'
  private readonly carried: Carried
  private readonly goals: Partial<Record<Side, HandGoal>> = {}
  private readonly eased: Record<Side, number> = { left: 0, right: 0 }
  private gazeAt: Vector3 | null = null
  private gazeWeight = 1
  private glanceAt: Vector3 | null = null
  private glanceWeight = 1
  private aim: Vector3 | null = null
  private aimPitch = 0
  private aimYaw = 0
  protected frozen = 0
  private jitter = 0
  private clock: number
  private effort = 0
  private readonly tint = new Vector4()
  private tintFade = 0
  /** Edge color, and how much of the body is left. */
  private readonly left = new Vector4(0, 0, 0, 1)
  private leftTo = 1
  private leftRate = 0
  private readonly tip = new Vector3()
  private readonly tipWas = new Vector3()
  private tipSpeed = 0
  private readonly air = new Vector3()
  private readonly seed: number

  constructor(asset: CharacterAsset, o: ActorOptions = {}) {
    this.asset = asset
    this.view = makePerson(asset)
    this.rig = this.view.rig
    this.object = this.rig.object
    this.look = o.look ?? ''
    this.scale = o.scale ?? 1
    this.object.scale.setScalar(this.scale)
    this.seed = o.seed ?? 1
    const legs = asset.shape.legs
    this.size = (legs / REFERENCE.joints[B.leftUpperLeg].y) * this.scale
    this.center = asset.shape.height * 0.55
    this.height = asset.shape.height * this.scale
    const style = o.style ?? asset.def.manner ?? 'plain'
    this.legs = new Locomotion({
      style,
      idle: o.idle ?? asset.def.idle ?? (typeof style === 'string' ? STANDING[style] : undefined),
      seed: this.seed,
    })
    this.clips = new Animator()
    this.clips.base = (dt, out) => this.legs.update(dt, this.scaled(), out)
    this.clips.onEvent = (name, p) => {
      if (name === 'draw') this.settle(this.next?.to ?? 'ready')
      else if (name === 'sheathe') this.settle(this.next?.to ?? 'rest')
      this.onEvent?.(name, p)
    }
    this.legs.onSwitch = (s) => this.clips.settle(s)
    this.legs.onStep = (s) => {
      if (!this.clips.on('full')) this.onEvent?.(`step-${s}`, null)
    }
    this.face = new FaceDriver(this.seed)
    this.stretch = new Stretch(o.squash ?? 1)
    this.cloth = new Cloth(asset.model.sheets, asset.colliders)
    this.carried = new Carried(this.rig)
    this.clock = hash01(this.seed, 21) * 10
    this.view.head.userData.flash = this.view.rest.userData.flash = this.tint
    this.view.head.userData.fade = this.view.rest.userData.fade = this.left
  }

  /** How it is moving right now. */
  protected moving: MoveState = this.state
  private readonly small: MoveState = moveState()
  /** Motion in units of this body, so short legs hurry and giants take their time. */
  private scaled(): MoveState {
    const m = this.moving
    const k = 1 / Math.sqrt(this.size)
    const s = this.small
    s.mode = m.mode
    s.modeTime = m.modeTime
    s.velocity.copy(m.velocity).multiplyScalar(k)
    s.yaw = m.yaw
    s.grounded = m.grounded
    s.groundNormal.copy(m.groundNormal)
    s.wallNormal.copy(m.wallNormal)
    s.anchor = m.anchor
    s.waterDepth = m.waterDepth
    s.bodyHeight = m.bodyHeight
    s.height = m.height
    return s
  }

  // --- acting ---------------------------------------------------------------

  play(what: string | Clip, o: PlayOptions = {}): Playing | null {
    const c = typeof what === 'string' ? this.find(what) : what
    return c ? this.clips.play(c, o) : null
  }
  /** The clip for an act. If it is about the weapon, that comes out first. */
  protected find(name: string): Clip | null {
    if (this.weapon !== this.kind && name !== 'sweep' && ARMED.test(findAct(name, this.kind, this.look)?.name ?? ''))
      this.carry('ready', true)
    return findAct(name, this.weapon, this.look)
  }
  stop(fade?: number) {
    this.clips.stop('full', fade)
    this.clips.stop('upper', fade)
  }
  /** Show a mood until the next one, or for `seconds`. Moods the face doesn't know look neutral. */
  express(mood: string, seconds?: number) {
    this.face.express((mood in EXPRESSIONS ? mood : 'neutral') as ExpressionName, 1, seconds)
  }
  /** Move the mouth along with a line. */
  say(text: string, seconds?: number) {
    this.face.say(text, seconds)
  }
  /** The mood underneath, worn whenever nothing else is being expressed. */
  feel(mood: string) {
    this.face.temper = (mood in EXPRESSIONS ? mood : 'neutral') as ExpressionName
  }
  lookAt(at: Vector3 | null, weight = 1) {
    this.gazeAt = at
    this.gazeWeight = weight
  }
  /** What catches the eye when nobody has said where to look. */
  glance(at: Vector3 | null, weight = 1) {
    this.glanceAt = at
    this.glanceWeight = weight
  }
  /** Turn the chest so a shot, thrust, or spell points this way. A world direction, or null. */
  aimAt(direction: Vector3 | null) {
    this.aim = direction
  }
  get squash() {
    return this.stretch.amount
  }
  set squash(amount: number) {
    this.stretch.amount = amount
  }
  strands(draw: (points: Vector3[], kind: string) => void) {
    this.cloth?.lines((points, kind) => {
      for (const p of points) p.multiplyScalar(this.scale)
      draw(points, kind)
    })
  }
  get footing() {
    return this.feet.footing
  }
  /** Keep a hand on something in the world: a lever, a railing, a moving light. Null lets go. */
  reach(side: Side, goal: HandGoal | null) {
    if (goal) this.goals[side] = goal
    else if (this.goals[side]) this.goals[side] = { ...(this.goals[side] as HandGoal), weight: 0 }
  }

  /**
   * Take a weapon in hand. `kind` is a moveset id or weapon type and decides
   * the stance; the object's grip is at its origin with the tip along +Y.
   * Pairs take the right one first. For everyone else, a second object is a
   * shield, and changes how the first is held.
   */
  wield(kind: string, ...objects: (Object3D | null)[]) {
    const { grip } = holdOf(kind)
    this.kind = objects[1] && grip !== 'dual' && grip !== 'bow' ? withShield(kind) : kind
    const hold = holdOf(this.kind)
    this.carried.take(objects, hold, this.carrying, this.asset.model.worn.torso, this.asset.shape.height / 1.7)
    this.weapon = inHand(this.carrying, hold) ? this.kind : 'unarmed'
    this.hold = holdOf(this.weapon)
    this.tipSpeed = 0
  }

  /** Where the weapon is. */
  carrying: Carrying = 'ready'
  /** Someone is reaching for the weapon. It changes places when the clip says so, or after this many seconds. */
  private next: { to: Carrying; left: number; clip: Playing | null } | null = null
  /**
   * Take the weapon out, or put it away. Hands and weapon meet on the way,
   * which takes about half a second. `quick` is for when there is no time.
   */
  carry(to: Carrying, quick = false) {
    if (to === (this.next?.to ?? this.carrying) && !(quick && this.next)) return
    const hold = holdOf(this.kind)
    const armed = this.kind !== 'unarmed'
    if (quick || !armed || this.level > 1 || inHand(to, hold) === inHand(this.carrying, hold)) return this.settle(to, quick ? 0.06 : 0.16)
    const out = inHand(to, hold)
    const right = findClip(`${out ? 'draw' : 'sheathe'}${placeOf(hold) === 'hip' ? '' : '-back'}`)
    const c = hold.grip === 'bow' ? right?.mirror : right
    if (!c) return this.settle(to)
    const clip = this.clips.play(c, { layer: 'upper', fade: 0.1, out: 0.24 })
    this.next = { to, left: (c.markers.draw ?? c.markers.sheathe ?? 0) + 0.1, clip }
  }
  /** The weapon changes places now. */
  private settle(to: Carrying, seconds = 0.14) {
    const clip = this.next?.clip
    this.next = null
    // Whoever has to hurry doesn't finish the gesture.
    if (seconds < 0.1 && clip && this.clips.on('upper') === clip) this.clips.stop('upper', 0.05)
    this.carrying = to
    this.weapon = inHand(to, holdOf(this.kind)) ? this.kind : 'unarmed'
    this.hold = holdOf(this.weapon)
    this.carried.move(to, seconds)
    this.tipSpeed = 0
  }

  pin(from: Vector3, direction: Vector3) {
    const { head, rest } = this.view
    return pinOn({ ...this.rig.skinned(), meshes: head === rest ? [rest] : [rest, head], frame: this.object }, from, direction)
  }
  attach(object: Object3D, socket: SocketName) {
    return this.rig.attach(object, socket)
  }
  socket(name: SocketName, out: Vector3, turn?: Quaternion): Vector3 {
    this.rig.socketAt(name, out, turn)
    if (turn) turn.premultiply(turnQ.setFromAxisAngle(UP, this.yaw))
    return this.toWorld(out)
  }

  freeze(seconds: number, strength = 0.03) {
    this.frozen = Math.max(this.frozen, seconds)
    this.jitter = Math.max(this.jitter, strength)
  }
  flash(r: number, g: number, b: number, strength: number, seconds = 0.12) {
    this.tint.set(r, g, b, strength)
    this.tintFade = strength / Math.max(0.01, seconds)
  }

  fade(to: number, seconds = 0.5, color: readonly [number, number, number] = [0, 0, 0]) {
    this.left.set(color[0], color[1], color[2], this.left.w)
    this.leftTo = to
    this.leftRate = Math.abs(to - this.left.w) / Math.max(1e-3, seconds)
  }
  get shown() {
    return this.left.w
  }
  crowded = false
  private armed = true
  get stride() {
    return this.size
  }

  teleported(near = false) {
    if (near) return this.cloth.bring()
    this.cloth.reset()
    this.feet.reset()
    this.legs.reset()
    this.stretch.reset()
  }

  // --- spaces ---------------------------------------------------------------

  /** Character space to world. */
  toWorld(p: Vector3): Vector3 {
    return p.multiplyScalar(this.scale).applyAxisAngle(UP, this.yaw).add(this.origin)
  }
  /** World to character space. */
  toBody(p: Vector3): Vector3 {
    return p
      .sub(this.origin)
      .applyAxisAngle(UP, -this.yaw)
      .multiplyScalar(1 / this.scale)
  }

  // --- each frame -------------------------------------------------------------

  setLevel(level: number) {
    this.level = level
    this.view.setLevel(Math.min(level, 2))
  }

  update(dt: number, around: Surroundings = {}) {
    const m = around.state ?? this.state
    this.moving = m
    const { rig, clips, legs, scale } = this
    legs.ready = this.alert ? readyClip(typeof this.hold.stance === 'string' ? this.hold.stance : 'sword') : null
    // Hit stop holds the pose, but the body still trembles.
    let step = dt
    if (this.frozen > 0) {
      this.frozen -= dt
      step = 0
    } else this.jitter = 0
    this.clock += dt
    clips.update(step, 1 / Math.sqrt(this.size))
    if (this.next) {
      this.next.left -= step
      if (this.next.left <= 0) this.settle(this.next.to)
    }
    this.carried.update(step)
    const full = clips.on('full')
    const upper = clips.on('upper')

    this.sitDown(full, m, around)

    const { pose } = clips
    rig.setPose(pose)
    this.grips(pose, full)
    rig.solve()
    this.feet.capture(rig)

    // Where feet belong on the ground, they stay there while the body leans over them.
    const grounded = full && !clips.inertia.active && full.clip.def.plant === 0 ? 0 : full ? (m.grounded ? 1 : 0) : legs.grounded
    this.tilt(full)
    this.breathe(dt, full)
    this.aimBody(dt)
    this.footed = toward(this.footed, this.planted ? 1 : 0, 0.05, dt)
    if (this.level < 2) {
      const k = 1 / scale
      v.copy(this.origin).multiplyScalar(k)
      const ground = around.ground ? this.groundScaled(around.ground) : null
      this.feet.solve(rig, pose, v, this.yaw, Math.max(step, 1e-4), ground, {
        level: grounded * this.footed,
        lock: full && (full.clip.def.plant ?? 1) < 0.5 ? 0 : 1,
        reach: this.seat > 0 ? 0 : undefined,
      })
      if (scale !== 1) for (const f of this.footing) f.at.multiplyScalar(scale)
    }

    if (this.level < 2) {
      const face = full?.clip.def.face
      let target: Vector3 | null = null
      const at = this.gazeAt ?? this.glanceAt
      if (at) target = this.toBody(w.copy(at))
      // A clip that moves the head on purpose keeps most of it.
      this.gaze.apply(rig, target, dt, (this.gazeAt ? this.gazeWeight : this.glanceWeight) * (full && !full.clip.loop ? 0.45 : 1))
      this.face.look.x = this.gaze.eyes.x
      this.face.look.y = this.gaze.eyes.y
      this.face.body(face ?? upper?.clip.def.face)
      this.face.update(dt, this.view.face)
      if (this.asset.jaw) {
        qAxis(rig.local, B.jaw * 4, 1, 0, 0, -clamp(this.view.face.talk.x, 0, 1.1) * this.asset.jaw * DEG)
        rig.solveFrom(B.jaw)
      }
    }
    this.hands(dt)
    rig.write()

    turnQ.setFromAxisAngle(UP, this.yaw)
    v.copy(this.origin).multiplyScalar(1 / scale)
    if (this.level > 0 || !this.swinging) this.cloth.rest(rig, v, turnQ)
    else if (step > 0) {
      const floor = m.grounded || m.mode === 'ground' ? v.y : v.y - 40
      this.cloth.step(rig, v, turnQ, step / Math.sqrt(scale), around.wind, floor)
    } else this.cloth.hold(rig, v, turnQ)

    // Squash, stretch, and smears come last: they bend the finished picture.
    this.air
      .copy(m.velocity)
      .applyAxisAngle(UP, -this.yaw)
      .multiplyScalar(1 / Math.sqrt(this.size))
    const aloft = 1 - legs.grounded
    this.stretch.update(step, this.air, m.mode === 'dash' ? 1 : aloft, this.center * aloft, rig.squash)
    if (step > 0) this.smears(step, full)
    rig.deform()

    if (this.tint.w > 0) this.tint.w = Math.max(0, this.tint.w - this.tintFade * dt)
    if (this.left.w !== this.leftTo) {
      const d = this.leftTo - this.left.w
      this.left.w += Math.sign(d) * Math.min(Math.abs(d), this.leftRate * dt)
    }
    // Things in hand go with the body.
    const armed = this.left.w > 0.5 && !this.crowded
    if (armed !== this.armed) {
      this.armed = armed
      this.carried.show(armed)
    }
    this.stand()
    if (this.jitter > 0) {
      const a = Math.sin(this.clock * 190) * this.jitter
      this.object.position.x += Math.cos(this.yaw) * a
      this.object.position.z -= Math.sin(this.yaw) * a
    }
  }
  /** Move the body to `position` and `yaw` without changing its pose. */
  place() {
    this.origin.copy(this.position)
    this.origin.y -= this.seat + this.sunk
    this.stand()
  }
  private stand() {
    this.object.position.copy(this.origin)
    this.object.quaternion.setFromAxisAngle(UP, this.yaw)
  }

  /** Where the body's own zero is: the feet, or below the seat it rests on. */
  private readonly origin = new Vector3()
  private seat = 0
  /** Meters below the ground, for bodies that rise from it or sink into it. */
  protected sunk = 0
  private sitting: Playing | null = null
  private onSeat = false
  /**
   * Whoever is locked onto a bench is positioned at the seat, not at the feet.
   * Clips for sitting say how high their seat is, so they can be lowered to fit.
   */
  private sitDown(full: Playing | null, m: MoveState, around: Surroundings) {
    const high = m.mode === 'locked' ? (full?.clip.def.seat ?? 0) * this.size : 0
    if (high > 0 && this.sitting !== full) {
      // If the floor is right here, they are standing on it and the seat is imagined.
      v.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
        .multiplyScalar(0.42 * this.size)
        .add(this.position)
      this.onSeat = !around.ground?.(v.x, v.y + 0.3, v.z, spot) || spot.y < this.position.y - high * 0.4
    }
    this.sitting = full
    this.seat = this.onSeat ? high : 0
    this.origin.copy(this.position)
    this.origin.y -= this.seat + this.sunk
  }

  private groundFn: GroundAt | null = null
  private groundSource: GroundAt | null = null
  private groundScaled(g: GroundAt): GroundAt {
    if (this.scale === 1) return g
    if (this.groundSource !== g) {
      const k = this.scale
      this.groundSource = g
      this.groundFn = (x, y, z, out) => {
        const ok = g(x * k, y * k, z * k, out)
        if (ok) out.y /= k
        return ok
      }
    }
    return this.groundFn as GroundAt
  }

  /** Fists close around whatever is held. */
  private grips(pose: Float32Array, full: Playing | null) {
    const { items } = this.carried
    const holding = inHand(this.carrying, holdOf(this.kind)) && items.length > 0
    if (holding) for (const h of items) setHand(pose, h.side, GRIP)
    for (const s of ['left', 'right'] as const) {
      const g = this.goals[s]
      if (g) setHand(pose, s, g.turn ? GRIP : REACH, this.eased[s])
    }
    if (!holding && !this.goals.left && !this.goals.right) return
    if (this.hold.grip === 'two' || (this.hold.grip === 'pole' && full)) setHand(pose, 'left', GRIP)
    this.rig.setPose(pose)
  }

  /** Lean and bank the whole body. */
  private tilt(full: Playing | null) {
    const { legs, rig } = this
    const k = full ? 0.25 : 1
    const forward = -(legs.pitch * (full ? 0 : 1) + legs.leanForward * k)
    const side = legs.roll * (full ? 0 : 1) + legs.leanLeft * k
    if (Math.abs(forward) + Math.abs(side) < 1e-3) return
    qAxis(r0, 0, 1, 0, 0, forward)
    qAxis(r1, 0, 0, 0, 1, side)
    qMul(r0, 0, r1, 0, r0, 0)
    const pivot = legs.pivot * this.center
    const { root } = rig
    qRot(r1, 0, r0, 0, root.x, root.y - pivot, root.z)
    const dx = r1[0] - root.x
    const dy = r1[1] + pivot - root.y
    const dz = r1[2] - root.z
    qMul(r1, 0, r0, 0, rig.q, B.hips * 4)
    rig.root.set(root.x + dx, root.y + dy, root.z + dz)
    for (let i = 0; i < 4; i++) rig.local[B.hips * 4 + i] = r1[i]
    rig.solve()
    if (legs.pivot > 0.5) this.feet.capture(rig)
  }

  /** The chest rises and falls, faster after effort. */
  private breathe(dt: number, full: Playing | null) {
    const { rig, legs } = this
    this.effort = toward(this.effort, clamp((legs.speed - 3) / 6 + (full && !full.loop ? 0.5 : 0), 0, 1), legs.speed > 3 ? 2.5 : 5, dt)
    if (this.level > 0) return
    const rate = lerp(0.24, 0.72, this.effort)
    this.breath += dt * rate
    const s = Math.sin(this.breath * TAU)
    const a = lerp(0.6, 2.2, this.effort) * DEG * s
    for (const [b, k] of [
      [B.chest, 0.6],
      [B.upperChest, 0.8],
      [B.neck, -1.1],
      [B.leftShoulder, 0.7],
      [B.rightShoulder, 0.7],
    ] as const) {
      const i = b * 4
      const sh = b === B.leftShoulder ? -1 : b === B.rightShoulder ? 1 : 0
      if (sh) qAxis(r0, 0, 0, 0, 1, a * k * sh)
      else qAxis(r0, 0, 1, 0, 0, a * k)
      qMul(rig.local, i, rig.local, i, r0, 0)
    }
    rig.solve()
  }
  private breath = 0

  private aimBody(dt: number) {
    let pitch = 0
    let yaw = 0
    if (this.aim) {
      const d = this.aim
      pitch = Math.asin(clamp(d.y / (d.length() || 1), -1, 1))
      yaw = Math.atan2(-d.x, -d.z) - this.yaw
      yaw -= Math.round(yaw / TAU) * TAU
      yaw = clamp(yaw, -0.9, 0.9)
    }
    this.aimPitch = toward(this.aimPitch, clamp(pitch, -1, 1), 0.045, dt)
    this.aimYaw = toward(this.aimYaw, yaw, 0.045, dt)
    aimSpine(this.rig, this.aimPitch * 0.8, this.aimYaw * 0.8)
    for (const s of ['left', 'right'] as const) {
      const g = this.goals[s]
      if (g) leanTo(this.rig, s, this.toBody(v.copy(g.at)), this.eased[s])
    }
  }

  private shieldUp = 0
  private upright = 0
  /** Off its feet, where a shield can't be held up. */
  protected fallen = false

  /** The second hand finds the shaft; other hands go where they were told. */
  private hands(dt: number) {
    const { rig, hold } = this
    const main = this.carried.items.find((h) => h.side === 'right')
    // At rest, a staff is held upright at the side.
    const upright = main !== undefined && this.carrying === 'rest' && hold.grip === 'pole' && !this.fallen
    this.upright = toward(this.upright, upright ? 1 : 0, 0.09, dt)
    if (this.upright > 0.01) {
      const k = this.asset.shape.height / 1.7
      rig.position(B.hips, v)
      v.set(v.x + UPRIGHT[0] * k, v.y + UPRIGHT[1] * k, v.z - UPRIGHT[2] * k)
      gripHand(rig, 'right', v, uprightTurn, this.upright)
    } else if (main && (hold.grip === 'two' || hold.grip === 'pole')) {
      rig.socketAt('handR', v, q)
      u.set(0, 1, 0).applyQuaternion(q)
      rig.socketAt('handL', w)
      // Nearest point on the shaft, kept off the other hand.
      const k = this.asset.shape.height / 1.7
      let t = w.sub(v).dot(u)
      const near = w.addScaledVector(u, -t).length()
      const gap = 0.1 * k
      if (Math.abs(t) < gap) t = t < 0 ? -gap : gap
      t = clamp(t, hold.grip === 'pole' ? -0.95 * k : -hold.gap * 1.25 * k, hold.grip === 'pole' ? 0.9 * k : -gap)
      const close = smoothstep(0.3 * k, 0.13 * k, near)
      if (close > 0.01) {
        v.addScaledVector(u, t)
        // Turn the fist just enough to wrap the shaft.
        rig.socketAt('handL', w, q)
        w.set(0, 1, 0).applyQuaternion(q)
        if (w.dot(u) < 0) u.multiplyScalar(-1)
        turnQ.setFromUnitVectors(w, u)
        gripHand(rig, 'left', v, q.premultiply(turnQ), close)
      }
    }
    if (hold.shield) {
      // However the arm is flung about, the top of a shield stays up and its face stays outward.
      this.shieldUp = toward(this.shieldUp, this.fallen ? 0 : 0.85, 0.08, dt)
      rig.socketAt('handL', v, q)
      u.set(0, 1, 0).applyQuaternion(q)
      w.set(0, 0, -1).applyQuaternion(q)
      const slack = 0.35
      u.multiplyScalar(slack).add(UP).normalize()
      w.y *= 0.3
      w.z -= 0.35
      w.addScaledVector(u, -w.dot(u)).normalize().negate()
      basis.makeBasis(rightward.crossVectors(u, w), u, w)
      gripHand(rig, 'left', v, q.setFromRotationMatrix(basis), this.shieldUp)
    }
    for (const s of ['left', 'right'] as const) {
      const g = this.goals[s]
      if (!g) continue
      this.eased[s] = toward(this.eased[s], g.weight, 0.06, dt)
      if (g.weight === 0 && this.eased[s] < 0.01) {
        delete this.goals[s]
        continue
      }
      this.toBody(v.copy(g.at))
      if (g.turn) {
        q.copy(g.turn).premultiply(turnQ.setFromAxisAngle(UP, -this.yaw))
        gripHand(rig, s, v, q, this.eased[s])
      } else reachOut(rig, s, v, this.eased[s])
    }
  }

  /** Fast blades draw out along their path; fast fists do too. */
  private smears(dt: number, full: Playing | null) {
    const { rig } = this
    const striking =
      full &&
      !full.loop &&
      full.clip.markers.hit !== undefined &&
      full.time > full.clip.markers.hit * 0.7 &&
      full.time < (full.clip.markers.end ?? full.clip.length) * 1.15
    const main = this.hold.grip === 'fists' ? undefined : this.carried.items[0]
    const side: Side = main?.side ?? 'right'
    const amount = this.stretch.amount
    if (main) {
      rig.socketAt(side === 'left' ? 'handL' : 'handR', this.tip, q)
      this.tip.addScaledVector(u.set(0, 1, 0).applyQuaternion(q), this.hold.length)
      const speed = this.tip.distanceTo(this.tipWas) / dt
      this.tipWas.copy(this.tip)
      this.tipSpeed = toward(this.tipSpeed, speed, 0.012, dt)
      const s = striking ? 1 + clamp((this.tipSpeed - 9) * 0.011, 0, 0.32) * amount : 1
      for (const h of this.carried.items) h.object.scale.y = toward(h.object.scale.y, h.long * s, 0.014, dt)
      return
    }
    if (!striking || amount === 0) return
    // An empty hand: stretch the fist and forearm along the way it is going.
    const hand = bone(side, 'Hand')
    rig.position(hand, this.tip)
    v.subVectors(this.tip, this.tipWas).multiplyScalar(1 / dt)
    this.tipWas.copy(this.tip)
    const speed = v.length()
    const s = 1 + clamp((speed - 6) * 0.03, 0, 0.45) * amount
    if (s < 1.03) return
    smear(smearM, v.multiplyScalar(1 / speed), s, this.tip)
    const first = side === 'left' ? 25 : 40
    for (let b = hand; b >= 0; b = b === hand ? first : b < first + 14 ? b + 1 : -1) premultiply(rig.matrices, b * 16, smearM.elements)
  }

  dispose() {
    this.view.dispose()
  }
}
const basis = new Matrix4()
const rightward = new Vector3()
/** Clips that make no sense with empty hands. */
const ARMED = /^(guard|ready|parry|bow|sword|longsword|greatsword|spear|staff|dual|shield)-/
const GRIP = [0.62, 0.78, 0.84, 0.88, 0.9, 0]
const REACH = [0.12, 0.04, 0.12, 0.2, 0.26, 0.5]
const smearM = new Matrix4()

function premultiply(m: Float32Array, i: number, e: ArrayLike<number>) {
  for (let c = 0; c < 16; c += 4) {
    const x = m[i + c]
    const y = m[i + c + 1]
    const z = m[i + c + 2]
    const t = m[i + c + 3]
    m[i + c] = e[0] * x + e[4] * y + e[8] * z + e[12] * t
    m[i + c + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] * t
    m[i + c + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] * t
  }
}
