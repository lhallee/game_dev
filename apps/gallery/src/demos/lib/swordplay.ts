/**
 * Fighting poses worked out from combat's own data: a move's volumes say where
 * the blade is on every frame, and the body follows it. That makes every weapon
 * playable before anyone has animated a clip, and what you see is what hits.
 * Flinches, falls, and footwork come from the clips in `@gf/anim`.
 */
import type { ArmPose, LegPose, PoseDef, V3 } from '@gf/anim/clip/posing'
import type { ArcVolume, Limb, Move, ThrustVolume, Volume } from '@gf/combat'
import { clamp, DEG, ease, lerp, smoothstep } from '@gf/core'

/** Where each foot wants to stand: out to its own side, forward, and turned out in degrees. */
export interface Feet {
  R: readonly [out: number, forward: number, turn: number]
  L: readonly [out: number, forward: number, turn: number]
}
export interface Stand {
  body: PoseDef
  feet: Feet
}

/** How a weapon is held. */
export interface Hold {
  /** Where the left hand takes the handle, in meters along the blade from the right one. Null leaves it free. */
  second: number | null
  /** A second weapon in the left hand. */
  dual?: boolean
  /** The weapon sits in the left hand, as bows do. */
  left?: boolean
  bare?: boolean
}
export const holds: Record<string, Hold> = {
  longsword: { second: -0.14 },
  greatsword: { second: -0.2 },
  'dual-blades': { second: null, dual: true },
  spear: { second: 0.52 },
  hammer: { second: -0.3 },
  staff: { second: 0.42 },
  unarmed: { second: null, bare: true },
  bow: { second: null, left: true },
}

const REST: V3 = [0, 0, 0]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const mix = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const plus = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]

/** An arm holding a handle at `grip`, given as [right, up, forward] like everything here. */
function gripAt(side: 1 | -1, grip: V3, blade: V3, edge: V3, elbow?: V3): ArmPose {
  const b = unit(blade)
  const along = edge[0] * b[0] + edge[1] * b[1] + edge[2] * b[2]
  const e = unit(plus(edge, b, -along))
  // The fist closes around a point beyond the wrist. Forward is -Z, so the cross product changes sign.
  const palm = cross(e, b)
  const wrist = plus(plus(grip, e, -0.074), palm, -0.028 * side)
  return { reach: [wrist[0] * side, wrist[1], wrist[2]], blade: b, edge: e, hand: 'grip', ...(elbow ? { elbow } : {}) }
}

/** Both arms on one weapon, or on one each. */
function armsOn(h: Hold, grip: V3, blade: V3, edge: V3, free: ArmPose): Pick<PoseDef, 'armR' | 'armL'> {
  const armR = gripAt(1, grip, blade, edge)
  if (h.second === null) return { armR, armL: free }
  const b = unit(blade)
  return { armR, armL: gripAt(-1, plus(grip, b, h.second), blade, edge) }
}

const fist: ArmPose = { upper: [0.3, -0.85, 0.25], fore: [-0.35, 0.75, 0.75], wrist: [0, 0, 60], hand: 'fist' }

/** Ready to fight: weight low, weapon between you and them. */
export function guardStance(weapon: string, breath = 0): Stand {
  const h = holds[weapon] ?? holds.longsword
  const y = Math.sin(breath) * 0.006
  const feet: Feet = { L: [0.1, 0.24, 8], R: [0.15, -0.24, 48] }
  const body: PoseDef = { hips: [0, -0.085 + y, 0], turn: [5, -30, 0], spine: [5, 10, 0], head: REST }
  const at = (g: V3, blade: V3, edge: V3, more: PoseDef = {}): Stand => ({
    feet,
    body: { ...body, ...armsOn(h, plus(g, [0, y, 0]), blade, edge, fist), ...more },
  })
  switch (weapon) {
    case 'greatsword':
      return at([0.24, 1.04, 0.12], [0.34, 0.5, -0.86], [0.2, -0.8, -0.4], { turn: [6, -42, 0], spine: [6, 6, 4] })
    case 'dual-blades': {
      const low: Feet = { L: [0.14, 0.3, 10], R: [0.18, -0.28, 52] }
      return {
        feet: low,
        body: {
          ...body,
          hips: [0, -0.15 + y, 0.02],
          turn: [12, -26, 0],
          armR: gripAt(1, [0.3, 0.98 + y, 0.12], [0.35, 0.1, -0.9], [0.2, -1, 0.1]),
          armL: gripAt(-1, [-0.12, 1.2 + y, 0.42], [0.55, 0.45, 0.5], [0, 0.2, 1]),
        },
      }
    }
    case 'spear':
      return at([0.2, 1.0, -0.12], [-0.17, 0.1, 1], [0, -1, 0.1], { turn: [6, -46, 0], spine: [4, 8, 0] })
    case 'hammer':
      return at([0.2, 1.14, 0.2], [0.3, 0.86, -0.42], [-0.3, 0.45, 0.8], { turn: [5, -34, 0] })
    case 'staff':
      return at([0.17, 0.99, 0.12], [-0.4, 0.42, 0.75], [0.2, -1, 0.5], { turn: [5, -40, 0] })
    case 'unarmed':
      return {
        feet: { L: [0.1, 0.2, 10], R: [0.15, -0.2, 45] },
        body: {
          ...body,
          turn: [6, -34, 0],
          armR: { upper: [0.3, -0.8, 0.35], fore: [-0.3, 0.85, 0.6], wrist: [0, 0, 60], hand: 'fist' },
          armL: { upper: [0.18, -0.5, 0.75], fore: [-0.12, 0.7, 0.75], wrist: [0, 0, 60], hand: 'fist' },
        },
      }
    case 'bow':
      return {
        feet,
        body: {
          ...body,
          turn: [3, -50, 0],
          armL: gripAt(-1, [-0.02, 1.02 + y, 0.42], [-0.35, 0.86, 0.1], [0, 0, 1]),
          armR: { upper: [0.25, -0.9, 0.15], fore: [-0.35, 0.05, 0.9], hand: 'relaxed' },
        },
      }
    default:
      return at([0.15, 0.985, 0.24], [-0.16, 0.62, 0.78], [-0.05, -0.75, 0.62])
  }
}

/** A guard held up against blows. `push` drives the weapon back toward the body. */
export function blockStance(weapon: string, push = 0): Stand {
  const h = holds[weapon] ?? holds.longsword
  const feet: Feet = { L: [0.13, 0.27, 10], R: [0.18, -0.3, 50] }
  const body: PoseDef = {
    hips: [0, -0.15 - push * 0.03, -0.03 - push * 0.06],
    turn: [8 - push * 14, -24, 0],
    spine: [8 - push * 6, 6, 0],
    head: [4, 0, 0],
  }
  const f = 0.4 - push * 0.14
  if (h.bare)
    return { feet, body: { ...body, arms: { upper: [0.12, -0.35, 0.85], fore: [-0.18, 0.95, 0.12], wrist: [0, 0, 40], hand: 'fist' } } }
  if (h.dual)
    return {
      feet,
      body: {
        ...body,
        armR: gripAt(1, [0.15, 1.2, f], [-0.62, 0.72, 0.1], [0, 0.1, 1]),
        armL: gripAt(-1, [-0.15, 1.2, f + 0.04], [0.62, 0.72, 0.1], [0, 0.1, 1]),
      },
    }
  if (h.left) return { feet, body: { ...body, armL: gripAt(-1, [0.02, 1.2, f], [-0.5, 0.8, 0], [0, 0, 1]), armR: fist } }
  const long = (h.second ?? 0) > 0
  return {
    feet,
    body: {
      ...body,
      ...armsOn(h, long ? [0.24, 1.0, f - 0.06] : [0.2, 1.22, f], long ? [-0.75, 0.62, 0.12] : [-0.8, 0.5, 0.2], [-0.1, 0.1, 1], fist),
    },
  }
}

// --- attacks ---

type Swing = ArcVolume | ThrustVolume
/** Progress through one swing: drawn back, striking, and following through, each 0..1. */
interface Beat {
  v: Volume
  /** Angle for arcs, extension for thrusts. */
  at: number
  coil: number
  strike: number
  /** How far the body has returned to its guard. */
  settle: number
}

const weightOf = (m: Move) => clamp((m.hit.poise - 8) / 28, 0, 1)

/** Which swing is in play on a frame, and how far along it is. */
function beatOf(m: Move, frame: number): Beat | null {
  const swings = m.volumes.filter((v) => v.kind !== 'burst')
  const list = swings.length ? swings : m.volumes
  if (!list.length) return null
  const spans = list.map((v) => [m.windup + (v.frames?.[0] ?? 0), m.windup + (v.frames?.[1] ?? m.active)] as const)
  const heavy = weightOf(m)
  let i = 0
  while (i < list.length - 1 && frame >= spans[i][1] + (spans[i + 1][0] - spans[i][1]) * 0.35) i++
  const v = list[i]
  const [from, to] = spans[i]
  const before = i > 0 ? spans[i - 1][1] : 0
  const sign = v.kind === 'arc' ? Math.sign(v.to - v.from) || 1 : 1
  const ends = v.kind === 'arc' ? [v.from, v.to] : [0, 1]
  const back = v.kind === 'arc' ? 16 + heavy * 14 : 0.55 + heavy * 0.25
  if (frame < from) {
    const k = clamp((frame - before) / Math.max(1, from - before), 0, 1)
    // Draw back, keep creeping so the pose stays alive, then whip forward into the first active frame.
    const drawn = ends[0] - sign * back * (0.8 + 0.2 * Math.min(1, k / 0.75))
    return { v, at: lerp(drawn, ends[0], smoothstep(0.78, 1, k) ** 1.6), coil: 1, strike: smoothstep(0.7, 1, k) * 0.45, settle: 0 }
  }
  if (frame < to) {
    const u = clamp((frame - from) / Math.max(1, to - from), 0, 1)
    const e = 'ease' in v ? ease((v as Swing).ease, u) : u
    return { v, at: lerp(ends[0], ends[1], e), coil: 1 - e, strike: lerp(0.45, 1, smoothstep(0, 0.6, u)), settle: 0 }
  }
  const r = clamp((frame - to) / Math.max(1, m.windup + m.active + m.recovery - to), 0, 1)
  const over = v.kind === 'arc' ? sign * (15 + heavy * 12) : -0.05
  return {
    v,
    at: ends[1] + over * (1 - Math.exp(-r * 8)),
    coil: 0,
    strike: 1 - smoothstep(0.3, 1, r) * 0.6,
    settle: smoothstep(lerp(0.3, 0.42, heavy), lerp(0.85, 0.95, heavy), r),
  }
}

/** The body on one frame of an attack. `settle` says how much of the guard to blend back in. */
export function attackPose(m: Move, frame: number, weapon: string, air: boolean): Stand & { settle: number } {
  const h = holds[weapon] ?? holds.longsword
  const beat = beatOf(m, frame)
  if (!beat) return { ...guardStance(weapon), settle: 0 }
  const heavy = weightOf(m)
  const { v } = beat
  const s =
    v.kind === 'arc'
      ? swingPose(v, beat, heavy, h)
      : v.kind === 'thrust'
        ? thrustPose(v, beat, heavy, h, m)
        : v.kind === 'shot'
          ? shotPose(beat, h)
          : slamPose(beat, h)
  if (air) s.body = { ...s.body, ...tucked(beat.strike) }
  return { ...s, settle: beat.settle }
}

/** Legs in the air: one knee up, one trailing, swapping as the blow lands. */
const tucked = (k: number): Pick<PoseDef, 'legR' | 'legL'> => ({
  legR: { thigh: [0.12, -1, lerp(0.75, -0.1, k)], shin: [0.05, -1, lerp(-0.75, -0.7, k)], foot: [32, 0, 0] },
  legL: { thigh: [0.12, -1, lerp(-0.2, 0.7, k)], shin: [0.05, -1, lerp(-0.8, -0.85, k)], foot: [32, 0, 0] },
})

function swingPose(v: ArcVolume, b: Beat, heavy: number, h: Hold): Stand {
  const a = b.at * DEG
  const t = v.tilt * DEG
  const [ct, st] = [Math.cos(t), Math.sin(t)]
  const sign = Math.sign(v.to - v.from) || 1
  const dir: V3 = [-ct * Math.sin(a), st * Math.sin(a), Math.cos(a)]
  const edge: V3 = [-ct * Math.cos(a) * sign, st * Math.cos(a) * sign, -Math.sin(a) * sign]
  if (v.hand.endsWith('foot')) return kickPose(v.hand, dir, b, heavy)
  const spin = Math.abs(v.to - v.from) > 240
  const right = dir[0]
  const up = Math.abs(st)
  // Hips lead and shoulders follow. A spin carries the whole body around with the blade.
  const hips = spin ? b.at * 0.84 : -right * 30 - 4
  const chest = spin ? clamp(b.at * 0.16, -34, 34) : -right * 36
  const low = 0.06 + b.strike * (0.06 + heavy * 0.1) + (v.height < 0.8 ? 0.24 : 0)
  const drive = lerp(-0.05 - heavy * 0.05, 0.1 + heavy * 0.08, b.strike)
  const bend = lerp(-5 - up * 13 * heavy, 9 + heavy * 9 + up * 11, b.strike) + (v.height < 0.8 ? 12 : 0)
  // Hands trail through a smaller arc than the blade, so the wrists lag and then snap.
  const far = lerp(0.44, 0.56, b.strike)
  const ha = spin ? a : clamp(b.at * 0.62, -96, 96) * DEG
  const pivot = lerp(1.24, v.height + 0.06, 0.6)
  const grip: V3 = [
    -ct * Math.sin(ha) * far + (spin ? 0 : 0.03),
    pivot - low * 0.7 + st * Math.sin(ha) * far * 1.3,
    Math.max(spin ? -9 : 0.02, Math.cos(ha)) * far + drive + 0.07,
  ]
  const lean = clamp(right * st * sign, -1, 1) * -9
  const body: PoseDef = {
    hips: [right * -0.03, -low, drive],
    turn: [bend * 0.45, hips, lean * 0.5],
    spine: [bend * 0.8, chest, lean],
    head: [bend * 0.12, spin ? clamp(-b.at * 0.1, -40, 40) + (Math.abs(b.at) > 95 ? hips * 0.75 : 0) : 0, 0],
  }
  // The foot on the side the cut comes from steps through.
  const step = lerp(0.2, 0.3 + heavy * 0.13, b.strike)
  const rightLeads = (v.tilt === 90 || v.tilt === -90 ? 1 : sign) > 0
  const k = smoothstep(0.35, 0.8, b.strike) * 2 - 1
  const lead = rightLeads ? k : -k
  const turned = spin ? hips : 0
  const feet: Feet = spin
    ? around(turned, 0.19, 0.2)
    : { R: [0.15, lead * step + 0.02, lead > 0 ? 6 : 46], L: [0.13, -lead * step + 0.02, lead > 0 ? 44 : 6] }
  if (h.dual || h.bare || h.left) {
    const mine = v.hand === 'left' || v.hand === 'both'
    const other = v.hand === 'right' || v.hand === 'both'
    const guardR: ArmPose = h.bare ? fist : gripAt(1, [0.3, 1.0, 0.02], [0.4, -0.1, -0.9], [0.1, -1, 0])
    const guardL: ArmPose = h.bare ? fist : gripAt(-1, [-0.3, 1.0, 0.02], [-0.4, -0.1, -0.9], [-0.1, -1, 0])
    if (v.hand === 'both' && !h.bare) {
      // Both blades follow each other through the same cut.
      body.armR = gripAt(1, plus(grip, [0.08, 0.03, 0]), dir, edge)
      body.armL = gripAt(-1, plus(grip, [-0.08, -0.05, 0]), unit(plus(dir, edge, -0.35)), edge)
    } else {
      body.armR = other ? gripAt(1, grip, dir, edge) : guardR
      body.armL = mine ? gripAt(-1, grip, dir, edge) : guardL
    }
    return { body, feet }
  }
  // The left hand can't follow a full spin, so it lets go and balances.
  const loose = spin
  Object.assign(
    body,
    armsOn(loose ? { second: null } : h, grip, dir, edge, {
      upper: [0.85, -0.25, -0.15 - b.strike * 0.3],
      fore: [0.85, 0.15, 0.25],
      hand: 'open',
    }),
  )
  return { body, feet }
}

/** Feet that turn with a spinning body. */
function around(degrees: number, wide: number, long: number): Feet {
  const [s, c] = [Math.sin(degrees * DEG), Math.cos(degrees * DEG)]
  // Right foot starts behind and to the right, left foot ahead and to the left.
  const put = (x: number, f: number): [number, number] => [x * c - f * s, x * s + f * c]
  const [rx, rf] = put(wide, -long * 0.6)
  const [lx, lf] = put(-wide, long * 0.6)
  return { R: [rx, rf, 20 - degrees], L: [-lx, lf, 20 + degrees] }
}

function thrustPose(v: ThrustVolume, b: Beat, heavy: number, h: Hold, m: Move): Stand {
  const [a, p] = [v.side * DEG, v.pitch * DEG]
  const dir: V3 = [-Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)]
  if (v.hand.endsWith('foot')) return kickPose(v.hand, dir, { ...b, at: clamp(b.at, -0.4, 1) }, heavy)
  const steep = Math.abs(v.pitch) > 50
  const k = b.at
  const left = v.hand === 'left' ? -1 : 1
  if (steep) {
    // Straight down with all of your weight.
    const y = lerp(1.62, 0.82, clamp(k, 0, 1)) + (k < 0 ? 0.16 : 0)
    const land = m.plunge ? smoothstep(0.55, 1, b.strike) * clamp(k, 0, 1) : clamp(k, 0, 1)
    const body: PoseDef = {
      hips: [0, lerp(-0.02, -0.44, land), lerp(0, 0.02, land)],
      turn: [lerp(2, 20, land), -8, 0],
      spine: [lerp(-12, 16, land), 0, 0],
      head: [lerp(20, 6, land), 0, 0],
      ...armsOn(h, [0.03, y, lerp(0.22, 0.4, clamp(k, 0, 1))], dir, [0, 0.15, 1], fist),
    }
    return { body, feet: { R: [0.16, -0.34, 34], L: [0.15, 0.3, 6] } }
  }
  const turn = lerp(-42, 26, b.strike) * left
  const low = 0.08 + b.strike * (0.08 + heavy * 0.09)
  const drive = lerp(-0.12, 0.17 + heavy * 0.06, b.strike)
  const long = (h.second ?? 0) > 0
  const back = long ? 0.2 : 0.12
  const reach = lerp(-back, 0.58, clamp((k + 0.4) / 1.4, 0, 1)) + (k < 0 ? k * 0.1 : 0)
  const grip: V3 = [
    lerp(0.23, 0.02, b.strike) * left + dir[0] * reach,
    lerp(long ? 1.02 : 1.12, long ? 1.18 : 1.3, b.strike) - low * 0.6 + dir[1] * reach * 1.1,
    0.06 + drive + dir[2] * reach,
  ]
  const body: PoseDef = {
    hips: [0, -low, drive],
    turn: [lerp(-2, 12, b.strike), turn * 0.55, 0],
    spine: [lerp(0, 7 + heavy * 4, b.strike), turn * 0.7, 0],
    head: REST,
  }
  const step = lerp(0.18, 0.36 + heavy * 0.12, b.strike)
  const k2 = smoothstep(0.35, 0.8, b.strike) * 2 - 1
  const lead = (long ? -1 : 1) * left * (long ? -Math.abs(k2) * -1 : k2)
  const feet: Feet = { R: [0.12, lead * step, lead > 0 ? 6 : 52], L: [0.12, -lead * step, lead > 0 ? 52 : 6] }
  const edge: V3 = [0.1 * left, -1, 0.15]
  const free: ArmPose = h.bare ? fist : { upper: [0.75, -0.35, -0.55 * b.strike], fore: [0.7, 0.1, -0.35 * b.strike + 0.3], hand: 'open' }
  if (v.hand === 'left') {
    body.armL = gripAt(-1, grip, dir, edge)
    body.armR = h.dual ? gripAt(1, [0.3, 1.0, 0.02], [0.4, -0.1, -0.9], [0.1, -1, 0]) : free
  } else if (h.dual) {
    body.armR = gripAt(1, grip, dir, edge)
    body.armL =
      v.hand === 'both'
        ? gripAt(-1, plus(grip, [-0.14, 0, 0]), dir, edge)
        : gripAt(-1, [-0.3, 1.0, 0.02], [-0.4, -0.1, -0.9], [-0.1, -1, 0])
  } else Object.assign(body, armsOn(h, grip, dir, edge, free))
  if (h.bare) {
    // A straight punch turns the fist over at the end.
    const arm: ArmPose = {
      ...(v.hand === 'left' ? body.armL : body.armR),
      blade: undefined,
      edge: undefined,
      wrist: [0, 0, lerp(70, 0, b.strike)],
      hand: 'fist',
    }
    delete arm.blade
    delete arm.edge
    if (v.hand === 'left') body.armL = arm
    else body.armR = arm
    if (v.hand === 'both') body.armL = { ...arm }
  }
  return { body, feet }
}

function kickPose(limb: Limb, dir: V3, b: Beat, heavy: number): Stand {
  const side = limb === 'left-foot' ? -1 : 1
  const k = clamp(b.strike, 0, 1)
  const chamber: V3 = [0.12, 0.62, 0.26]
  const out: V3 = [dir[0] * 0.8 * side + 0.05, 0.9 + dir[1] * 0.78, 0.05 + dir[2] * 0.84]
  const leg: LegPose = { at: mix(chamber, out, smoothstep(0.35, 0.9, k)), foot: [lerp(20, 34, k), 0, 0], knee: [0.35, 0.5, 1], plant: 0 }
  const stand: LegPose = { at: [0.05, 0, 0], foot: [heavy * 14 * k, 40, 0] }
  const body: PoseDef = {
    hips: [-0.05 * side, -0.03, lerp(-0.02, 0.05, k)],
    turn: [lerp(2, -14, k), lerp(-14, 34, k) * side, -10 * k * side],
    spine: [lerp(4, 6, k), -16 * k * side, 6 * side * k],
    head: REST,
    arms: { upper: [0.5, -0.7, 0.35], fore: [-0.15, 0.65, 0.75], wrist: [0, 0, 60], hand: 'fist' },
    ...(side > 0 ? { legR: leg, legL: stand } : { legL: leg, legR: stand }),
  }
  return { body, feet: { R: [0.12, 0, 20], L: [0.12, 0, 20] } }
}

/** Raised high, then everything into the ground. */
function slamPose(b: Beat, h: Hold): Stand {
  const k = b.strike
  const up = 1 - smoothstep(0.35, 1, k)
  const dir: V3 = [0, lerp(-0.35, 0.8, up), lerp(0.94, -0.6, up)]
  const body: PoseDef = {
    hips: [0, lerp(-0.36, -0.02, up), lerp(0.14, -0.05, up)],
    turn: [lerp(24, -4, up), 0, 0],
    spine: [lerp(24, -14, up), 0, 0],
    head: REST,
    ...armsOn(h, [0.03, lerp(0.72, 1.86, up), lerp(0.55, 0.06, up)], dir, [0, -0.6, 0.6], fist),
  }
  if (h.bare) body.arms = { reach: [0.09, lerp(0.42, 1.85, up), lerp(0.55, 0.05, up)], hand: 'fist' }
  return { body, feet: { R: [0.2, -0.2, 30], L: [0.2, 0.16, 16] } }
}

function shotPose(b: Beat, h: Hold): Stand {
  const loosed = smoothstep(0.8, 1, b.strike)
  const feet: Feet = { L: [0.12, 0.28, 20], R: [0.12, -0.28, 80] }
  if (h.left) {
    const draw = b.coil > 0.5 ? 1 : 0
    const hand: V3 = [0.16 * draw + 0.05, 1.42, lerp(0.42, -0.02, draw) - loosed * 0.14]
    return {
      feet,
      body: {
        hips: [0, -0.05, 0],
        turn: [0, -68, 0],
        spine: [-2, -10, 0],
        head: REST,
        armL: gripAt(-1, [-0.06, 1.4, 0.66], [0, 1, 0.02], [0, 0, 1]),
        armR: { reach: hand, elbow: [0.6, 0.25, -0.8], hand: loosed > 0.5 ? 'open' : 'two' },
      },
    }
  }
  return {
    feet,
    body: {
      hips: [0, -0.06, lerp(-0.08, 0.14, b.strike)],
      turn: [lerp(-6, 14, b.strike), lerp(-46, 34, b.strike), 0],
      spine: [lerp(-8, 10, b.strike), lerp(-20, 26, b.strike), 0],
      head: REST,
      armR: { reach: mix([0.34, 1.62, -0.24], [0.02, 1.24, 0.66], b.strike), hand: b.strike > 0.7 ? 'open' : 'pinch' },
      armL: { upper: [0.45, -0.1, lerp(0.85, -0.3, b.strike)], fore: [0.1, 0.1, 1], hand: 'flat' },
    },
  }
}

// --- answering blows ---

/** The weapon knocked wide after a parry, or both arms after a broken guard. */
export function openedPose(weapon: string, k: number): Stand {
  const g = guardStance(weapon)
  return {
    feet: { L: [0.16, 0.14, 12], R: [0.2, -0.36, 46] },
    body: {
      ...g.body,
      hips: [0, -0.12 * k - 0.05, -0.14 * k],
      turn: [-13 * k, -52 * k - 8, 8 * k],
      spine: [-20 * k, -30 * k, 10 * k],
      head: [-8 * k, 24 * k, 0],
      armR: gripAt(1, [0.52, 1.5, -0.12], [0.62, 0.62, -0.55], [0.2, 0.6, 0.6]),
      armL: { upper: [0.9, 0.25, -0.1], fore: [0.75, 0.65, 0.3], hand: 'open' },
    },
  }
}

/** Arms that carry the weapon while the legs do something else. `run` 0 is on guard and 1 trails it behind; `sway` swings with the stride. */
export function carry(weapon: string, run: number, sway = 0): Pick<PoseDef, 'armR' | 'armL'> {
  const h = holds[weapon] ?? holds.longsword
  const g = guardStance(weapon).body
  if (run < 0.5) return { armR: g.armR, armL: g.armL }
  const pump = (s: number): ArmPose => ({
    upper: [0.26, -0.85, s * 0.75],
    fore: [-0.05, -0.05 + s * 0.2, 1],
    hand: h.bare ? 'fist' : 'relaxed',
  })
  if (h.bare) return { armR: pump(-sway), armL: pump(sway) }
  if (h.left) return { armL: gripAt(-1, [-0.34, 0.95, 0.16], [-0.1, 0.5, 0.85], [0, -0.8, 0.5]), armR: pump(-sway) }
  const armR = gripAt(1, [0.35, 0.86, -0.12 - sway * 0.06], [0.34, -0.14, -0.93], [0.1, -1, 0.1])
  if (h.dual) return { armR, armL: gripAt(-1, [-0.35, 0.86, -0.12 + sway * 0.06], [-0.34, -0.14, -0.93], [-0.1, -1, 0.1]) }
  return { armR, armL: pump(sway) }
}

/** Weapon low, nobody left to fight. */
export function atEase(weapon: string): PoseDef {
  const h = holds[weapon] ?? holds.longsword
  if (h.bare) return {}
  const grip = gripAt(1, [0.3, 0.86, 0.1], [0.22, -0.72, 0.62], [0.05, -0.7, -0.75])
  if (h.left) return { armL: gripAt(-1, [-0.3, 0.86, 0.1], [-0.1, 0.35, 0.9], [0, -0.9, 0.35]) }
  return h.dual ? { armR: grip, armL: gripAt(-1, [-0.3, 0.86, 0.1], [-0.22, -0.72, 0.62], [-0.05, -0.7, -0.75]) } : { armR: grip }
}

/** The legs a stand asks for, as part of a pose. */
export function standing(s: Stand): PoseDef {
  const leg = (own: LegPose | undefined, f: readonly [number, number, number]): LegPose =>
    own ?? { at: [f[0], 0, f[1]], foot: [0, f[2], 0] }
  return { ...s.body, legR: leg(s.body.legR, s.feet.R), legL: leg(s.body.legL, s.feet.L) }
}
