import { clamp, DEG, hash01, hypot, lerp, smoothstep, TAU } from '@gf/core'
import { pinOn } from '@gf/render/pin'
import { Matrix4, type Object3D, Quaternion, type SkinnedMesh, Sphere, Vector3, Vector4 } from 'three'
import type { Clip } from '../clip/clip.ts'
import { CH, FOOT_SIZE, FOOT0, findMotion, type Motion, motionOf, POSE_SIZE } from '../creature/acts.ts'
import type { BeastAsset } from '../creature/asset.ts'
import type { Hinge, LegPlan, Plan, WingPlan } from '../creature/plan.ts'
import { getBodyMaterial } from '../look/materials.ts'
import { RigSkeleton, skinnedMesh } from '../look/model.ts'
import { order } from '../look/person.ts'
import { Cloth } from '../rig/cloth.ts'
import { type Footing, type GroundAt, twoBone } from '../rig/ik.ts'
import { qAxis, qBetween, qLerp, qMul, qRot } from '../rig/quat.ts'
import { Rig } from '../rig/skeleton.ts'
import { Follow, toward } from '../rig/smooth.ts'
import { drawnOut } from './acts.ts'
import { Playing, type PlayOptions } from './animator.ts'
import { type MoveState, moveState } from './locomotion.ts'
import type { AttackCue, CastCue, Ending, Entrance, Performer, ReactionKind, Surroundings } from './performer.ts'
import { Settle } from './settle.ts'
import { type Foot, Stepper, type Walk } from './stepper.ts'
import { BLOWS, Stretch } from './stretch.ts'

const UP = new Vector3(0, 1, 0)
const v = new Vector3()
const w = new Vector3()
const u = new Vector3()
const a = new Vector3()
const d = new Vector3()
const target = new Vector3()
const ankle = new Vector3()
const pole = new Vector3()
const turnQ = new Quaternion()
const r0 = new Float32Array(4)
const r1 = new Float32Array(4)
const frame = new Float32Array(4)
const IDENTITY = Float32Array.of(0, 0, 0, 1)

/** How a body carries itself. Angles in degrees. */
interface Manner {
  /** Neck and head at ease, when fighting, and when moving fast. */
  neck: number
  ready: number
  run: number
  /** Liveliness of breath, ears, and tail. */
  nerve: number
  /** How strongly the rhythm of the legs shows. */
  bounce: number
  tail: number
}
const MANNERS: Record<string, Manner> = {
  plain: { neck: 0, ready: -8, run: -10, nerve: 1, bounce: 1, tail: 0 },
  prowling: { neck: -12, ready: -26, run: -18, nerve: 0.9, bounce: 0.85, tail: -6 },
  heavy: { neck: -5, ready: -16, run: -10, nerve: 0.6, bounce: 0.75, tail: 0 },
  nervous: { neck: 4, ready: 6, run: -4, nerve: 2, bounce: 1.15, tail: 6 },
  proud: { neck: 7, ready: -4, run: -6, nerve: 0.8, bounce: 1, tail: 4 },
  stiff: { neck: 0, ready: -6, run: -4, nerve: 0.2, bounce: 0.5, tail: 0 },
}

/** Slow, aimless motion that never repeats. About -1..1. */
const drift = (t: number, k: number) => Math.sin(t + k * 1.7) * 0.6 + Math.sin(t * 2.31 + k * 4.1) * 0.4

export interface BeastOptions {
  scale?: number
  /** Liveliness of squash and stretch. */
  squash?: number
  look?: string
  seed?: number
}

/**
 * An animal or monster on stage. Legs step by themselves to keep up with the
 * body; everything else comes from the motions in `creature/acts.ts`, laid
 * over the way it breathes, walks, and looks around.
 */
export class Beast implements Performer {
  readonly object: Object3D
  readonly look: string
  readonly position = new Vector3()
  yaw = 0
  readonly height: number
  readonly state: MoveState = moveState()
  alert = false
  planted = true
  swinging = true
  readonly footing: readonly Footing[]
  onEvent: ((name: string, playing: Playing | null) => void) | null = null
  level = 0
  /** Creatures leap and charge where their motor takes them. */
  readonly trip = null
  readonly stride = 1

  readonly asset: BeastAsset
  readonly plan: Plan
  readonly rig: Rig
  readonly mesh: SkinnedMesh
  readonly scale: number
  readonly stepper: Stepper
  readonly stretch: Stretch
  private readonly cloth: Cloth | null
  private readonly skeleton: RigSkeleton
  private readonly manner: Manner
  private readonly seed: number
  /** Leg length in the world, which sets how fast everything happens. */
  private readonly size: number
  /** Which foot of a motion each leg follows, or -1. */
  private readonly footOf: number[]
  /** Halfway between its front and back feet, along Z. */
  private readonly middle: number

  /** What it is doing: a blow, a reaction, or an act. */
  private playing: Playing | null = null
  private flipped = false
  private role: 'act' | 'blow' | 'reaction' | '' = ''
  /** A lasting act that comes back when something else is over. */
  private lasting: { name: string; flip: boolean } | null = null
  private later: { left: number; run: () => void } | null = null
  private guarding = false
  private dead = false
  private falling: number | null = null

  private readonly pose = new Float32Array(POSE_SIZE)
  private readonly mirrored = new Float32Array(POSE_SIZE)
  private readonly settle = new Settle(POSE_SIZE)
  private hush = 0
  private clock: number
  private effort = 0
  private moving: MoveState = this.state
  private wasYaw = 0
  private turn = 0
  private aloft = 0
  private wingbeat = 0
  private readonly was = new Vector3()
  private leanForward = 0
  private leanSide = 0
  private readonly tail: Follow[]
  private readonly tailUp: Follow[]
  /** Back and out, for each ear. */
  private readonly ears: [Follow, Follow][]
  /** What the head and the tail feel as they are flung about, in the body's own space: right, up, back. 1 is as strong as gravity. */
  private readonly feltHead = new Vector3()
  private readonly feltTail = new Vector3()
  private readonly headWas = new Vector3()
  private readonly headSpeed = new Vector3()
  private readonly tailWas = new Vector3()
  private readonly tailSpeed = new Vector3()
  private unfelt = 2
  private readonly low: { neck: number; head: number; dip: number }

  private gazeAt: Vector3 | null = null
  private gazeWeight = 1
  private glanceAt: Vector3 | null = null
  private glanceWeight = 1
  private aim: Vector3 | null = null
  private gazeYaw = 0
  private gazePitch = 0
  /** Where its head has drifted to while it looks around. */
  private wander = 0
  private mood = 'neutral'
  private moodFor = Number.POSITIVE_INFINITY
  private talking = 0
  private frozen = 0
  private jitter = 0
  private readonly tint = new Vector4()
  private tintFade = 0
  private readonly left = new Vector4(0, 0, 0, 1)
  private leftTo = 1
  private leftRate = 0
  private readonly walk: Walk
  private spellKey = ''

  // Serpents only: joints from the neck to the tip of the tail, in the world.
  private readonly chain: Vector3[] = []
  private traveled = 0

  constructor(asset: BeastAsset, o: BeastOptions = {}) {
    this.asset = asset
    const { plan, shape, def } = asset
    this.plan = plan
    this.look = o.look ?? def.id
    this.scale = o.scale ?? 1
    this.seed = o.seed ?? 1
    this.rig = new Rig(shape, plan.sheets, plan.boneCount)
    this.skeleton = new RigSkeleton(this.rig.matrices)
    const g = asset.level(0)
    this.mesh = skinnedMesh(g, getBodyMaterial(), this.skeleton, plan.height)
    g.computeBoundingBox()
    const box = g.boundingBox
    if (box)
      this.mesh.boundingSphere = new Sphere(
        new Vector3(0, plan.height * 0.5, 0),
        Math.max(box.max.z, -box.min.z, box.max.x, plan.height) * 1.5,
      )
    this.mesh.userData.flash = this.tint
    this.mesh.userData.fade = this.left
    this.mesh.name = this.look
    this.object = this.rig.object
    this.object.name = this.look
    this.object.scale.setScalar(this.scale)
    this.object.add(this.mesh)
    this.height = plan.height * this.scale
    this.size = plan.legLength * this.scale
    this.manner = MANNERS[def.manner] ?? MANNERS.plain
    this.stretch = new Stretch(o.squash ?? 1)
    this.cloth = plan.sheets.length > 0 ? new Cloth(plan.sheets, plan.colliders) : null
    this.clock = hash01(this.seed, 3) * 50
    this.stepper = new Stepper(plan, def.gait)
    this.stepper.onStep = (l) => this.onEvent?.(l.side < 0 ? 'step-left' : 'step-right', this.playing)
    const n = plan.legs.length
    this.footOf = plan.legs.map((_, i) => (n === 2 ? i + 2 : i < 2 ? i : i >= n - 2 ? i - (n - 4) : -1))
    this.middle = plan.legs.reduce((sum, l) => sum + l.home.z, 0) / Math.max(1, n)
    this.tail = plan.tail.map(() => new Follow())
    this.tailUp = plan.tail.map(() => new Follow())
    this.ears = plan.ears.map(() => [new Follow(), new Follow()])
    this.footing = this.stepper.feet.map((f) => ({
      at: f.at,
      normal: f.normal,
      get down() {
        return f.air < 0
      },
    }))
    this.low = this.reachDown()
    this.walk = { position: this.position, yaw: 0, turn: 0, velocity: this.state.velocity, scale: this.scale, ground: null }
    if (plan.kind === 'serpent') for (let i = 0; i <= plan.spine.length; i++) this.chain.push(new Vector3())
  }

  /** Neck angles that bring the mouth to the ground, and how far the chest must dip to help. */
  private reachDown() {
    const { frame: f, neck, head, sockets, size } = this.plan
    if (neck.length === 0) return { neck: -40, head: -30, dip: 0 }
    const mouth = sockets.find((s) => s.name === 'mouth')
    const at = neck.map((b) => f.at[b]).concat([f.at[head]])
    const muzzle = mouth ? mouth.at : new Vector3(0, 0, -0.2 * size)
    let best = { neck: 0, head: 0, dip: 0 }
    let high = Number.POSITIVE_INFINITY
    for (let deg = 0; deg >= -128; deg -= 4) {
      let y = at[0].y
      for (let i = 0; i < neck.length; i++) {
        const t = (deg * (i + 1)) / neck.length
        const e = v.subVectors(at[i + 1], at[i])
        y += e.y * Math.cos(t * DEG) - e.z * Math.sin(t * DEG)
      }
      // The head hangs nose down, but not past vertical.
      const nod = Math.max(-74, deg * 0.75)
      y += muzzle.y * Math.cos(nod * DEG) - muzzle.z * Math.sin(nod * DEG)
      if (y < high) {
        high = y
        best = { neck: deg, head: nod - deg, dip: 0 }
      }
      if (y < 0.03 * size) return best
    }
    best.dip = clamp(
      Math.asin(clamp((high - 0.03 * size) / Math.max(0.1, -at[0].z + f.at[this.plan.root].z), 0, 0.85)) / DEG,
      0,
      this.plan.kind === 'bird' ? 58 : 34,
    )
    return best
  }

  // --- playing -----------------------------------------------------------------

  private start(m: Motion, role: typeof this.role, o: PlayOptions = {}, flip = false): Playing {
    this.playing?.finish(false)
    const p = new Playing(m.clip, { ...o, out: o.out ?? 0.24 })
    this.settle.start(o.fade ?? m.def.fade ?? 0.12)
    this.playing = p
    this.flipped = flip
    this.role = role
    return p
  }
  private end(fade = 0.22) {
    if (!this.playing) return
    this.playing.finish(false)
    this.playing = null
    this.role = ''
    this.settle.start(fade)
  }
  private seek(name: string, role: typeof this.role, o: PlayOptions = {}, flip = false) {
    const m = findMotion(name, this.look)
    return m ? this.start(m, role, o, flip) : null
  }

  play(what: string | Clip, o: PlayOptions = {}): Playing | null {
    const name = typeof what === 'string' ? what : what.name
    const flip = name.endsWith('~')
    return this.seek(flip ? name.slice(0, -1) : name, 'act', o, flip)
  }
  stop(fade = 0.2) {
    this.lasting = null
    this.later = null
    this.end(fade)
  }

  act(name: string | null, seconds = Number.POSITIVE_INFINITY): Playing | null {
    if (this.dead) return null
    this.later = null
    this.lasting = null
    if (name === null) {
      if (this.role === 'act') this.end(0.28)
      if (this.shown < 1) this.fade(1, 0.2)
      return null
    }
    if (name === 'vanish' || name === 'gone') this.fade(0, Math.min(seconds, 0.6), [0.55, 0.4, 1])
    else if (this.shown < 1) this.fade(1, 0.25, [0.55, 0.4, 1])
    const m = findMotion(name, this.look)
    if (!m) return null
    // Blows and hops go one way or the other.
    const flip = /left$/.test(name) !== /~$/.test(name) || (m.def.name === 'claw' && hash01(this.seed, Math.floor(this.clock * 3)) < 0.5)
    const c = m.clip
    if (c.loop) {
      const p = this.start(m, 'act', {}, flip)
      if (Number.isFinite(seconds)) this.later = { left: seconds, run: () => this.playing === p && this.end(0.3) }
      else this.lasting = { name, flip }
      return p
    }
    const mark = c.markers.hit
    if (mark !== undefined && Number.isFinite(seconds))
      return this.start(m, 'act', { fade: clamp(seconds * 0.35, 0.05, 0.14), warp: drawnOut(c, seconds) }, flip)
    return this.start(
      m,
      'act',
      { seconds: Number.isFinite(seconds) ? seconds : undefined, hold: seconds === Number.POSITIVE_INFINITY && c.name === 'death' },
      flip,
    )
  }

  attack(cue: AttackCue): Playing | null {
    if (this.dead) this.revive()
    this.later = null
    const named = findMotion(cue.anim?.split('/').pop() ?? '', this.look) ?? findMotion(cue.name, this.look)
    const kind = cue.volumes[0]?.kind
    const m = named ?? findMotion(kind === 'burst' ? 'slam' : kind === 'arc' ? 'claw' : 'bite')
    if (!m) return null
    const { windup, active, recovery } = cue.timing
    const marks = Object.keys(m.clip.markers).length
    const phases = marks === 2 ? [windup, active, recovery] : marks === 1 ? [windup, active + recovery] : undefined
    return this.start(m, 'blow', { phases, seconds: phases ? undefined : windup + active + recovery, fade: Math.min(0.09, windup * 0.6) })
  }
  phase(name: 'windup' | 'active' | 'recovery') {
    const p = this.playing
    if (this.role !== 'blow' || !p?.warp) return
    const want = name === 'active' ? p.clip.markers.hit : name === 'recovery' ? p.clip.markers.end : undefined
    if (want !== undefined && Math.abs(p.warp.when(want) - p.warp.when(p.time)) > 0.025) {
      p.seek(want)
      this.settle.start(0.06)
    }
  }
  charge(holding: boolean) {
    const p = this.playing
    if (this.role !== 'blow' || !p) return
    if (holding) p.pauseAt((p.clip.markers.hit ?? p.clip.length) * 0.8)
    else p.resume()
  }
  attackEnded(cancelled: boolean) {
    if (cancelled && this.role === 'blow') this.end(0.14)
  }

  react(kind: ReactionKind, direction: Vector3 | null, seconds: number) {
    if (this.dead) return
    this.later = null
    const from = direction ? this.side(direction) : 'front'
    if (direction && BLOWS[kind]) this.stretch.hit(v.copy(direction).applyAxisAngle(UP, -this.yaw), BLOWS[kind])
    switch (kind) {
      case 'flinch':
        this.seek(
          from === 'front' ? 'hit' : from === 'back' ? 'hit-back' : 'hit-side',
          'reaction',
          { fade: 0.03, seconds: clamp(seconds * 1.3, 0.32, 0.9) },
          from === 'right',
        )
        break
      case 'stagger':
      case 'parried':
      case 'guardbreak':
        this.seek('hit', 'reaction', { fade: 0.03, seconds: 0.5 })
        this.later = {
          left: 0.3,
          run: () => {
            const p = this.seek('stagger', 'reaction', { fade: 0.2 })
            this.later = { left: Math.max(0.2, seconds - 0.3), run: () => this.playing === p && this.end(0.3) }
          },
        }
        break
      case 'airborne':
        this.seek('thrown', 'reaction', { fade: 0.06 }, from === 'left')
        break
      case 'down':
      case 'wallsplat':
        this.stretch.impact(8)
        this.seek('downed', 'reaction', { fade: 0.12 }, from === 'left')
        break
      case 'rising':
        this.seek('rise', 'reaction', { fade: 0.1, seconds: Number.isFinite(seconds) ? seconds : undefined }, this.flipped)
        break
    }
  }
  jolt(strength: number, direction: Vector3 | null) {
    if (this.dead) return
    this.stretch.impact(3 + strength * 5)
    if (!this.playing && strength > 0.3) this.react('flinch', direction, 0.2)
  }
  private side(direction: Vector3): 'front' | 'back' | 'left' | 'right' {
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    const ahead = -direction.x * s - direction.z * c
    const left = -direction.x * c + direction.z * s
    if (Math.abs(ahead) >= Math.abs(left) * 0.8) return ahead < 0 ? 'front' : 'back'
    return left < 0 ? 'left' : 'right'
  }
  guard(up: boolean) {
    this.guarding = up
    if (!up && this.playing?.clip.name === 'brace') this.end(0.2)
  }

  enter(how: Entrance) {
    if (how === 'none') return
    if (how === 'rise' || (how === 'burst' && this.plan.buried)) {
      this.seek('emerge', 'act', { fade: 0 })
      this.settle.reset()
    } else if (how === 'drop') this.stretch.spring(9)
    else {
      this.fade(0, 0)
      this.fade(1, how === 'burst' ? 0.14 : 0.7, [0.6, 0.5, 1])
      if (how === 'burst') this.stretch.spring(12)
    }
  }
  die(direction: Vector3 | null, how: Ending = 'fall') {
    if (this.dead) return
    this.dead = true
    this.later = null
    this.lasting = null
    this.guarding = false
    const from = direction ? this.side(direction) : 'front'
    const flip = from === 'right' || (from !== 'left' && hash01(this.seed, 77) < 0.5)
    const lying = this.playing?.clip.name === 'downed'
    if (this.playing?.clip.name === 'thrown' || (!this.moving.grounded && this.moving.mode !== 'ground')) {
      this.seek('thrown', 'reaction', { fade: 0.08 }, flip)
      this.falling = 0
    } else this.seek('death', 'reaction', { fade: lying ? 0.3 : 0.05, hold: true, from: lying ? 0.96 : 0 }, lying ? this.flipped : flip)
    if (how === 'fall') return
    this.later = {
      left: how === 'burst' ? 0.08 : 0.85,
      run: () =>
        this.fade(
          0,
          how === 'burst' ? 0.1 : how === 'crumble' ? 1.1 : 1.5,
          how === 'crumble' ? [0, 0, 0] : how === 'burst' ? [1.6, 0.9, 0.4] : [0.55, 0.45, 1.1],
        ),
    }
  }
  revive() {
    if (!this.dead) return
    this.dead = false
    this.falling = null
    this.end(0.3)
    this.fade(1, 0.3)
  }
  moved(kind: string, speed: number) {
    if (this.dead) return
    const m = this.moving
    if (kind === 'jump' || kind === 'airjump' || kind === 'walljump') this.stretch.spring(Math.max(3, m.velocity.y))
    else if (kind === 'land') {
      this.stretch.impact(speed)
      if (this.playing?.clip.name === 'leap') this.seek('pounced', 'act', { fade: 0.05 })
    } else if (kind === 'dodge' && this.role !== 'reaction') this.seek('hop', 'act', { fade: 0.05 })
  }
  cast(cue: CastCue | null) {
    if (this.dead) return
    if (!cue) {
      if (this.spellKey && this.role === 'act') this.end(0.3)
      this.spellKey = ''
      return
    }
    if (cue.key === this.spellKey) return
    this.spellKey = cue.key
    this.seek(/gather|channel|hold|circle|chant/.test(cue.clip) ? 'brace' : 'roar', 'act', { fade: 0.2 })
  }

  // --- mind ----------------------------------------------------------------------

  express(mood: string, seconds = Number.POSITIVE_INFINITY) {
    this.mood = mood
    this.moodFor = seconds
  }
  feel(mood: string) {
    this.mood = mood
    this.moodFor = Number.POSITIVE_INFINITY
  }
  say(text: string, seconds = clamp(text.length * 0.06, 0.4, 3)) {
    this.talking = Math.max(this.talking, seconds)
  }
  lookAt(at: Vector3 | null, weight = 1) {
    this.gazeAt = at
    this.gazeWeight = weight
  }
  glance(at: Vector3 | null, weight = 1) {
    this.glanceAt = at
    this.glanceWeight = weight
  }
  aimAt(direction: Vector3 | null) {
    this.aim = direction
  }

  // --- things ----------------------------------------------------------------------

  get squash() {
    return this.stretch.amount
  }
  set squash(amount: number) {
    this.stretch.amount = amount
  }
  strands(draw: (points: Vector3[], kind: string) => void) {
    const { plan, rig, scale } = this
    const point = (bone: number, up = 0) =>
      rig
        .point(bone, v.set(0, up, 0), new Vector3())
        .multiplyScalar(scale)
        .applyAxisAngle(UP, this.yaw)
        .add(this.position)
    if (plan.tail.length > 1) draw([...plan.tail.map((b) => point(b)), this.socket('tail', new Vector3())], 'tail')
    const { kind } = this.asset.def.head.ears
    const long = plan.height * (kind === 'long' ? 0.3 : kind === 'flop' ? -0.13 : 0.13)
    for (const b of plan.ears) draw([point(b), point(b, long)], 'ear')
    this.cloth?.lines((points, name) => {
      for (const p of points) p.multiplyScalar(scale)
      draw(points, name)
    })
  }
  reach() {}
  wield() {}
  carry() {}
  readonly carrying = 'ready' as const
  pin(from: Vector3, direction: Vector3) {
    return pinOn({ ...this.rig.skinned(), meshes: [this.mesh], frame: this.object }, from, direction)
  }
  attach(object: Object3D, socket: string): () => void {
    return this.rig.attach(object, this.known(socket))
  }
  private known(name: string) {
    return this.rig.sockets.has(name) ? name : name === 'eyes' || name === 'mouth' ? 'head' : 'chest'
  }
  socket(name: string, out: Vector3, turn?: Quaternion): Vector3 {
    this.rig.socketAt(this.known(name), out, turn)
    if (turn) turn.premultiply(turnQ.setFromAxisAngle(UP, this.yaw))
    return out.multiplyScalar(this.scale).applyAxisAngle(UP, this.yaw).add(this.position)
  }

  freeze(seconds: number, strength = 0.03) {
    this.frozen = Math.max(this.frozen, seconds)
    this.jitter = Math.max(this.jitter, strength * Math.min(1, this.height))
  }
  flash(r: number, g: number, b: number, strength: number, seconds = 0.12) {
    this.tint.set(r, g, b, strength)
    this.tintFade = strength / Math.max(0.01, seconds)
  }
  fade(to: number, seconds = 0.5, color: readonly [number, number, number] = [0, 0, 0]) {
    this.left.set(color[0], color[1], color[2], this.left.w)
    this.leftTo = to
    if (seconds <= 0) this.left.w = to
    this.leftRate = Math.abs(to - this.left.w) / Math.max(1e-3, seconds)
  }
  get shown() {
    return this.left.w
  }
  crowded = false
  teleported(near = false) {
    if (near) return this.cloth?.bring()
    this.cloth?.reset()
    this.stretch.reset()
    this.was.copy(this.moving.velocity)
    this.wasYaw = this.yaw
    this.walk.yaw = this.yaw
    this.stepper.reset(this.walk)
    for (const t of [...this.tail, ...this.tailUp, ...this.ears.flat()]) t.snap(0)
    this.unfelt = 2
    this.layOut()
  }
  setLevel(level: number) {
    if (level === this.level) return
    const i = Math.min(level, 2)
    if (!this.asset.built(i)) return order(this.asset, this.asset.key, i)
    this.level = level
    this.mesh.geometry = this.asset.level(i)
  }

  // --- each frame ---------------------------------------------------------------------

  update(dt: number, around: Surroundings = {}) {
    const m = around.state ?? this.state
    this.moving = m
    let step = dt
    if (this.frozen > 0) {
      this.frozen -= dt
      step = 0
    } else this.jitter = 0
    this.clock += dt
    this.think(dt, step)

    const flies = this.plan.wings.length > 0
    const flying = m.mode === 'fly' || m.mode === 'glide' || (flies && !m.grounded && m.mode === 'air')
    const off = flying || (!m.grounded && m.mode !== 'ground' && m.mode !== 'locked' && m.mode !== 'swim')
    this.aloft = toward(this.aloft, off ? 1 : 0, off ? 0.04 : 0.025, step)
    if (step > 0) {
      let turn = this.yaw - this.wasYaw
      turn -= Math.round(turn / TAU) * TAU
      this.turn = toward(this.turn, clamp(turn / step, -8, 8), 0.06, step)
      this.wasYaw = this.yaw
    }
    const { walk } = this
    walk.yaw = this.yaw
    walk.turn = this.turn
    walk.velocity = m.velocity
    walk.ground = (this.planted && around.ground) || null
    if (off) this.stepper.hang(walk)
    else if (step > 0 && this.plan.legs.length > 0) this.stepper.update(step, walk)
    this.lean(step)

    const { pose } = this
    pose.fill(0)
    this.live(pose, step, flying)
    const p = this.playing
    if (p) this.sample(p, pose)
    const now = this.settle.apply(pose, step)

    if (this.plan.kind === 'serpent') this.slither(now, step, around.ground ?? null)
    else this.stand(now, step, flying)
    this.finish(now, step, dt, around, m)
  }

  /** What to do next: timers, endings, and going back to what it was doing. */
  private think(dt: number, step: number) {
    if (this.later && step > 0) {
      this.later.left -= step
      if (this.later.left <= 0) {
        const { run } = this.later
        this.later = null
        run()
      }
    }
    if (this.falling !== null) {
      this.falling += step
      if (this.falling > 0.12 && (this.moving.grounded || this.moving.mode === 'ground')) {
        this.falling = null
        this.stretch.impact(9)
        this.seek('death', 'reaction', { fade: 0.08, hold: true, from: 0.6 }, this.flipped)
      }
    }
    this.moodFor -= dt
    if (this.moodFor <= 0) {
      this.mood = 'neutral'
      this.moodFor = Number.POSITIVE_INFINITY
    }
    this.talking = Math.max(0, this.talking - dt)
    const p = this.playing
    if (p) {
      p.advance(step, (name, q) => this.onEvent?.(name, q))
      if (p.ended && !p.hold) {
        this.playing = null
        this.role = ''
        this.settle.start(p.out)
      }
    }
    if (!this.playing && !this.dead) {
      if (this.guarding) this.seek('brace', 'act', { fade: 0.1 })
      else if (this.lasting) this.seek(this.lasting.name, 'act', { fade: 0.3 }, this.lasting.flip)
    }
  }

  private sample(p: Playing, pose: Float32Array) {
    const m = motionOf(p)
    if (!m) return
    if (!this.flipped) return m.sample(p.time, p.weight, pose)
    const t = this.mirrored
    t.fill(0)
    m.sample(p.time, p.weight, t)
    for (const c of SIDEWAYS) t[c] = -t[c]
    for (let i = 0; i < FOOT0; i++) pose[i] += t[i]
    for (let f = 0; f < 4; f++) for (let k = 0; k < FOOT_SIZE; k++) pose[FOOT0 + f * FOOT_SIZE + k] += t[FOOT0 + (f ^ 1) * FOOT_SIZE + k]
  }

  /** Leaning into speed and turns. */
  private lean(dt: number) {
    if (dt <= 0) return
    const { velocity } = this.moving
    v.subVectors(velocity, this.was).multiplyScalar(1 / dt)
    this.was.copy(velocity)
    const s = Math.sin(this.yaw)
    const c = Math.cos(this.yaw)
    const ahead = -v.x * s - v.z * c
    const speed = -velocity.x * s - velocity.z * c
    this.leanForward = toward(this.leanForward, clamp(ahead * 0.35, -9, 9), 0.09, dt)
    this.leanSide = toward(this.leanSide, clamp(-speed * this.turn * 1.5, -18, 18), 0.09, dt)
  }

  /** Everything a body does without being told: breathing, walking, looking about. */
  private live(pose: Float32Array, dt: number, flying: boolean) {
    const { stepper, manner, clock, plan } = this
    const { bob, going, pace } = stepper
    const p = this.playing
    const def = p ? motionOf(p)?.def : null
    this.hush = toward(this.hush, this.dead ? 1 : def && !def.loose ? 0.8 : 0, 0.07, dt)
    const k = 1 - this.hush
    const fast = clamp((pace - 0.6) / 1.4, 0, 1)
    this.effort = toward(this.effort, clamp(pace / 2.4 + (this.role === 'blow' ? 0.5 : 0), 0, 1), pace > 1 ? 2 : 5, dt)
    const still = (1 - going) * k
    const nerve = manner.nerve

    // The rhythm of the legs.
    pose[CH.y] += bob.up * manner.bounce * k
    pose[CH.pitch] += bob.rock * manner.bounce * k - this.leanForward * k
    pose[CH.y] -= (Math.sin(bob.rock * DEG) * 0.4 * this.length()) / plan.legLength
    pose[CH.bend] += bob.flex * k
    pose[CH.roll] += (bob.sway * 0.5 - this.leanSide) * k
    pose[CH.coil] += clamp(this.turn * 9, -26, 26) * k + bob.sway * k
    pose[CH.neck] -= bob.rock * 0.9 * k + bob.flex * 0.35 * k
    if (going > 0.01 && plan.kind !== 'crawler') pose[CH.neck] += Math.cos(stepper.phase * TAU * 2 + 0.7) * 2.2 * going * (1 - fast) * k
    pose[CH.neckYaw] += clamp(this.turn * 12, -30, 30) * k
    pose[CH.neck] += lerp(this.alert ? manner.ready : manner.neck, manner.run, fast * going) * k
    pose[CH.head] -= lerp(this.alert ? manner.ready : manner.neck, manner.run, fast * going) * 0.62 * k
    pose[CH.ears] += (this.alert ? -0.55 : 0) + fast * going * -0.6

    // At ease.
    const breath = Math.sin(clock * lerp(1.5, 5.5, this.effort) * (0.7 + 0.3 * nerve))
    pose[CH.y] += breath * 0.004 * k
    pose[CH.roll] += drift(clock * 0.41, 1) * 1.1 * still
    pose[CH.x] += drift(clock * 0.41, 1) * 0.012 * still
    if (!this.gazeAt && !this.glanceAt) {
      // Looks one way for a while, then another.
      const beat = Math.floor(clock * 0.22 * nerve + this.seed * 0.37)
      const yaw = (hash01(beat, this.seed, 1) - 0.5) * 60
      this.wander = toward(this.wander, yaw * still, 0.16 / nerve, dt)
    } else this.wander = toward(this.wander, 0, 0.15, dt)
    pose[CH.neckYaw] += this.wander * 0.6
    pose[CH.headYaw] += this.wander * 0.4
    pose[CH.neck] += drift(clock * 0.5, 4) * 2.2 * still
    // Ears flick on their own.
    const flick = Math.floor(clock * 0.9 * nerve)
    if (hash01(flick, this.seed, 5) < 0.3) pose[CH.ears] += Math.sin(clamp((clock * 0.9 * nerve - flick) * 5, 0, 1) * TAU) * 0.4 * k
    const blink = Math.floor(clock * 0.42)
    const t = clock * 0.42 - blink
    if (t < 0.06 && hash01(blink, this.seed, 9) < 0.8) pose[CH.blink] = Math.max(pose[CH.blink], Math.sin((t / 0.06) * Math.PI))
    // An abdomen is heavier than a tail.
    const light = plan.kind === 'crawler' ? 0.25 : 1
    pose[CH.tail] += (manner.tail + fast * going * 16 + (this.alert ? 10 : 0)) * light
    pose[CH.tailYaw] +=
      drift(clock * 0.9 * nerve, 7) * 9 * still -
      clamp(this.turn * 16, -40, 40) +
      Math.sin(stepper.phase * TAU) * 7 * going * (1 - fast) * light
    switch (this.mood) {
      case 'happy':
      case 'amused':
      case 'warm':
        pose[CH.tailYaw] += Math.sin(clock * 13) * 26 * k
        pose[CH.tail] += 16
        pose[CH.ears] += 0.3
        break
      case 'afraid':
      case 'sad':
      case 'ashamed':
        pose[CH.neck] -= 14 * k
        pose[CH.tail] -= 40
        pose[CH.ears] -= 0.8
        break
      case 'angry':
      case 'focused':
      case 'determined':
        pose[CH.ears] -= 0.5
        pose[CH.jaw] += 0.12 * k
        break
      case 'wary':
      case 'surprised':
        pose[CH.neck] += 8 * k
        pose[CH.ears] += 0.8
        break
    }
    if (this.talking > 0) {
      pose[CH.jaw] += Math.max(0, Math.sin(clock * 21) * 0.4 + Math.sin(clock * 13.3) * 0.3)
      pose[CH.neck] += 5
    }

    // In the air.
    const { aloft } = this
    if (aloft > 0.01) {
      const { velocity } = this.moving
      const flat = hypot(velocity.x, velocity.z) / Math.sqrt(9.8 * this.size)
      if (flying) {
        const cruise = smoothstep(0.6, 2.6, flat)
        const climb = clamp(velocity.y / 4, -1, 1)
        const effort = clamp(1 - cruise * 0.45 + climb * 0.6, 0.12, 1.2)
        this.wingbeat += dt * lerp(1.7, 3.4, effort) * clamp(0.62 / Math.sqrt(this.size), 0.4, 3.2)
        const beat = this.wingbeat * TAU
        const small = this.manner.nerve
        pose[CH.wings] += aloft * (1 - 0.22 * Math.max(0, Math.sin(beat + 0.9)))
        pose[CH.flap] += aloft * (6 + Math.cos(beat) * 40 * effort)
        pose[CH.sweep] += aloft * (cruise * 12 - 8 * Math.sin(beat) * effort)
        pose[CH.y] -= aloft * Math.cos(beat + 0.5) * 0.1 * effort * k
        pose[CH.pitch] += aloft * k * (lerp(26, 2, cruise) + climb * 12 + Math.sin(beat) * 3)
        pose[CH.neck] -= aloft * k * lerp(20, -4, cruise)
        pose[CH.roll] += aloft * k * drift(clock * 0.7, 3) * 5 * small
      } else {
        pose[CH.pitch] += aloft * k * clamp(velocity.y * 2.4, -16, 18)
        pose[CH.bend] -= aloft * k * 5
        pose[CH.wings] += aloft * 0.8
        pose[CH.flap] += aloft * 24
      }
    }
  }
  private length() {
    return this.plan.kind === 'beast' ? this.asset.def.beast.length * this.plan.size : 0.4 * this.plan.size
  }

  private turnBone(bone: number, pitch: number, yaw: number, roll: number) {
    const { local } = this.rig
    const i = bone * 4
    qAxis(r0, 0, 0, 1, 0, yaw * DEG)
    qAxis(r1, 0, 1, 0, 0, pitch * DEG)
    qMul(local, i, r0, 0, r1, 0)
    if (roll !== 0) {
      qAxis(r1, 0, 0, 0, 1, -roll * DEG)
      qMul(local, i, local, i, r1, 0)
    }
  }

  /** Pose a body that stands on legs. */
  private stand(pose: Float32Array, dt: number, flying: boolean) {
    const { rig, plan, stepper, scale } = this
    const L = plan.legLength
    const rest = plan.frame.at[plan.root]
    // Uneven ground tips the body and lifts it.
    const span = Math.max(0.1, this.length() * 0.9)
    const front = stepper.front / scale
    const rear = stepper.rear / scale
    // It leans against the slope a little: long front legs going down, long back legs going up.
    const slope = plan.legs.length > 2 ? (Math.atan2(front - rear, span) / DEG) * 0.8 : 0
    const upright = 1 - clamp(pose[CH.drop], 0, 1) * 0.3
    const low = clamp(pose[CH.low], 0, 1.1)
    // Birds stand tipped up, and level out to fly, peck, or lie down.
    const tilt = (plan.tilt ?? 0) * (1 - this.aloft) * (1 - Math.min(1, low)) * upright
    const pitch = pose[CH.pitch] + tilt + slope * upright + pose[CH.bend] * 0.5 - low * this.low.dip
    const roll = pose[CH.roll]
    const drop = clamp(pose[CH.drop], 0, 1)
    const lying = lerp(plan.belly, plan.side, Math.abs(Math.sin(roll * DEG)))
    // The body hinges at the hips, so on a slope they sit higher or lower than its middle.
    const under = (front + rear) * 0.5 - (rest.z - this.middle) * Math.sin(slope * DEG) - Math.abs(front - rear) * 0.06
    let y = rest.y + pose[CH.y] * L + under
    y = lerp(y, lying + under, drop)
    y -= pose[CH.bury] * (plan.height * 1.25)
    rig.root.set(rest.x + pose[CH.x] * L, y, rest.z - pose[CH.z] * L)
    this.turnBone(plan.root, pitch, pose[CH.yaw], roll)

    const n = plan.spine.length
    plan.spine.forEach((b, i) => {
      const k = (i + 1) / ((n * (n + 1)) / 2)
      this.turnBone(b, -pose[CH.bend] * k, pose[CH.coil] / n, pose[CH.twist] / n)
    })
    this.neck(pose, pitch - tilt, dt, low, tilt)
    this.tails(pose, dt)
    for (const x of plan.wings) this.wing(x, pose, flying)
    rig.solve()

    for (let i = 0; i < plan.legs.length; i++) this.leg(plan.legs[i], stepper.feet[i], this.footOf[i], pose, drop)
  }

  private neck(pose: Float32Array, pitch: number, dt: number, low: number, tilt = 0) {
    const { plan } = this
    // Where to look, seen from the chest.
    let yaw = 0
    let up = 0
    const at = this.gazeAt ?? this.glanceAt
    const p = this.playing
    const def = p ? motionOf(p)?.def : null
    const weight = this.dead
      ? 0
      : (this.gazeAt ? this.gazeWeight : this.glanceWeight) * (def && !def.loose ? 0.55 : 1) * (1 - Math.min(1, low))
    if (at || this.aim) {
      if (this.aim) d.copy(this.aim)
      else {
        this.rig.position(plan.head, v).multiplyScalar(this.scale).applyAxisAngle(UP, this.yaw).add(this.position)
        d.subVectors(at as Vector3, v)
      }
      yaw = Math.atan2(-d.x, -d.z) - this.yaw
      yaw -= Math.round(yaw / TAU) * TAU
      up = Math.atan2(d.y, hypot(d.x, d.z))
      const behind = smoothstep(2.7, 1.9, Math.abs(yaw))
      yaw = clamp(yaw * behind, -1.35, 1.35)
      up = clamp(up * behind, -0.85, 0.95)
    }
    this.gazeYaw = toward(this.gazeYaw, (yaw / DEG) * weight, 0.09, dt)
    this.gazePitch = toward(this.gazePitch, (up / DEG) * weight, 0.09, dt)
    const n = plan.neck.length
    const turn = pose[CH.neckYaw] + this.gazeYaw * (n > 0 ? 0.6 : 0)
    const lift = pose[CH.neck] + this.gazePitch * (n > 0 ? 0.45 : 0) + low * this.low.neck
    const { reach } = CH
    plan.neck.forEach((b, i) => {
      const stretch = pose[reach] * (i === 0 ? -20 : 12)
      this.turnBone(b, lift / n + stretch, turn / n, 0)
    })
    // The head keeps itself level while the body rocks underneath.
    const steady = this.dead ? 0 : clamp(-pitch * 0.55, -22, 22) * (1 - Math.min(1, Math.abs(pose[CH.roll]) / 60))
    this.turnBone(
      plan.head,
      pose[CH.head] + this.gazePitch * (n > 0 ? 0.55 : 1) + low * this.low.head + pose[reach] * 8 + steady - tilt,
      pose[CH.headYaw] + this.gazeYaw * (n > 0 ? 0.4 : 1),
      pose[CH.headRoll],
    )
    const open = clamp(pose[CH.jaw], 0, 1.1) * plan.gape
    if (plan.jaw >= 0) this.turnBone(plan.jaw, -open, 0, 0)
    if (plan.petals) this.hinge(plan.petals, open)
    if (plan.lids) this.hinge(plan.lids, clamp(pose[CH.puff] * 90 + pose[CH.wings] * 45, 0, 70))
    const [soft, quick] = EARS[this.asset.def.head.ears.kind] ?? EARS.point
    const felt = this.feltHead
    const hangs = this.asset.def.head.ears.kind === 'flop'
    plan.ears.forEach((b, i) => {
      const e = clamp(pose[CH.ears], -1.2, 1)
      const s = i === 0 ? 1 : -1
      const [back, out] = this.ears[i]
      // A hanging ear never swings far forward: the eye is there.
      const p = back.to(clamp(felt.z * 34, hangs ? -12 : -30, 62) * soft, quick, 0.24, dt)
      // Hanging ears lift as the head drops away under them, and slap down when it stops.
      const lift = hangs ? felt.x * s * -30 + clamp(felt.y, -0.4, 1.4) * 40 : clamp(felt.x * 30, -30, 30)
      const r = out.to(clamp(lift, -30, 74) * soft, quick, 0.24, dt)
      this.turnBone(b, (e < 0 ? -e * 52 : -e * 12) + (hangs ? -p : p), s * e * 14, hangs ? s * r : r)
    })
  }
  private hinge(parts: readonly Hinge[], deg: number) {
    const { local } = this.rig
    for (const h of parts) qAxis(local, h.bone * 4, h.axis[0], h.axis[1], h.axis[2], deg * DEG)
  }

  /** Each joint of the tail follows the one before it, a little late. */
  private tails(pose: Float32Array, dt: number) {
    const { plan, feltTail: felt, swinging } = this
    const n = plan.tail.length
    const slack = this.dead || plan.kind === 'crawler' ? 0 : 1
    let yaw = pose[CH.tailYaw] - clamp(felt.x * 26, -44, 44) * slack
    let up = pose[CH.tail] - pose[CH.pitch] * 0.5 + clamp(felt.y * 12, -20, 26) * slack
    const slow = Math.sqrt(Math.max(0.3, this.scale))
    for (let i = 0; i < n; i++) {
      if (!swinging) {
        this.tail[i].snap(yaw)
        this.tailUp[i].snap(up)
      }
      yaw = this.tail[i].to(yaw, lerp(4.2, 2.6, i / n) / slow, 0.5, dt)
      up = this.tailUp[i].to(up, lerp(4.2, 2.8, i / n) / slow, 0.55, dt)
      const k = n === 1 ? 1 : 2.1 / n
      // Up means the far end rises, which is nose down for a bone that points back.
      this.turnBone(plan.tail[i], -(up * k * (i === 0 ? 1.2 : 0.9) + pose[CH.tailCurl] / n), -yaw * k, 0)
    }
  }

  private wing(x: WingPlan, pose: Float32Array, flying: boolean) {
    const { rig } = this
    const s = x.side
    const fold = 1 - clamp(pose[CH.wings], 0, 1)
    const flap = pose[CH.flap]
    const sweep = pose[CH.sweep]
    const lag = flying ? this.wingbeat * TAU : 0
    const bend = flying ? 18 * Math.sin(lag - 0.6) : 0
    // Turn about the forward axis raises a wing; turn about the vertical one sweeps it.
    const set = (bone: number, back: number, raise: number) => {
      qAxis(r0, 0, 0, 0, 1, s * raise * DEG)
      qAxis(r1, 0, 0, 1, 0, -s * back * DEG)
      qMul(rig.local, bone * 4, r0, 0, r1, 0)
    }
    if (x.style === 'insect') {
      const buzz = flying ? Math.sin(this.clock * 170) * 34 : 0
      set(x.arm, fold * 58 + sweep, flap * 0.4 + buzz + fold * -4)
      set(x.fore, fold * 40 + sweep, flap * 0.3 - buzz + fold * -9)
      return
    }
    const feather = x.style === 'feather'
    set(x.arm, fold * (feather ? 64 : 50) + sweep, flap * (1 - fold) - fold * (feather ? 58 : 30))
    set(x.fore, -fold * (feather ? 132 : 118), bend * (1 - fold))
    set(x.hand, fold * (feather ? 146 : 142), bend * 1.2 * (1 - fold))
    const angle = feather ? [10, 32, 54, 74] : [6, 36, 66, 98]
    for (const [i, b] of x.fingers.entries()) set(b, fold * ((feather ? 6 : 12) - angle[i] + i * 2.5), -fold * i * 1.2)
    for (const [i, b] of x.second.entries()) set(b, fold * (feather ? 52 - i * 3 : 0), -fold * (3 + i))
  }

  private leg(l: LegPlan, foot: Foot, act: number, pose: Float32Array, drop: number) {
    const { rig, plan, scale } = this
    const at = plan.frame.at
    const L = plan.legLength
    const up = rig.shape.parent[l.bones[0]]
    const c = FOOT0 + act * FOOT_SIZE
    const asked = act < 0 ? drop : clamp(pose[c + 4], 0, 1)
    const { aloft } = this
    const free = Math.max(asked, aloft)
    // From the world to the body.
    target
      .copy(foot.at)
      .sub(this.position)
      .applyAxisAngle(UP, -this.yaw)
      .multiplyScalar(1 / scale)
    let toes = foot.fold * (l.style === 'dog' ? 46 : 0)
    if (free > 0) {
      let out = act < 0 ? 0.12 * drop : pose[c]
      let high = act < 0 ? 0.1 * drop : pose[c + 1]
      let ahead = act < 0 ? 0 : pose[c + 2]
      if (aloft > 0) {
        const k = aloft * (1 - asked)
        const rise = clamp(this.moving.velocity.y * 0.12, -1, 1)
        if (plan.kind === 'bird') {
          high += 0.5 * k
          ahead -= 0.42 * k
          toes += 40 * k
        } else if (l.row === 0) {
          high += (0.24 + 0.1 * rise) * k
          ahead += (0.34 - 0.1 * rise) * k
          toes += 26 * k
        } else {
          high += 0.16 * k
          ahead -= (0.24 + 0.34 * rise) * k
          toes += 40 * k
        }
        out += 0.03 * k
      }
      if (act >= 0) toes += pose[c + 3] * asked
      const r = at[up]
      v.set(l.home.x + l.side * out * L - r.x, l.home.y + high * L - r.y, l.home.z - ahead * L - r.z)
      qRot(r0, 0, rig.q, up * 4, v.x, v.y, v.z)
      v.set(rig.p[up * 3] + r0[0], rig.p[up * 3 + 1] + r0[1], rig.p[up * 3 + 2] + r0[2])
      if (aloft < 0.5 && pose[CH.bury] < 0.01) v.y = Math.max(v.y, target.y)
      target.lerp(v, free)
    }
    // Planted legs keep to the vertical of the world; loose ones to that of the body.
    qLerp(frame, 0, IDENTITY, 0, rig.q, up * 4, free)
    const [A, B, C, D] = l.bones
    if (l.style === 'spider') {
      ankle.subVectors(l.ankle, l.home)
      qRot(r0, 0, frame, 0, ankle.x, ankle.y, ankle.z)
      target.x += r0[0]
      target.y += r0[1]
      target.z += r0[2]
      pole.set(l.side * 0.35, 1, 0)
      twoBone(rig, A, B, C, target, { pole })
      if (this.level < 2) rig.setRotation(C, frame)
      return
    }
    // Foot, then the long bone above it, then hip and knee.
    qAxis(r1, 0, 1, 0, 0, -toes * DEG)
    qMul(r1, 0, frame, 0, r1, 0)
    if (free < 1) {
      const { normal } = foot
      if (normal.y < 0.999) {
        v.copy(normal).applyAxisAngle(UP, -this.yaw)
        qBetween(r0, 0, 0, 1, 0, v.x * (1 - free), lerp(1, v.y, 1 - free), v.z * (1 - free))
        qMul(r1, 0, r0, 0, r1, 0)
      }
    }
    const fx = r1[0]
    const fy = r1[1]
    const fz = r1[2]
    const fw = r1[3]
    ankle.subVectors(l.ankle, l.home)
    qRot(r0, 0, r1, 0, ankle.x, ankle.y, ankle.z)
    target.x += r0[0]
    target.y += r0[1]
    target.z += r0[2]
    // Lean and shortness of the leg, compared with how it stands.
    rig.position(A, a)
    d.subVectors(a, target)
    qRot(r0, 0, INVERSE(frame), 0, d.x, d.y, d.z)
    const restLean = Math.atan2(at[A].z - at[D].z, at[A].y - at[D].y)
    const lean = Math.atan2(r0[2], Math.max(r0[1], 0.05 * L)) - restLean
    const long = u.subVectors(at[A], at[D]).length()
    const short = clamp(1 - d.length() / long, -0.12, 0.8)
    const fore = l.bend < 0
    const swing = foot.fold * (1 - free)
    const bend = fore ? lean * 0.9 - (58 * swing + 40 * Math.max(0, short)) * DEG : lean * 0.72 + (34 * swing + 92 * short) * DEG
    qAxis(r1, 0, 1, 0, 0, clamp(bend, -1.9, 1.9))
    qMul(r1, 0, frame, 0, r1, 0)
    v.subVectors(at[C], at[D])
    qRot(r0, 0, r1, 0, v.x, v.y, v.z)
    target.x += r0[0]
    target.y += r0[1]
    target.z += r0[2]
    qRot(r0, 0, frame, 0, l.side * 0.08, fore ? -0.1 : 0.2, fore ? 1 : -1)
    pole.set(r0[0], r0[1], r0[2])
    keep.set(r1)
    twoBone(rig, A, B, C, target, { pole })
    rig.setRotation(C, keep)
    keep[0] = fx
    keep[1] = fy
    keep[2] = fz
    keep[3] = fw
    rig.setRotation(D, keep)
  }

  // --- bodies without legs ---------------------------------------------------------------

  /** Lay a serpent out in loose curves behind its head. */
  private layOut() {
    const { chain, plan } = this
    if (chain.length === 0) return
    const step = plan.spacing * this.scale
    const p = v.copy(this.position)
    chain.forEach((q, i) => {
      q.copy(p)
      const a = this.yaw + Math.PI + Math.sin(i * 0.62 + this.seed) * 0.9
      p.x -= Math.sin(a) * step
      p.z -= Math.cos(a) * step
    })
  }

  /** The front rises off the ground in a curve; the rest follows wherever the front has been. */
  private slither(pose: Float32Array, dt: number, ground: GroundAt | null) {
    const { rig, plan, chain, scale } = this
    const n = plan.spine.length
    const step = plan.spacing * scale
    const up = Math.min(plan.raised ?? 4, n - 2)
    const sn = Math.sin(this.yaw)
    const cs = Math.cos(this.yaw)
    const L = plan.legLength * scale
    const { velocity } = this.moving
    const speed = hypot(velocity.x, velocity.z)
    this.traveled += speed * dt
    const wave = Math.sin((this.traveled / (step * 9)) * TAU) * smoothstep(0, 1.2, speed)
    const thick = plan.belly * scale
    const drop = clamp(pose[CH.drop], 0, 1)

    // The point where it leaves the ground.
    const base = chain[up]
    const ahead = pose[CH.z] * L
    const side = pose[CH.x] * L + wave * step * 1.5
    base.set(this.position.x - sn * ahead + cs * side, this.position.y + thick, this.position.z - cs * ahead - sn * side)
    if (plan.buried) base.y -= thick
    for (let i = up + 1; i <= n; i++) {
      const p = chain[i]
      const q = chain[i - 1]
      if (plan.buried) {
        p.set(q.x + sn * 0.1 * step, q.y - step, q.z + cs * 0.1 * step)
        continue
      }
      v.subVectors(p, q)
      v.y = 0
      const far = v.length() || 1
      p.x = q.x + (v.x / far) * step
      p.z = q.z + (v.z / far) * step
      const floor = this.level < 2 && ground?.(p.x, this.position.y + 1, p.z, FLOOR) ? FLOOR.y : this.position.y
      p.y = toward(p.y, floor + thick * lerp(1, 0.4, i / n), 0.05, Math.max(dt, 1e-3))
    }
    // The raised part: a curve described by how steep it is at each point.
    const reach = clamp(pose[CH.reach], -1, 1)
    const lift = pose[CH.neck] - pose[CH.pitch]
    for (let i = up; i > 0; i--) {
      const t = 1 - (i - 0.5) / up
      const steep = plan.buried ? lerp(84, 96, smoothstep(0, 0.4, t)) : 98 * smoothstep(-0.05, 0.34, t)
      let slope = steep * smoothstep(1.12, 0.62, t)
      slope =
        lerp(slope, slope * lerp(0.75, 0.25, t), Math.max(0, reach)) + lift * smoothstep(0.1, 0.6, t) * 0.9 - Math.min(0, reach) * 30 * t
      slope = lerp(slope, 2, drop)
      const yaw =
        this.yaw +
        ((pose[CH.neckYaw] + this.gazeYaw * 0.5) * t * 0.8 + pose[CH.coil] * t + drift(this.clock * 0.8 - i * 0.5, 2) * 7 * (1 - drop)) *
          DEG
      const flat = Math.cos(slope * DEG) * step
      const p = chain[i - 1].copy(chain[i])
      p.x -= Math.sin(yaw) * flat
      p.z -= Math.cos(yaw) * flat
      p.y = Math.max(p.y + Math.sin(slope * DEG) * step, this.position.y + thick * 0.8 - (plan.buried ? step * 6 : 0))
    }
    const sink = pose[CH.bury] * (plan.height * 1.3) * scale
    // Bones along the chain, each with its back away from the ground.
    const { q, p } = rig
    for (let i = 0; i < n; i++) {
      this.toBody(a.copy(chain[i]))
      a.y -= sink / scale
      this.toBody(w.copy(chain[i + 1]))
      w.y -= sink / scale
      d.subVectors(w, a).normalize()
      // Sideways is level, or the body's own when it stands upright.
      const flat = hypot(d.x, d.z)
      if (i > up || flat > 0.6) u.set(d.z, 0, -d.x).multiplyScalar(1 / Math.max(flat, 1e-3))
      else u.set(1, 0, 0)
      if (i <= up) u.lerp(v.set(1, 0, 0), plan.buried ? 1 : 0.75)
      const roll = pose[CH.roll] * DEG * (i <= up ? 1 : lerp(1, 0.2, (i - up) / (n - up)))
      u.addScaledVector(d, -u.dot(d)).normalize()
      v.crossVectors(d, u)
      if (roll !== 0) {
        u.multiplyScalar(Math.cos(roll)).addScaledVector(v, -Math.sin(roll))
        v.crossVectors(d, u)
      }
      basis.makeBasis(u, v, d)
      turnQ.setFromRotationMatrix(basis)
      const b = plan.spine[i]
      turnQ.toArray(q as unknown as number[], b * 4)
      a.toArray(p as unknown as number[], b * 3)
    }
    this.neck(pose, 0, dt, 0)
    // The head stays level however the neck stands.
    const first = plan.spine[0]
    qAxis(r0, 0, 0, 1, 0, (pose[CH.headYaw] + this.gazeYaw * 0.6 + pose[CH.neckYaw] * 0.5) * DEG)
    qAxis(r1, 0, 1, 0, 0, (pose[CH.head] + this.gazePitch * 0.8 + pose[CH.neck] * 0.35 + pose[CH.reach] * -6) * DEG)
    qMul(r0, 0, r0, 0, r1, 0)
    qAxis(r1, 0, 0, 0, 1, -(pose[CH.headRoll] + pose[CH.roll]) * DEG)
    qMul(r0, 0, r0, 0, r1, 0)
    qLerp(keep, 0, q, first * 4, r0, 0, plan.buried ? 0.66 : 0.88)
    rig.setRotation(plan.head, keep)
  }
  private toBody(p: Vector3) {
    return p
      .sub(this.position)
      .applyAxisAngle(UP, -this.yaw)
      .multiplyScalar(1 / this.scale)
  }

  /** Work out how hard ears and tail are being thrown about, by the body and by the wind. */
  private fling(dt: number, around: Surroundings) {
    const { plan } = this
    if (!this.swinging || this.level > 0 || this.dead) {
      this.feltHead.set(0, 0, 0)
      this.feltTail.set(0, 0, 0)
      this.unfelt = 2
      return
    }
    gust.x = gust.z = 0
    around.wind?.(this.position.x, this.position.z, gust)
    for (const [bone, was, speed, felt] of [
      [plan.head, this.headWas, this.headSpeed, this.feltHead],
      [plan.tail[0] ?? plan.root, this.tailWas, this.tailSpeed, this.feltTail],
    ] as const) {
      this.rig.position(bone, v).multiplyScalar(this.scale).applyAxisAngle(UP, this.yaw).add(this.position)
      w.subVectors(v, was).multiplyScalar(1 / dt)
      was.copy(v)
      // The first two frames after a jump say nothing about speed.
      if (this.unfelt === 2) w.set(0, 0, 0)
      // Pushed back by a change of speed, and by the air it moves through.
      u.subVectors(speed, w).multiplyScalar(this.unfelt > 0 ? 0 : 1 / (dt * 9.8))
      speed.copy(w)
      const air = 0.03 + 0.016 * hypot(gust.x - w.x, gust.z - w.z)
      u.x += (gust.x - w.x) * air
      u.y -= w.y * air * 0.6
      u.z += (gust.z - w.z) * air
      u.applyAxisAngle(UP, -this.yaw)
      const l = u.length()
      if (l > 2.4) u.multiplyScalar(2.4 / l)
      felt.lerp(u, 1 - 0.5 ** (dt / 0.03))
    }
    if (this.unfelt > 0) this.unfelt--
  }

  // --- the finished picture ----------------------------------------------------------------

  private finish(pose: Float32Array, step: number, dt: number, around: Surroundings, m: MoveState) {
    const { rig, plan, scale } = this
    if (step > 0) this.fling(step, around)
    rig.write()
    if (this.level < 2) {
      // Ribs widen as it breathes in; eyes squeeze shut.
      const breath =
        1 +
        (this.dead
          ? 0
          : Math.sin(this.clock * lerp(1.5, 5.5, this.effort) * (0.7 + 0.3 * this.manner.nerve)) * lerp(0.012, 0.03, this.effort))
      if (plan.kind === 'beast') for (const b of plan.spine) this.swell(b, breath)
      const shut = clamp(pose[CH.blink], 0, 1)
      if (shut > 0.01) for (const b of plan.eyes) this.squeeze(b, 1 - 0.92 * shut)
    }
    if (this.cloth) {
      turnQ.setFromAxisAngle(UP, this.yaw)
      v.copy(this.position).multiplyScalar(1 / scale)
      if (this.level > 0 || !this.swinging) this.cloth.rest(rig, v, turnQ)
      else if (step > 0)
        this.cloth.step(rig, v, turnQ, step / Math.sqrt(scale), around.wind, m.grounded || m.mode === 'ground' ? v.y : v.y - 40)
      else this.cloth.hold(rig, v, turnQ)
    }
    u.copy(m.velocity)
      .applyAxisAngle(UP, -this.yaw)
      .multiplyScalar(1 / Math.sqrt(Math.max(0.25, this.size)))
    const loose = this.plan.wings.length > 0 ? 0.3 : 1
    this.stretch.update(step, u, this.aloft * loose, plan.height * 0.5 * this.aloft, rig.squash)
    const puff = pose[CH.puff]
    if (Math.abs(puff) > 1e-3) {
      const k = 1 + puff
      const e = rig.squash.elements
      for (let i = 0; i < 12; i++) if (i % 4 !== 3) e[i] *= k
      const mid = plan.frame.at[plan.root].y * 0.5
      e[13] -= mid * puff * 0.4
    }
    rig.deform()

    if (this.tint.w > 0) this.tint.w = Math.max(0, this.tint.w - this.tintFade * dt)
    if (this.left.w !== this.leftTo) {
      const gap = this.leftTo - this.left.w
      this.left.w += Math.sign(gap) * Math.min(Math.abs(gap), this.leftRate * dt)
    }
    this.place()
    if (this.jitter > 0) {
      const x = Math.sin(this.clock * 190) * this.jitter
      this.object.position.x += Math.cos(this.yaw) * x
      this.object.position.z -= Math.sin(this.yaw) * x
    }
  }
  place() {
    this.object.position.copy(this.position)
    this.object.quaternion.setFromAxisAngle(UP, this.yaw)
  }
  /** Widen the body around a bone. */
  private swell(b: number, k: number) {
    const { matrices, p } = this.rig
    for (const [row, c] of [
      [0, p[b * 3]],
      [1, p[b * 3 + 1]],
    ])
      for (let i = 0; i < 16; i += 4) matrices[b * 16 + i + row] = matrices[b * 16 + i + row] * k - (i === 12 ? c * (k - 1) : 0)
  }
  /** Flatten an eye along its own height. */
  private squeeze(b: number, k: number) {
    const { matrices, q, p } = this.rig
    qRot(r0, 0, q, b * 4, 0, 1, 0)
    const [x, y, z] = r0
    const px = p[b * 3]
    const py = p[b * 3 + 1]
    const pz = p[b * 3 + 2]
    for (let i = 0; i < 16; i += 4) {
      const j = b * 16 + i
      const last = i === 12 ? 1 : 0
      const along = ((matrices[j] - px * last) * x + (matrices[j + 1] - py * last) * y + (matrices[j + 2] - pz * last) * z) * (k - 1)
      matrices[j] += x * along
      matrices[j + 1] += y * along
      matrices[j + 2] += z * along
    }
  }

  dispose() {
    this.skeleton.dispose()
    this.object.removeFromParent()
  }
}

/** How loose each kind of ear is, and how fast it swings, in swings per second. */
const EARS: Record<string, readonly [number, number]> = {
  flop: [1, 2.6],
  long: [0.7, 3.4],
  leaf: [0.34, 5],
  torn: [0.4, 4.6],
  point: [0.16, 7],
  round: [0.08, 8],
}
const gust = { x: 0, z: 0 }
const SIDEWAYS = [CH.x, CH.yaw, CH.roll, CH.twist, CH.coil, CH.neckYaw, CH.headYaw, CH.headRoll, CH.tailYaw]
const FLOOR = { y: 0, nx: 0, ny: 1, nz: 0 }
const basis = new Matrix4()
const keep = new Float32Array(4)
const inverse = new Float32Array(4)
const INVERSE = (q: ArrayLike<number>) => {
  inverse[0] = -q[0]
  inverse[1] = -q[1]
  inverse[2] = -q[2]
  inverse[3] = q[3]
  return inverse
}
