import { clamp, DEG, type EaseName, ease, hypot, lerp, smoothstep } from '@gf/core'
import { Vector3 } from 'three'
import { STANCES } from '../clips/stances.ts'
import { blendPose, PLANT, type Pose } from '../rig/pose.ts'
import { type Grip, gripOf, shouldersOf, solveArm } from './arms.ts'
import { Clip, clips } from './clip.ts'
import { type ArmPose, angles, flipPose, kneecap, type LegPose, makePose, mergePose, type PoseDef, STAND, type V3 } from './posing.ts'

/**
 * The shape of an attack, the same description `@gf/combat` uses to decide
 * what gets hit. Angles are in degrees from straight ahead; positive is left,
 * or up when the plane is tilted by 90.
 */
export type SwingLimb = 'right' | 'left' | 'both' | 'right-foot' | 'left-foot'
interface ShapeBase {
  /** Part of the active window it covers, in frames from its start. Default: all of it. */
  frames?: [from: number, to: number]
  /** Height of the pivot above the feet, and how far it is ahead of the body. */
  height: number
  forward: number
  hand: SwingLimb
}
export type SwingShape =
  | (ShapeBase & { kind: 'arc'; tilt: number; from: number; to: number; reach: number; ease: EaseName })
  | (ShapeBase & { kind: 'thrust'; side: number; pitch: number; reach: number; ease: EaseName })
  | (ShapeBase & { kind: 'burst'; radius: number })
  | (ShapeBase & { kind: 'shot'; pitch?: number })

/** How a kind of weapon is carried and swung. */
export interface Hold {
  stance: keyof typeof STANCES | PoseDef
  /** `pole` is two hands apart on a long shaft. */
  grip: 'one' | 'two' | 'pole' | 'dual' | 'fists' | 'bow'
  /** Meters from the leading hand to the tip. */
  length: number
  /** 0 is a dagger, 1 a greatsword: deeper stances, longer follow-through. */
  weight: number
  /** Meters between two hands. */
  gap: number
  /** The other arm carries a shield and keeps it between the body and the enemy. */
  shield?: boolean
  /**
   * Where it goes when there is nobody to fight: to the `hip`, across the `back` with the handle up, or with the head
   * up (`head-up`), or it stays in the `hand` like a walking stick. Default: poles in the hand, bows and heavy things
   * on the back, everything else at the hip.
   */
  carry?: 'hip' | 'back' | 'head-up' | 'hand'
}

/** Holds by weapon type or moveset id. Add your own with `holds.set`. */
export const holds = new Map<string, Hold>([
  ['sword', { stance: 'sword', grip: 'one', length: 0.88, weight: 0.3, gap: 0 }],
  ['longsword', { stance: 'longsword', grip: 'two', length: 1.0, weight: 0.4, gap: 0.15 }],
  ['greatsword', { stance: 'greatsword', grip: 'two', length: 1.45, weight: 1, gap: 0.24 }],
  ['hammer', { stance: 'greatsword', grip: 'two', length: 1.05, weight: 1, gap: 0.26, carry: 'head-up' }],
  ['axe', { stance: 'sword', grip: 'one', length: 0.7, weight: 0.5, gap: 0, carry: 'head-up' }],
  ['dual-blades', { stance: 'dual', grip: 'dual', length: 0.62, weight: 0.1, gap: 0 }],
  ['dual', { stance: 'dual', grip: 'dual', length: 0.62, weight: 0.1, gap: 0 }],
  ['dagger', { stance: 'dual', grip: 'one', length: 0.35, weight: 0, gap: 0 }],
  ['spear', { stance: 'spear', grip: 'pole', length: 1.35, weight: 0.45, gap: 0.46 }],
  ['staff', { stance: 'staff', grip: 'pole', length: 1.0, weight: 0.35, gap: 0.42 }],
  ['unarmed', { stance: 'unarmed', grip: 'fists', length: 0.08, weight: 0.15, gap: 0 }],
  ['bow', { stance: 'bow', grip: 'bow', length: 0.5, weight: 0.2, gap: 0 }],
])
const SHIELD = '+shield'
/** The name of a hold with a shield in the other hand: 'spear' becomes 'spear+shield'. */
export const withShield = (weapon: string) => (weapon.endsWith(SHIELD) ? weapon : weapon + SHIELD)
export const holdOf = (weapon: string | undefined): Hold => {
  const known = holds.get(weapon ?? '')
  if (known) return known
  if (!weapon?.endsWith(SHIELD)) return holds.get('sword') as Hold
  const h: Hold = { ...holdOf(weapon.slice(0, -SHIELD.length)), stance: 'shield', grip: 'one', gap: 0, shield: true }
  holds.set(weapon, h)
  return h
}
export const stanceOf = (h: Hold): PoseDef => (typeof h.stance === 'string' ? STANCES[h.stance] : h.stance)

export interface SwingDef {
  name: string
  volumes: readonly SwingShape[]
  /** Seconds of each phase. The hits land exactly in `active`. */
  timing: { windup: number; active: number; recovery: number }
  /** A key of `holds`. */
  weapon?: string
  /** Made in the air: the legs trail instead of stepping. */
  air?: boolean
}

type Kind = 'arc' | 'spin' | 'thrust' | 'shove' | 'plunge' | 'slam' | 'kick' | 'knee' | 'stomp' | 'throw' | 'shoot'
interface Part {
  kind: Kind
  t0: number
  t1: number
  v: SwingShape
  /** Made as a right-handed swing and mirrored afterwards. */
  flip: boolean
  /** Direction of travel for arcs: 1 is toward the left. */
  way: number
  from: number
  to: number
  tilt: number
  /** Where an arc ends up after following through. */
  end: number
  /** Full turns, for spins. Several spins in a row are one long whirl. */
  turns: number
  /** Height of each of those turns. */
  heights: number[]
  /** A lead-hand punch: it comes from where it is, without winding up. */
  lead: boolean
}

/** Position and direction of one hand, [right, up, forward] in character space. */
interface Hand {
  at: V3
  blade: V3
  edge: V3
  align: number
}
interface Chest {
  /** Middle of the shoulders. */
  at: V3
  /** Which way they face, degrees left. */
  facing: number
}
/** One moment of one part. */
interface Beat {
  hips: V3
  turn: V3
  spine: V3
  head: V3
  legR?: LegPose
  legL?: LegPose
  /** An arm that holds nothing, or that is posed directly. */
  armR?: ArmPose
  armL?: ArmPose
  hands?: (c: Chest) => { right?: Hand; left?: Hand }
}

const norm = (v: V3): V3 => {
  const l = hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const mix = (a: V3, b: V3, k: number): V3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const mirrored = (v: V3): V3 => [-v[0], v[1], v[2]]
/** Turn [right, up, forward] to the left by degrees. */
const yawed = (v: V3, deg: number): V3 => {
  const c = Math.cos(deg * DEG)
  const s = Math.sin(deg * DEG)
  return [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c]
}
/** A place given relative to the shoulders and turning with them. */
const near = (c: Chest, v: V3): V3 => add(c.at, yawed(v, c.facing))
const soft = (x: number, most: number) => most * Math.tanh(x / most)
/** A character-space direction as the hips see it, for legs in the air. */
const fromHips = (v: V3, turn: V3): V3 => back(vec(v).applyQuaternion(angles(turn).invert()))
const vec = (v: V3) => new Vector3(v[0], v[1], -v[2])
const back = (v: Vector3): V3 => [v.x, v.y, -v.z]

/** Direction of a blade in an arc. */
const arcDir = (tilt: number, a: number): V3 => [
  -Math.cos(tilt * DEG) * Math.sin(a * DEG),
  Math.sin(tilt * DEG) * Math.sin(a * DEG),
  Math.cos(a * DEG),
]
const arcTangent = (tilt: number, a: number, way: number): V3 => [
  -Math.cos(tilt * DEG) * Math.cos(a * DEG) * way,
  Math.sin(tilt * DEG) * Math.cos(a * DEG) * way,
  -Math.sin(a * DEG) * way,
]

/** Which way to point a weapon held at `hand` so its tip lies on the ray from the pivot. */
function aim(pivot: V3, dir: V3, hand: V3, length: number): V3 {
  const m = add(hand, pivot, -1)
  const along = dot(dir, m)
  const root = along * along - dot(m, m) + length * length
  const s = along + (root > 0 ? Math.sqrt(root) : 0)
  return norm(add(add(pivot, dir, s), hand, -1))
}

/**
 * Make a full-body attack from the shape of its hits. The weapon's tip travels
 * through the same plane at the same moments as the hit volumes, and the rest
 * of the body winds up, drives it from the hips, and follows through.
 */
export function swingClip(def: SwingDef): Clip {
  const { windup, active, recovery } = def.timing
  const hold = holdOf(def.weapon)
  if (def.volumes.length === 0) throw new Error(`Swing "${def.name}" has no volumes, so there is nothing to animate`)
  const last = partsOf(def, hold).at(-1) as Part
  const events: [number, string][] = [[windup, 'swing']]
  if (last.kind === 'slam' || last.kind === 'stomp') events.push([last.t0, 'slam'])
  let poses: Pose[] | null = null
  return new Clip({
    name: def.name,
    length: windup + active + recovery,
    markers: { hit: windup, end: windup + active },
    events,
    grip: hold.grip === 'two' || hold.grip === 'pole' ? 'two' : 'one',
    face: windup > 0.22 ? 'shout' : 'angry',
    rate: 60,
    exact: def.volumes.some((v) => v.kind === 'arc' || v.kind === 'thrust'),
    pose(time, out) {
      poses ??= perform(def, hold)
      out.set(poses[Math.min(poses.length - 1, Math.round((time / (windup + active + recovery)) * (poses.length - 1)))])
    },
  })
}

/** Make an attack and add it to the library. */
export function defineSwing(def: SwingDef): Clip {
  const c = swingClip(def)
  clips.set(def.name, c)
  return c
}

function partsOf(def: SwingDef, hold: Hold): Part[] {
  const { windup: W, active: H } = def.timing
  const n = Math.max(1, Math.round(H * 60))
  const list = def.volumes.map((v): Part => {
    const t0 = W + (v.frames ? clamp(v.frames[0] / n, 0, 1) * H : 0)
    const t1 = W + (v.frames ? clamp(v.frames[1] / n, 0, 1) * H : H)
    const foot = v.hand === 'right-foot' || v.hand === 'left-foot'
    const flip = v.hand === 'left' || v.hand === 'left-foot'
    const p: Part = { kind: 'arc', t0, t1, v, flip, way: 1, from: 0, to: 0, tilt: 0, end: 0, turns: 1, heights: [v.height], lead: false }
    if (v.kind === 'arc') {
      const m = flip ? -1 : 1
      p.from = v.from * m
      p.to = v.to * m
      p.tilt = v.tilt * m
      p.way = Math.sign(p.to - p.from) || 1
      p.kind = foot ? 'kick' : Math.abs(p.to - p.from) > 290 ? 'spin' : 'arc'
      p.end = p.to + p.way * lerp(20, 40, hold.weight)
      // Downward cuts stop where the visible blade meets the ground.
      const slope = Math.sin(p.tilt * DEG)
      const reach = hold.length + 0.5
      const depth = v.height - 0.06
      if (-slope * Math.sin(p.end * DEG) * reach > depth) {
        const touch = Math.asin(clamp(depth / (Math.abs(slope) * reach + 1e-6), -1, 1)) / DEG
        p.end = Math.sign(p.to) * (Math.abs(p.to) > 90 ? 180 - touch : touch)
        if ((p.end - p.to) * p.way < 0) p.end = p.to
      }
    } else if (v.kind === 'thrust') {
      const shoves = v.hand === 'both' && v.reach < 2.3 && (hold.grip === 'two' || hold.grip === 'pole' || hold.grip === 'bow')
      p.kind = foot ? (v.pitch < -50 ? 'stomp' : 'knee') : v.pitch < -50 ? 'plunge' : shoves ? 'shove' : 'thrust'
    } else if (v.kind === 'burst') p.kind = foot ? 'stomp' : 'slam'
    else p.kind = hold.grip === 'bow' ? 'shoot' : 'throw'
    return p
  })
  list.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1)
  // A slam that ends a chop or a dive is already in the picture: the weapon lands and stays.
  const shown = list.filter(
    (p) =>
      !(p.kind === 'slam' || p.kind === 'stomp') ||
      !list.some(
        (q) =>
          q !== p &&
          q.t0 < p.t0 &&
          (q.kind === 'plunge' || q.kind === 'stomp' || (q.kind === 'arc' && Math.abs(q.tilt) > 60 && q.way < 0) || q.kind === 'kick'),
      ),
  )
  // Two blades that cut together are one gesture.
  const merged = shown.filter(
    (p, i) => !shown.some((q, j) => j < i && q.t0 === p.t0 && q.t1 === p.t1 && q.flip !== p.flip && q.kind === p.kind),
  )
  for (const p of merged)
    p.v = shown.some((q) => q !== p && q.t0 === p.t0 && q.t1 === p.t1 && q.flip !== p.flip && q.kind === p.kind)
      ? { ...p.v, hand: 'both' }
      : p.v
  for (let i = 1; i < merged.length; i++) {
    const a = merged[i - 1]
    const b = merged[i]
    if (a.kind !== 'spin' || b.kind !== 'spin') continue
    a.t1 = b.t1
    a.turns += b.turns
    a.heights.push(...b.heights)
    merged.splice(i--, 1)
  }
  const first = merged[0]
  first.lead = first.flip && first.kind === 'thrust' && hold.grip === 'fists'
  return merged
}

/** Weight shifts back for the windup and lands on the front foot with the blow. */
const loaded = (phase: number) => smoothstep(0.05, -0.9, phase)
const landed = (phase: number) => smoothstep(-0.25, 0.5, phase)

interface Scene {
  def: SwingDef
  hold: Hold
  weight: number
  stance: PoseDef
  parts: Part[]
  W: number
  H: number
  R: number
}

function perform(def: SwingDef, hold: Hold): Pose[] {
  const { windup: W, active: H, recovery: R } = def.timing
  const parts = partsOf(def, hold)
  // Slow windups belong to heavy blows, whatever the weapon.
  const weight = clamp(hold.weight * 0.45 + smoothstep(0.12, 0.34, W) * 0.7, 0, 1)
  const stance = mergePose(STAND, stanceOf(hold))
  const s: Scene = { def, hold, weight, stance, parts, W, H, R }
  const total = W + H + R
  const count = Math.max(2, Math.round(total * 60) + 1)
  const lead = Math.min(0.05, W * 0.35)
  const first = parts[0]
  const last = parts[parts.length - 1]

  /** Phase of a part: -1 coiled, 0 the hit begins, 1 it ends, 2 followed through. */
  const phase = (p: Part, t: number) => {
    const i = parts.indexOf(p)
    const run = i === 0 ? p.t0 : Math.min(0.13, Math.max(0.05, p.t0 - parts[i - 1].t0))
    const coil = p.t0 - Math.min(run * 0.45, 0.11)
    if (t < coil) return -1 - 0.05 * smoothstep(p.t0 - run, coil, t)
    if (t < p.t0) {
      const u = (t - coil) / (p.t0 - coil)
      return -1.05 + 1.05 * u * u
    }
    if (t < p.t1) return (t - p.t0) / Math.max(1e-5, p.t1 - p.t0)
    const after = p === last ? Math.min(0.2, R * 0.4) : 0.1
    const u = clamp((t - p.t1) / after, 0, 1)
    return 1 + (1 - (1 - u) ** 2.6)
  }

  // Which parts play at each moment, and how much each shows.
  const cast = (t: number): [Part, number][] => {
    let i = 0
    const seam = (a: Part, b: Part) => Math.max((a.t1 + b.t0) / 2, b.t0 - 0.05)
    while (i < parts.length - 1 && t > seam(parts[i], parts[i + 1])) i++
    const near = 0.034
    for (const j of [i - 1, i + 1]) {
      const q = parts[j]
      if (!q) continue
      const at = j > i ? seam(parts[i], q) : seam(q, parts[i])
      const d = Math.abs(t - at)
      if (d < near) {
        const w = 0.5 * (1 - smoothstep(0, near, d))
        return [
          [parts[i], 1 - w],
          [q, w],
        ]
      }
    }
    return [[parts[i], 1]]
  }

  const spinner = parts.find((p) => p.kind === 'spin')
  const spun = spinner ? 360 * spinner.turns * spinner.way * (spinner.flip ? -1 : 1) : 0
  const homeT = lerp(0.36, 0.3, weight)
  const stances = (t: number) => {
    const into = 1 - (1 - clamp(t / Math.max(0.02, first.t0 * 0.55), 0, 1)) ** 2.2
    const home = smoothstep(homeT, 1, (t - W - H) / Math.max(1e-5, R))
    return into * (1 - home)
  }

  // --- 1. what the trunk does, smoothed over time ---
  const beats: { beat: Beat; w: number }[][] = []
  const trunk = new Float32Array(count * 12)
  const idle: Beat = {
    hips: stance.hips as V3,
    turn: stance.turn as V3,
    spine: stance.spine as V3,
    head: (stance.head ?? [0, 0, 0]) as V3,
    legR: stance.legR,
    legL: stance.legL,
    armR: stance.armR,
    armL: stance.armL,
  }
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * total
    const w = stances(t)
    const at: { beat: Beat; w: number }[] = []
    for (const [p, share] of cast(t)) {
      const b = PARTS[p.kind](p, phase(p, t), phase(p, t + lead), s)
      at.push({ beat: p.flip ? flipBeat(b) : b, w: w * share })
    }
    // After a full turn, home is once around.
    const rest: Beat =
      t > W && spun
        ? { ...idle, turn: [idle.turn[0], idle.turn[1] + spun, idle.turn[2]], head: [idle.head[0], idle.head[1] + spun, idle.head[2]] }
        : idle
    at.push({ beat: rest, w: 1 - w })
    beats.push(at)
    for (const { beat, w: k } of at)
      for (const [j, v] of [beat.hips, beat.turn, beat.spine, beat.head].entries())
        for (let c = 0; c < 3; c++) trunk[i * 12 + j * 3 + c] += v[c] * k
  }
  smooth(trunk, 12)
  if (!spun) smooth(trunk, 12)

  // --- 2. legs and free arms ---
  const free = { right: true, left: true }
  const poses: Pose[] = []
  const layers: { pose: Pose; hands: { right?: Hand; left?: Hand }; w: number }[][] = []
  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * total
    const k = i * 12
    const body: PoseDef = {
      hips: [trunk[k], trunk[k + 1], trunk[k + 2]],
      turn: [trunk[k + 3], trunk[k + 4], trunk[k + 5]],
      spine: [trunk[k + 6], trunk[k + 7], trunk[k + 8]],
      head: [trunk[k + 9], trunk[k + 10], trunk[k + 11]],
    }
    const step = def.air ? hang(parts[0], phase(parts[0], t + lead), stances(t), s) : steps(parts[0], t, s)
    let chest: Chest | null = null
    let sum = 0
    let out: Pose | null = null
    const layer: (typeof layers)[number] = []
    for (const { beat, w } of beats[i]) {
      if (w <= 0.0001) continue
      const legR = beat === idle || !beat.legR ? step.legR : beat.legR
      const legL = beat === idle || !beat.legL ? step.legL : beat.legL
      const pose = makePose({ ...body, legR, legL, armR: beat.armR ?? stance.armR, armL: beat.armL ?? stance.armL })
      if (!chest) {
        const c = shouldersOf(pose)
        chest = { at: back(c.at), facing: c.facing }
      }
      const hands = beat.hands?.(chest) ?? {}
      if (hands.right) free.right = false
      if (hands.left) free.left = false
      layer.push({ pose, hands, w })
      sum += w
      if (!out) out = Float32Array.from(pose)
      else blendPose(out, out, pose, w / sum)
    }
    poses.push(out as Pose)
    layers.push(layer)
  }

  // --- 3. the hands follow the weapon, and the arms follow the hands ---
  for (const side of ['right', 'left'] as const) {
    if (free[side]) continue
    const track = new Float32Array(count * 10)
    const ready = makePose(stance)
    const standing = gripHand(side, ready)
    const rest = shouldersOf(ready)
    const restAt = back(rest.at)
    const x = side === 'right' ? 0.17 : -0.17
    for (let i = 0; i < count; i++) {
      const c = shouldersOf(poses[i])
      const chest: Chest = { at: back(c.at), facing: c.facing }
      const pivot = near(chest, [x, 0, 0])
      const over = yawed([side === 'right' ? 1 : -1, 0, 0], chest.facing)
      let sum = 0
      let hand: Hand | null = null
      for (const { hands, w } of layers[i]) {
        let h = hands[side]
        if (!h) {
          // Standing ready, the hands ride along with the shoulders.
          const turn = chest.facing - rest.facing
          h = {
            at: add(chest.at, yawed(add(standing.at, restAt, -1), turn)),
            blade: yawed(standing.blade, turn),
            edge: yawed(standing.edge, turn),
            align: 0.4,
          }
        }
        sum += w
        hand = hand ? swingHand(hand, h, w / sum, pivot, over) : h
      }
      if (!hand) continue
      const o = i * 10
      track.set(hand.at, o)
      track.set(hand.blade, o + 3)
      track.set(hand.edge, o + 6)
      track[o + 9] = hand.align
    }
    smooth(track, 10)
    const grips: Grip[] = []
    for (let i = 0; i < count; i++) {
      const o = i * 10
      const blade = vec([track[o + 3], track[o + 4], track[o + 5]])
      if (blade.lengthSq() < 1e-6) blade.set(0, 1, 0)
      grips.push({
        at: vec([track[o], track[o + 1], track[o + 2]]),
        blade: blade.normalize(),
        edge: vec([track[o + 6], track[o + 7], track[o + 8]]),
        align: track[o + 9],
      })
    }
    solveArm(side, grips, poses)
  }
  if (def.air) for (const p of poses) p[PLANT] = p[PLANT + 1] = 0
  return poses
}

/** Spread each number over its neighbors in time. */
function smooth(v: Float32Array, width: number) {
  const n = v.length / width
  const src = Float32Array.from(v)
  for (let i = 1; i < n - 1; i++)
    for (let j = 0; j < width; j++)
      v[i * width + j] = src[i * width + j] * 0.5 + (src[(i - 1) * width + j] + src[(i + 1) * width + j]) * 0.25
}

/** Turn one direction into another. Opposites go over the top. */
function slerp(a: V3, b: V3, k: number, over: V3): V3 {
  const c = clamp(dot(a, b), -1, 1)
  const angle = Math.acos(c)
  if (angle < 1e-3) return b
  let axis: V3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  // Near a half turn any axis would do, so lean on the one that lifts the arm.
  const l = Math.hypot(...axis)
  const lift = smoothstep(-0.75, -0.97, c)
  if (lift > 0) axis = add(axis, add(over, a, -dot(over, a)), Math.sign(dot(axis, over) || 1) * lift * Math.max(0.2, l))
  axis = norm(axis)
  const s = Math.sin(angle * k)
  const co = Math.cos(angle * k)
  const cross: V3 = [axis[1] * a[2] - axis[2] * a[1], axis[2] * a[0] - axis[0] * a[2], axis[0] * a[1] - axis[1] * a[0]]
  return norm(add(add([a[0] * co, a[1] * co, a[2] * co], cross, s), axis, dot(axis, a) * (1 - co)))
}

/** Move a hand from one place to another the way arms do: around the shoulder. */
function swingHand(a: Hand, b: Hand, k: number, shoulder: V3, over: V3): Hand {
  const da = add(a.at, shoulder, -1)
  const db = add(b.at, shoulder, -1)
  const r = lerp(Math.hypot(...da), Math.hypot(...db), k)
  return {
    at: add(shoulder, slerp(norm(da), norm(db), k, over), r),
    blade: slerp(norm(a.blade), norm(b.blade), k, over),
    edge: mix(norm(a.edge), norm(b.edge), k),
    align: lerp(a.align, b.align, k),
  }
}

function gripHand(side: 'left' | 'right', pose: Pose): Hand {
  const g = gripOf(side, pose, 1)
  return { at: back(g.at), blade: back(g.blade), edge: back(g.edge), align: 1 }
}

function flipBeat(b: Beat): Beat {
  const d = flipPose(b as PoseDef)
  const flipHand = (h?: Hand): Hand | undefined =>
    h && { at: mirrored(h.at), blade: mirrored(h.blade), edge: mirrored(h.edge), align: h.align }
  const hands = b.hands
  return {
    hips: d.hips as V3,
    turn: d.turn as V3,
    spine: d.spine as V3,
    head: d.head as V3,
    legR: d.legR,
    legL: d.legL,
    armR: d.armR,
    armL: d.armL,
    hands:
      hands &&
      ((c) => {
        const h = hands({ at: mirrored(c.at), facing: -c.facing })
        return { right: flipHand(h.left), left: flipHand(h.right) }
      }),
  }
}

/**
 * Footwork. A cut toward the left steps through with the right foot, and one
 * toward the right with the left, so a chain of cuts walks forward.
 */
function steps(p: Part, t: number, s: Scene): { legR: LegPose; legL: LegPose } {
  const { W, H, R, weight, stance } = s
  const total = W + H + R
  const right = stance.legR as LegPose
  const left = stance.legL as LegPose
  const r0 = right.at as V3
  const l0 = left.at as V3
  const way = p.kind === 'arc' ? p.way * (p.flip ? -1 : 1) : 0
  // Who should be in front when it lands.
  const rightFirst = way !== 0 ? way > 0 : r0[2] > l0[2]
  const lunge = p.kind === 'thrust' && !p.lead ? 0.1 : 0
  const front = lerp(0.37, 0.46, weight) + lunge
  const rear = -lerp(0.38, 0.46, weight) - lunge * 0.4
  const go = smoothstep(W * 0.12, W + H * 0.15, t)
  const home = smoothstep(W + H + R * 0.42, total - R * 0.06, t)
  const ball = lerp(22, 38, weight) * smoothstep(W * 0.75, W + H * 0.6, t) * (1 - smoothstep(W + H + R * 0.3, W + H + R * 0.7, t))
  const lift = (k: number) => Math.sin(clamp(k, 0, 1) * Math.PI)
  const one = (rest: LegPose, at0: V3, to: number, isFront: boolean, wide: number): LegPose => {
    const far = Math.abs(to - at0[2])
    const swing = lift(go) * smoothstep(0.03, 0.3, far) * 0.09 + lift(home) * smoothstep(0.03, 0.3, far) * 0.06
    const k = go * (1 - home)
    const foot = rest.foot ?? [0, 0, 0]
    const toes = isFront ? 6 : 42
    return {
      at: [lerp(at0[0], wide, k) + swing * 0.3, swing, lerp(at0[2], to, k)],
      foot: [lerp(foot[0], isFront ? 0 : 6, k) + (isFront ? 0 : ball) + swing * 130, lerp(foot[1], toes, k), 0],
      knee: [isFront ? 0.12 : 0.3, 0, 1],
    }
  }
  return {
    legR: one(right, r0, rightFirst ? front : rear, rightFirst, rightFirst ? 0.09 : 0.15),
    legL: one(left, l0, rightFirst ? rear : front, !rightFirst, rightFirst ? 0.15 : 0.09),
  }
}

/** Legs in the air counter the turn of the shoulders. */
function hang(p: Part, ahead: number, w: number, _s: Scene): { legR: LegPose; legL: LegPose } {
  const k = smoothstep(-1, 0.8, ahead) * w
  const way = p.way * (p.flip ? -1 : 1)
  const a: LegPose = {
    thigh: norm([0.18, lerp(-0.62, -0.95, k), lerp(0.72, 0.1, k)]),
    shin: norm([0.05, -0.75, lerp(-0.7, -0.62, k)]),
    foot: [28, 0, 0],
    plant: 0,
  }
  const b: LegPose = {
    thigh: norm([0.16, lerp(-0.98, -0.55, k), lerp(0.05, 0.8, k)]),
    shin: norm([0.05, -0.7, lerp(-0.72, -0.5, k)]),
    foot: [28, 0, 0],
    plant: 0,
  }
  return way > 0 ? { legR: b, legL: a } : { legR: a, legL: b }
}

/** Where the second hand holds a shaft: `gap` meters along it, or closer in when that is beyond the arm. */
function slide(c: Chest, at: V3, blade: V3, gap: number): V3 {
  const dir = gap < 0 ? add([0, 0, 0], blade, -1) : blade
  const shoulder = near(c, [-0.17, 0, 0])
  const m = add(shoulder, at, -1)
  const along = dot(dir, m)
  const root = along * along - dot(m, m) + 0.53 * 0.53
  const far = root > 0 ? along + Math.sqrt(root) : along
  const want = Math.abs(gap)
  return add(at, dir, clamp(want - soft(Math.max(0, want - far), 0.6), 0.1, want))
}

/** Blade angle for a phase. */
function angleAt(p: Part, phase: number, weight: number): number {
  const coil = 16 + 14 * weight
  if (phase < 0) return p.from + p.way * coil * phase
  if (phase <= 1) return p.from + (p.to - p.from) * ease((p.v as { ease: EaseName }).ease, phase)
  return p.to + (p.end - p.to) * (phase - 1)
}

/** How far a spinning attacker has turned. Always finishes the circle. */
const spinYaw = (phase: number) => {
  if (phase < 0) return -78 * smoothstep(-1.1, -0.9, phase)
  if (phase < 1) return -78 + 290 * phase
  return 212 + 148 * (phase - 1)
}

type Draw = (p: Part, now: number, ahead: number, s: Scene) => Beat

/** Where the off hand of a pair of blades waits: out in front to guard, then thrown back. */
const offhand = (c: Chest, ahead: number): Hand => {
  const k = smoothstep(-0.6, 0.5, ahead)
  return {
    at: near(c, mix([-0.24, -0.14, 0.4], [-0.44, -0.22, -0.06], k)),
    blade: yawed(norm(mix([0.35, 0.55, 0.75], [-0.75, 0.1, -0.65], k)), c.facing),
    edge: [0, -1, 0.2],
    align: 0.1,
  }
}
/** The free arm points the way, then is thrown back to drive the turn. */
const balance = (ahead: number): ArmPose => {
  const k = smoothstep(-0.6, 0.5, ahead)
  return {
    upper: mix([0.5, -0.3, 0.8], [0.85, -0.42, -0.6], k),
    fore: mix([0.12, 0.1, 1], [0.8, -0.1, -0.35], k),
    wrist: [lerp(-20, -8, k), 0, 0],
    hand: k > 0.5 ? 'open' : 'relaxed',
  }
}
/** What the arm that isn't striking does: keep the balance, or keep the shield up. */
const free = (hold: Hold, ahead: number): ArmPose => {
  if (!hold.shield) return balance(ahead)
  const k = smoothstep(-0.6, 0.5, ahead)
  return {
    reach: mix([0.06, 1.14, 0.42], [0.28, 1.04, 0.3], k),
    elbow: [0.9, -0.6, -0.1],
    blade: norm(mix([0.05, 1, 0.1], [0.3, 0.92, 0.1], k)),
    edge: norm(mix([0.1, -0.1, 1], [0.5, -0.1, 0.8], k)),
    hand: 'grip',
  }
}
/** Fists that aren't punching stay by the chin. */
const guardFist = (c: Chest, tuck = 0): Hand => ({
  at: near(c, [-0.1 - 0.03 * tuck, 0.0, 0.3 - 0.06 * tuck]),
  blade: yawed(norm([0.35, 0.9, -0.15]), c.facing),
  edge: yawed([0.3, 0.3, 0.9], c.facing),
  align: 0.4,
})

const PARTS: Record<Kind, Draw> = {
  arc(p, now, ahead, s) {
    const { hold, weight } = s
    const v = p.v
    const angle = angleAt(p, now, weight)
    const early = angleAt(p, ahead, weight)
    const dir = arcDir(p.tilt, angle)
    const lead = arcDir(p.tilt, early)
    const flat = Math.cos(p.tilt * DEG)
    const steep = Math.sqrt(Math.max(0, 1 - flat * flat))
    const two = hold.grip === 'two' || hold.grip === 'pole' || hold.grip === 'bow'
    const fists = hold.grip === 'fists'
    const coil = loaded(ahead)
    const hit = landed(ahead)
    // --- the body turns with the cut ---
    const y = early * flat * (0.92 + 0.22 * weight)
    let hips = soft(y * 0.5, 66)
    let chest = soft(y * 0.46, 50)
    // Vertical cuts still load the back shoulder.
    const load = 1 - smoothstep(0, 0.6, Math.abs(flat))
    hips += lerp(-26, 12, hit) * load * (two ? 0.6 : 1)
    chest += lerp(-20, 12, hit) * load * (two ? 0.5 : 1)
    const start = arcDir(p.tilt, p.from)[1]
    const end = arcDir(p.tilt, p.to)[1]
    const low = smoothstep(1.0, 0.4, v.height)
    const bend =
      lerp(4 - 20 * Math.max(0, start) - 20 * Math.min(0, start), 18 + 10 * weight - 24 * end * (end > 0 ? 1.35 : 0.75), hit) + 16 * low
    const lean = p.way * lerp(5 * start, 13 * end, hit) + 5 * p.way * Math.abs(flat) * hit * (1 - Math.abs(end))
    const down =
      lerp(0.13, 0.17, weight) + 0.04 * coil * (start < 0 ? 2.4 : 1) + lerp(0.05, 0.11, weight) * hit * (end > 0.2 ? 0.1 : 1) + 0.26 * low
    const out: Beat = {
      hips: [0.05 * lead[0] * Math.abs(flat), -down, -0.09 * coil + lerp(0.11, 0.16, weight) * hit],
      turn: [6 + 8 * hit + 8 * low - 5 * coil, hips, 4 * p.way * flat * hit],
      spine: [bend, chest, lean],
      head: [2 + 5 * hit * (end < -0.3 ? 1 : 0), clamp((hips + chest) * 0.16, -14, 14), -0.35 * lean],
    }
    out.hands = (c) => {
      const local = yawed(dir, -c.facing)
      const pivot: V3 = [0, v.height, v.forward]
      const grips: { right?: Hand; left?: Hand } = {}
      const edge = arcTangent(p.tilt, angle, p.way)
      const align = 0.35 + 0.65 * smoothstep(-0.3, 0, now) * smoothstep(1.6, 1, now)
      const mid = smoothstep(-0.7, 0.25, now) * smoothstep(1.9, 0.8, now)
      const above = steep * Math.max(0, dir[1]) * (1 - mid)
      const hd = norm([local[0] * (two ? 0.75 : 0.95), local[1] + 0.35 * above, local[2] + (two ? 0.85 : 0.5) * (1 - 0.35 * above)])
      if (fists) {
        // A hook: elbow high, the fist leading along the arc.
        const ext = lerp(0.36, 0.5, mid)
        const at = near(c, add([0.12, 0, 0], hd, ext))
        const level = lerp(at[1], v.height, Math.abs(flat) * 0.8)
        const punch = norm(add(yawed(norm([local[0], local[1], local[2] + 0.3]), c.facing), edge, 0.8))
        grips.right = {
          at: [at[0], level, at[2]],
          blade: norm(p.tilt > 60 ? yawed([-0.7, 0.2, -0.6], c.facing) : [0, 1, 0]),
          edge: punch,
          align: 0.7,
        }
        grips.left =
          v.hand === 'both' ? { ...grips.right, at: add(grips.right.at, yawed([-0.16, -0.12, -0.02], c.facing)) } : guardFist(c, hit)
        return grips
      }
      const ext = two ? lerp(lerp(0.32, 0.45, above), 0.5, mid) : lerp(lerp(0.36, 0.46, above), 0.56, mid)
      let at = near(c, add([two ? 0.01 : 0.12, two ? -0.04 : -0.02, 0], hd, ext))
      // Level cuts travel at the height of the hit, low ones as low as the arms allow. Slanted ones start and finish with the hands high or low.
      const level = smoothstep(0.86, 1, Math.abs(flat)) * lerp(0.6, 0.95, mid)
      const past = smoothstep(0.55, 1.25, now) * (1 - level) * (two ? 1 : 0.8)
      at = add(at, [0, (end < 0 ? 0.2 : 0.12) * end * past, 0])
      at = [at[0], Math.max(lerp(at[1], v.height - 0.02, level), 0.36), at[2]]
      let blade = aim(pivot, dir, at, hold.length)
      // The hands pull first and the blade whips after them.
      const lag =
        (30 * smoothstep(-1.02, -0.25, now) * smoothstep(0.5, 0, now) - 12 * smoothstep(0.75, 1.15, now) * smoothstep(2, 1.35, now)) *
        (0.75 + 0.35 * weight)
      blade = norm(add(blade, edge, -Math.tan(lag * DEG)))
      grips.right = { at, blade, edge, align }
      if (hold.grip === 'bow') return { left: grips.right, right: { at: add(at, blade, -0.3), blade, edge, align: 0 } }
      if (hold.grip === 'two') grips.left = { at: add(at, blade, -hold.gap), blade, edge, align: 0.12 }
      else if (hold.grip === 'pole') {
        const ahead = Math.abs(flat) < 0.3 ? p.way > 0 : p.way < 0
        grips.left = { at: slide(c, at, blade, ahead ? hold.gap : -hold.gap), blade, edge, align: 0 }
      } else if (hold.grip === 'dual') {
        if (v.hand === 'both') {
          const l = cross(c, p, now, s, pivot)
          grips.left = { at: mirrored(l.at), blade: mirrored(l.blade), edge: mirrored(l.edge), align: l.align }
        } else grips.left = offhand(c, ahead)
      }
      return grips
    }
    if (hold.grip === 'one') out.armL = free(hold, ahead)
    return out
  },

  /** All the way around, blade out. */
  spin(p, now, ahead, s) {
    const { hold, weight } = s
    const w = p.way
    const n = p.turns
    const many = n > 1
    // One turn coils and settles. Several in a row just keep going.
    const angle = many ? p.from + w * 360 * n * clamp(now, -0.04, 1.02) : angleAt({ ...p, end: p.to + w * 60 }, now, weight)
    const total = many ? w * (-78 * smoothstep(-1.1, -0.9, ahead) + (360 * n + 78) * clamp(ahead, 0, 1)) : w * spinYaw(ahead)
    const i = clamp(now * n - 0.5, 0, n - 1)
    const height = lerp(p.heights[Math.floor(i)], p.heights[Math.ceil(i)], i % 1)
    const dir = arcDir(p.tilt, angle)
    const low = smoothstep(1.0, 0.4, height)
    const out = smoothstep(-0.7, 0, now) * smoothstep(2, 1.2, now)
    const coil = loaded(ahead)
    const down = lerp(0.14, 0.2, weight) + 0.28 * low + 0.03 * coil
    const twist = many ? lerp(-8, -30, coil) : lerp(lerp(8, -30, coil), 16, smoothstep(0.3, 1.4, ahead))
    const hop = many ? 0.03 : 0.05 * Math.sin(clamp(ahead, 0, 1) * Math.PI)
    // The knees face the way the hips do, so the feet turn with them.
    const step = (x: number, z: number, lead: boolean): LegPose => {
      const at = yawed([x, 0, z], total)
      return {
        at: [x > 0 ? at[0] : -at[0], hop * (lead ? 1.4 : 0.6), at[2]],
        foot: [14 + 16 * out, (x > 0 ? -1 : 1) * total + 16, 0],
        knee: [0.3, 0, 1],
      }
    }
    const wide = 0.2 + 0.05 * weight + 0.1 * low
    // A spinner spots: the head stays on the target, then whips around ahead of the body.
    const spot = many ? total + w * 20 : w * lerp(lerp(0, 360, smoothstep(0.2, 0.62, ahead)), 360, smoothstep(0.62, 0.8, ahead))
    const beat: Beat = {
      hips: [0, -down + hop, 0],
      turn: [6 + 10 * low, total, -6 * w * out],
      spine: [8 + 16 * low, w * twist, 5 * w * out],
      head: [4, total + clamp(spot - total, -70, 70), 0],
      legR: step(wide * 0.7, w > 0 ? wide : -wide, w > 0),
      legL: step(-wide * 0.7, w > 0 ? -wide : wide, w < 0),
    }
    beat.hands = (c) => {
      const pivot: V3 = [0, height, p.v.forward]
      const edge = arcTangent(p.tilt, angle, w)
      const local = yawed(dir, -c.facing)
      // Trail the blade beside the body.
      const two = hold.grip === 'two' || hold.grip === 'pole'
      const hd = norm([clamp(local[0], -0.9, 0.9) * (two ? 0.7 : 1), local[1], Math.max(local[2], -0.1) + (two ? 0.8 : 0.35)])
      let at = near(c, add([two ? 0.02 : 0.14, -0.06, 0], hd, two ? 0.44 : 0.54))
      at = [at[0], Math.max(lerp(at[1], height, 0.85), 0.36), at[2]]
      const blade = aim(pivot, dir, at, hold.length)
      const right: Hand = { at, blade, edge, align: 0.8 }
      if (hold.grip === 'two') return { right, left: { at: add(at, blade, -hold.gap), blade, edge, align: 0.1 } }
      if (hold.grip === 'pole') return { right, left: { at: slide(c, at, blade, w > 0 ? -hold.gap : hold.gap), blade, edge, align: 0 } }
      // The other arm goes straight out to balance, blade and all.
      const drop = clamp(height - c.at[1], -0.4, 0.1) * 0.8
      if (hold.grip === 'dual')
        return {
          right,
          left: {
            at: near(c, mix([-0.24, -0.14, 0.4], [-0.66, drop, -0.02], out)),
            blade: yawed(norm(mix([0.35, 0.55, 0.75], [-0.95, -0.12, -0.3], out)), c.facing),
            edge: yawed([0, 0, -w], c.facing),
            align: 0.4,
          },
        }
      if (hold.grip === 'fists')
        return { right, left: { at: near(c, [-0.52, -0.1, 0.05]), blade: [0, 1, 0], edge: yawed([-1, 0, 0], c.facing), align: 0.3 } }
      return { right }
    }
    if (hold.grip === 'one') beat.armL = hold.shield ? free(hold, ahead) : { upper: [1, -0.15, -0.15], fore: [1, 0.05, 0.1], hand: 'open' }
    return beat
  },

  thrust(p, now, ahead, s) {
    const { hold, weight } = s
    const v = p.v as SwingShape & { kind: 'thrust' }
    const side = (p.flip ? -v.side : v.side) * DEG
    const pitch = v.pitch * DEG
    const dir: V3 = [-Math.sin(side) * Math.cos(pitch), Math.sin(pitch), Math.cos(side) * Math.cos(pitch)]
    const k = now < 0 ? 0 : now < 1 ? ease(v.ease, now) : 1
    const go = ahead < 0 ? 0.35 * smoothstep(-0.5, 0, ahead) : 0.35 + 0.65 * ease('quadOut', clamp(ahead * 1.3, 0, 1))
    const coil = loaded(ahead)
    const hit = landed(ahead)
    const fists = hold.grip === 'fists'
    const pole = hold.grip === 'pole'
    const two = hold.grip === 'two'
    const low = smoothstep(1.0, 0.4, v.height)
    // Turning the shoulder in adds reach, so the back hand ends up in front.
    const [h0, h1, c0, c1] = p.lead ? [22, 44, 4, 24] : pole ? [-74, -14, -16, 0] : two ? [-48, 14, -26, 14] : [-52, 34, -28, 32]
    const out: Beat = {
      hips: [
        0,
        fists ? -0.09 - 0.04 * go - 0.22 * low : -lerp(0.13, 0.17, weight) - 0.11 * go - 0.22 * low,
        -0.13 * coil + lerp(0.17, 0.26, weight) * hit,
      ],
      turn: [3 + (fists ? 9 : 15) * go, lerp(h0, h1, go), 0],
      spine: [2 + (fists ? 10 : 15) * go + 12 * low - 20 * Math.sin(pitch) * go, lerp(c0, c1, go), p.lead ? 4 * go : -4 * go],
      head: [2 - 8 * Math.sin(pitch), 0, 0],
    }
    out.hands = (c) => {
      const pivot: V3 = [0.02, v.height + 0.02, v.forward]
      const push = 0.02 * clamp(now - 1, 0, 1)
      if (fists) {
        const from = near(c, p.lead ? [0.08, -0.02, 0.4] : [0.17, -0.12, 0.1])
        const reach = 0.56 + push
        const base = near(c, [0.16, 0, 0.02])
        const to = add(
          [base[0] * 0.6, lerp(base[1], v.height, 0.6), base[2]],
          norm([-base[0] * 0.5, dir[1] + (v.height - base[1]) * 0.4, 1]),
          reach,
        )
        const at = mix(from, to, k)
        const roll = smoothstep(0.1, 0.8, k)
        const right: Hand = {
          at,
          blade: norm(mix(yawed([0.35, 0.95, -0.1], c.facing), [-1, 0.12, 0], roll)),
          edge: norm(mix(yawed([-0.1, 0.1, 1], c.facing), dir, roll)),
          align: 1,
        }
        if (v.hand === 'both')
          return { right, left: { ...right, at: add(at, [-0.13, 0.0, 0]), blade: mirrored(right.blade), edge: right.edge } }
        return { right, left: guardFist(c, hit) }
      }
      const from: V3 = pole
        ? near(c, [0.2, -0.3 + (v.height - 1.15) * 0.4, -0.22])
        : two
          ? near(c, [0.2, -0.16, 0.06])
          : near(c, [0.24, -0.16, -0.08])
      const base: V3 = pole
        ? near(c, [0.12, -0.24, 0])
        : two
          ? [c.at[0] * 0.4, lerp(c.at[1], v.height, 0.7), c.at[2]]
          : near(c, [0.17, 0, 0])
      const to = add([base[0] * 0.6, lerp(base[1], v.height, pole ? 0.4 : 0.65), base[2]], dir, (pole ? 0.42 : two ? 0.5 : 0.56) + push)
      const at = mix(from, to, k)
      const blade = norm(mix(aim(pivot, dir, at, hold.length), dir, 0.35))
      const edge: V3 = [0.12, -1, 0.1]
      const right: Hand = { at, blade, edge, align: 0.55 }
      if (two) return { right, left: { at: add(at, blade, -hold.gap), blade, edge, align: 0.1 } }
      // The front hand is a guide the shaft slides through.
      if (pole) return { right, left: { at: slide(c, at, blade, lerp(hold.gap + 0.16, hold.gap - 0.12, k)), blade, edge, align: 0 } }
      if (hold.grip === 'dual')
        return { right, left: v.hand === 'both' ? { ...right, at: add(at, [-0.2, -0.02, 0]), align: 0.4 } : offhand(c, ahead) }
      return { right }
    }
    if (hold.grip === 'one') out.armL = free(hold, ahead)
    return out
  },

  /** Shoulder down and through, with the weapon held across the body. */
  shove(p, now, ahead, s) {
    const { hold, weight } = s
    const v = p.v as SwingShape & { kind: 'thrust' }
    const k = now < 0 ? 0 : now < 1 ? ease(v.ease, now) : 1
    const hit = landed(ahead)
    return {
      hips: [0, -lerp(0.16, 0.24, weight) - 0.04 * hit, -0.1 * loaded(ahead) + 0.2 * hit],
      turn: [6 + 14 * hit, lerp(-50, -22, hit), 0],
      spine: [6 + 14 * hit, lerp(-18, 6, hit), -4 * hit],
      head: [6, 4, 0],
      hands: (c) => {
        const blade = yawed(norm([-0.72, 0.66, 0.1]), c.facing * 0.4)
        const edge: V3 = [0, 0.1, 1]
        const at = near(c, mix([0.2, -0.34, 0.2], [0.2, -0.24, 0.47], k))
        const gap = hold.grip === 'pole' || hold.grip === 'bow' ? 0.46 : 0.42
        if (hold.grip === 'bow')
          return { right: { at, blade, edge, align: 0.2 }, left: { at: add(at, blade, gap), blade, edge, align: 0.4 } }
        return { right: { at, blade, edge, align: 0.4 }, left: { at: add(at, blade, gap), blade, edge, align: 0 } }
      },
    }
  },

  /** Falling point first, then driven into the ground. */
  plunge(_, now, ahead, s) {
    const { hold } = s
    const k = smoothstep(-1, 0, ahead)
    const land = smoothstep(0.65, 1, now)
    const two = hold.grip !== 'one' && hold.grip !== 'fists'
    const leg = (side: number): LegPose =>
      land > 0
        ? { at: [0.15, 0.1 * (1 - land), side * 0.24], foot: [side < 0 ? 40 : 0, 16, 0], knee: [0.4, 0, 1] }
        : side < 0
          ? { thigh: [0.2, -0.6, 0.6], shin: [0.06, -0.7, -0.85], foot: [34, 0, 0] }
          : { thigh: [0.18, -0.35, 0.9], shin: [0.05, -0.85, -0.55], foot: [30, 0, 0] }
    return {
      hips: [0, lerp(0.02, -0.04, k) - 0.36 * land, 0],
      turn: [lerp(-8, 18, k), -8, 0],
      spine: [lerp(-18, 22, k), 4, 0],
      head: [lerp(6, 26, k), 0, 0],
      legR: leg(-1),
      legL: leg(1),
      armL: two ? undefined : hold.shield ? free(hold, ahead) : { upper: [0.9, 0.35, -0.3], fore: [0.7, 0.7, 0], hand: 'open' },
      hands: (c) => {
        const blade = norm(mix([0, -0.7, 0.7], [0, -1, 0.2], k))
        const edge: V3 = [0, -0.2, -1]
        const at = near(c, mix([0.07, 0.34, 0.12], [0.05, -0.18, 0.4], smoothstep(-0.5, 0.5, now)))
        const right: Hand = { at, blade, edge, align: 0.3 }
        if (hold.grip === 'fists') return { right: { ...right, blade: [-1, 0, 0], edge: [0, -1, 0.2] } }
        if (hold.grip === 'one') return { right }
        if (hold.grip === 'dual') return { right, left: { ...right, at: add(at, [-0.2, 0, 0]) } }
        return { right, left: { at: slide(c, at, blade, -Math.max(0.14, hold.gap * 0.7)), blade, edge, align: 0 } }
      },
    }
  },

  /** Everything overhead, then into the ground. It lands on the first active frame. */
  slam(_, now, ahead, s) {
    const { hold, weight } = s
    const u = now < 0 ? smoothstep(-0.6, 0, now) ** 1.6 : 1
    const e = ahead < 0 ? smoothstep(-0.75, 0, ahead) : 1
    const bare = hold.grip === 'fists' || hold.grip === 'bow'
    return {
      hips: [0, -lerp(0.02, 0.36 + 0.08 * weight, e), lerp(-0.02, 0.06, e)],
      turn: [lerp(-10, 26, e), 0, 0],
      spine: [lerp(-26, 34, e), 0, 0],
      head: [lerp(-8, 18, e), 0, 0],
      legL: {
        at: [0.13, 0.1 * (1 - e) * smoothstep(-1.1, -0.9, ahead), lerp(0.16, 0.34, e)],
        foot: [16 * (1 - e), 10, 0],
        knee: [0.35, 0, 1],
      },
      legR: { at: [0.14, 0, lerp(-0.14, -0.34, e)], foot: [lerp(24, 34, e), 28, 0], knee: [0.35, 0, 1] },
      armL: hold.grip === 'one' ? free(hold, ahead) : undefined,
      hands: (c) => {
        const angle = lerp(150, bare ? -60 : -34, u)
        const dir = arcDir(90, angle)
        if (bare) {
          const at: V3 =
            u < 1 ? near(c, mix([0.08, 0.42, -0.04], [0.09, -0.5, 0.5], u)) : [0.09, Math.max(0.08, c.at[1] - 0.62), c.at[2] + 0.36]
          const right: Hand = { at, blade: norm([-0.2, 0.3, 1]), edge: norm([0, lerp(1, -1, u), 0.3]), align: 0.4 }
          return { right, left: { at: mirrored(at), blade: mirrored(right.blade), edge: right.edge, align: 0.4 } }
        }
        const at = near(c, add([0.02, 0, 0], norm([0, dir[1] + 0.2 * (1 - u), dir[2] + 0.7]), 0.46))
        const pivot: V3 = [0, Math.min(1.15, c.at[1] - 0.1), 0]
        const blade = aim(pivot, dir, at, hold.length)
        const edge = arcTangent(90, angle, -1)
        const right: Hand = { at, blade, edge, align: 0.6 }
        if (hold.grip === 'one') return { right }
        if (hold.grip === 'dual') return { right, left: { ...right, at: add(at, [-0.18, 0, 0]) } }
        return { right, left: { at: add(at, blade, -hold.gap), blade, edge, align: 0.1 } }
      },
    }
  },

  /** Knee up, hips over, and the shin whips through the arc. */
  kick(p, now, ahead, s) {
    const { weight } = s
    const angle = angleAt({ ...p, end: p.to + p.way * 20 }, now, weight)
    const early = angleAt(p, ahead, weight)
    const dir = arcDir(p.tilt, angle)
    const lead = arcDir(p.tilt, early)
    const v = p.v
    const flat = Math.abs(Math.cos(p.tilt * DEG))
    const out = smoothstep(-0.7, 0.3, now) * smoothstep(1.95, 1.15, now)
    const up = smoothstep(-1.15, -0.5, now) * smoothstep(2.05, 1.5, now)
    const yaw = flat * soft(early * 0.8, 86) + (1 - flat) * lerp(-20, 14, landed(ahead))
    const low = smoothstep(0.7, 0.3, v.height)
    const hip = 0.93 - 0.42 * low
    // The leg is measured from the hip joint, so aim it at where the hit is.
    const far = Math.min((v as { reach: number }).reach, 1.05)
    const tip = add([0, v.height, v.forward], dir, far)
    const to = norm([tip[0] - 0.06, tip[1] - hip, tip[2]])
    const high = smoothstep(0.4, 1.3, v.height)
    const turn: V3 = [4 - 12 * out * (1 - flat) - 6 * out, yaw, -28 * out * high * flat]
    const local = fromHips(to, turn)
    const raised = fromHips(norm([lead[0] * 0.8 + 0.12, Math.max(-0.3, to[1] * 0.7 + 0.1), lead[2] * 0.8 + 0.35]), turn)
    const under = norm(mix([0.1, -1, 0.05], [0.25, -0.2, 0.95], low))
    const thigh = norm(mix(mix(under, raised, up), local, out * 0.92))
    const folded = norm([thigh[0] * 0.15, -0.8, thigh[2] * 0.15 - 0.62])
    const shin = norm(mix(mix(norm(mix([0.02, -1, -0.12], [0.02, -0.75, -0.7], low)), folded, up), local, out))
    // The kneecap leads a kick that comes around, and faces up in one that rises.
    const knee = norm(
      mix(
        norm(kneecap(thigh)),
        fromHips(norm(add(arcTangent(p.tilt, angle, p.way), [0, 0.6, 0.1])), turn),
        out * smoothstep(0.3, 0.8, flat),
      ),
    )
    const standing: LegPose =
      low > 0.5
        ? { at: [0.08, 0, 0.0], foot: [34, yaw * 0.8 + 14, 0], knee: [0.3, 0, 1] }
        : { at: [0.05, 0, 0.0], foot: [20 * out, clamp(yaw, -60, 80) * 0.85 + 12, 0], knee: [0.18, 0, 1] }
    return {
      hips: [-0.05, -0.07 - 0.03 * (1 - out) - 0.42 * low, 0.02],
      turn,
      // Lean away from the leg: heel, hips, and head make one line.
      spine: [6 + 6 * (1 - flat) * out + 10 * low, clamp(-yaw * 0.42, -36, 36), -10 * out * high * flat],
      head: [2, clamp(yaw * 0.2, -16, 16), -8 * out * high * flat],
      legR: { thigh, shin, knee, foot: [34 * out + 12, 0, 0] },
      legL: standing,
      hands: (c) =>
        armed(c, s, {
          at: near(c, [0.3, -0.2, lerp(0.22, -0.02, out)]),
          blade: yawed(norm([0.3, 0.95, 0]), c.facing),
          edge: yawed([0.2, 0, 1], c.facing),
          align: 0.2,
        }),
    }
  },

  /** A straight kick or a knee, depending on its reach. */
  knee(p, now, ahead, s) {
    const v = p.v as SwingShape & { kind: 'thrust' }
    const pitch = v.pitch * DEG
    const k = now < 0 ? 0 : now < 1 ? ease(v.ease, now) : 1 - 0.95 * smoothstep(1.2, 2, now)
    const go = smoothstep(-0.9, 0.2, ahead)
    const up = smoothstep(-1.15, -0.4, now)
    const knee = v.reach < 1.34
    const aimed = norm([0, (v.height - 0.92) / Math.min(0.95, v.reach) + Math.sin(pitch), Math.cos(pitch)])
    const drawn: V3 = knee ? norm([0.04, 0.05 + 0.35 * k, 1]) : norm([0.08, 0.3, 1])
    const turn: V3 = [lerp(4, knee ? -12 : -26, k), lerp(-16, knee ? 16 : 34, go), knee ? 0 : -10 * k]
    const goal = fromHips(aimed, turn)
    const thigh = norm(mix(mix([0.08, -1, -0.12], drawn, up), goal, knee ? 0 : k))
    const shin = norm(mix(mix([0.03, -0.85, -0.45], knee ? [0.02, -0.72, -0.72] : [0.02, -0.92, -0.3], up), goal, knee ? 0 : k))
    return {
      hips: [-0.04, -0.07 + (knee ? 0.05 * k : 0), lerp(-0.08, knee ? 0.16 : 0.12, k)],
      turn,
      spine: [lerp(12, knee ? 4 : 8, k), lerp(8, -16, go), 0],
      head: [3, 0, 0],
      legR: { thigh, shin, foot: [knee ? 30 : lerp(16, -4, k), 0, 0] },
      legL: { at: [0.05, 0, 0.02], foot: [(knee ? 34 : 14) * k, 26, 0], knee: [0.15, 0, 1] },
      hands: (c) =>
        armed(c, s, {
          at: near(c, [0.26, -0.16, lerp(0.26, -0.1, k)]),
          blade: yawed(norm([0.3, 0.95, 0]), c.facing),
          edge: yawed([0.2, 0, 1], c.facing),
          align: 0.2,
        }),
    }
  },

  /** Heel first into the ground, or into whoever is on it. */
  stomp(p, now, ahead, s) {
    const u = now < 0 ? smoothstep(-0.5, 0, now) ** 1.8 : 1
    const e = ahead < 0 ? smoothstep(-0.6, 0, ahead) : 1
    const dive = p.v.kind === 'thrust' && s.def.air !== false && (p.v as { pitch: number }).pitch < -50
    const land = dive ? smoothstep(0.7, 1, now) : u
    return {
      hips: [-0.03 * (1 - u), lerp(0.0, dive ? -0.02 : -0.2, e) - (dive ? 0.32 * land : 0), 0],
      turn: [lerp(-12, dive ? -4 : 12, e), 0, 0],
      spine: [lerp(-4, 18, e), 0, 0],
      head: [10, 0, 0],
      legR:
        land < 1
          ? {
              thigh: norm(mix([0.12, 0.2, 1], [0.1, -0.85, 0.5], u)),
              shin: norm(mix([0.03, -1, -0.15], [0.03, -1, 0.18], u)),
              foot: [lerp(-6, dive ? 14 : 0, u), 0, 0],
            }
          : { at: [0.12, 0, 0.24], foot: [0, 12, 0], knee: [0.35, 0, 1] },
      legL:
        dive && land < 1
          ? { thigh: [0.16, -0.2, 0.95], shin: [0.05, -0.75, -0.7], foot: [30, 0, 0] }
          : { at: [0.12, 0, -0.12], foot: [dive ? 30 : 0, 22, 0], knee: [0.3, 0, 1] },
      hands: (c) =>
        armed(c, s, {
          at: near(c, mix([0.36, 0.16, 0.24], [0.5, -0.1, 0.1], e)),
          blade: yawed(norm([0.2, 0.9, 0.3]), c.facing),
          edge: yawed([0.6, 0, 0.8], c.facing),
          align: 0.1,
        }),
    }
  },

  /** Overhand, off the back foot. */
  throw(p, now, ahead, s) {
    void p
    void s
    const go = ahead < 0 ? smoothstep(-0.7, 0, ahead) : 1
    const u = now < 0 ? smoothstep(-0.55, 0, now) ** 1.5 : 1
    const over = smoothstep(1, 2, now)
    return {
      hips: [0, -0.13, lerp(-0.1, 0.16, go)],
      turn: [lerp(-6, 14, go), lerp(-54, 28, go), 0],
      spine: [lerp(-10, 18, go), lerp(-30, 28, go), 0],
      head: [0, 0, 0],
      armL: balance(ahead),
      hands: (c) => ({
        right: {
          at: near(
            c,
            u < 1
              ? mix(mix([0.34, 0.16, -0.16], [0.26, 0.36, 0.06], smoothstep(0, 0.5, u)), [0.1, 0.12, 0.54], smoothstep(0.4, 1, u))
              : mix([0.1, 0.12, 0.54], [-0.12, -0.34, 0.38], over),
          ),
          blade: yawed(norm(mix([0.1, 0.5, -0.8], [-0.4, 0.8, 0.4], u)), c.facing),
          edge: yawed(norm(mix([0.3, 0.8, 0.2], [0, -0.4, 1], u)), c.facing),
          align: 0.6,
        },
      }),
    }
  },

  /** Draw to the cheek, hold a breath, let go. */
  shoot(p, now) {
    const pitch = (p.v as { pitch?: number }).pitch ?? 0
    const rise = Math.sin(pitch * DEG)
    const pull = smoothstep(-1.4, -0.5, now)
    const gone = smoothstep(0, 0.5, now)
    const settle = smoothstep(1.1, 2, now)
    const kneel = smoothstep(1.1, 0.7, p.v.height)
    const drop = 0.34 * kneel
    return {
      hips: [0, -0.1 - drop, 0.01],
      turn: [2, -80, 0],
      spine: [-2, 4, -16 * rise],
      head: [-8 * rise, -2, 0],
      armL: {
        reach: [0.06, 1.35 + 0.5 * rise - drop, 0.57],
        elbow: [0.9, -0.7, 0],
        blade: [-0.16, 1, -0.1 * rise],
        edge: [0, 0.1, 1],
        shrug: [0, 6],
        hand: 'grip',
      },
      armR: {
        reach: add(
          gone > 0
            ? mix([0.07, 1.4, -0.06], mix([0.24, 1.38, -0.3], [0.2, 1.1, 0.1], settle), gone)
            : mix([0.05, 1.34, 0.42], [0.07, 1.4, -0.06], pull),
          [0, -drop, 0],
        ),
        elbow: [1, 0.25, -0.6],
        wrist: [0, 0, 0],
        hand: gone > 0.5 ? 'open' : 'pinch',
      },
      legL: { at: [0.08, 0, 0.28 + 0.1 * kneel], foot: [0, 10, 0] },
      legR: { at: [0.1, 0, -0.28 - 0.1 * kneel], foot: [30 * kneel, 74, 0] },
    }
  },
}

/** Hands during a kick: fists swing for balance, weapons stay ready. */
function armed(c: Chest, s: Scene, right: Hand): { right?: Hand; left?: Hand } {
  return s.hold.grip === 'fists' ? { right, left: guardFist(c) } : {}
}

/** The off hand's blade in a cross cut, as if it were the right hand seen in a mirror. */
function cross(c: Chest, p: Part, now: number, s: Scene, pivot: V3): Hand {
  const angle = angleAt(p, now, s.weight)
  const dir = arcDir(p.tilt, angle)
  const facing = -c.facing
  const mc: Chest = { at: mirrored(c.at), facing }
  const local = yawed(dir, -facing)
  const mid = smoothstep(-0.7, 0.25, now) * smoothstep(1.9, 0.8, now)
  const hd = norm([local[0] * 0.95, local[1], local[2] + 0.6])
  const at = near(mc, add([0.12, -0.07, 0], hd, lerp(0.36, 0.52, mid)))
  return { at, blade: aim(pivot, dir, at, s.hold.length), edge: arcTangent(p.tilt, angle, p.way), align: 0.6 }
}
