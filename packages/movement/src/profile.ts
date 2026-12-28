import { type TuneGroup, tune } from '@gf/core'

/**
 * Every number that decides how a character moves, grouped by move. Meters,
 * seconds, meters per second, and degrees throughout. Each group is a live
 * tunable: `?tune=movement.hero.run.sprint:9`.
 *
 * `on` turns a move off. `cost` is charged through `movement.spend`, which is
 * free unless a game sets it. docs/MOVEMENT.md explains the values.
 */
const hero = {
  body: {
    radius: 0.32,
    height: 1.75,
    crouch: 1.15,
    slide: 0.9,
    /** Kilograms. Decides who gives way in a crowd and how hard it stands on loose objects. */
    mass: 75,
    /** Tallest step taken without jumping. */
    step: 0.42,
    /** Steepest ground that can be stood on. */
    slope: 50,
    /** Heaviest loose object it can shove along at full speed, in kilograms. */
    push: 90,
  },
  run: {
    speed: 5.8,
    sprint: 8.2,
    crouch: 2.8,
    accel: 62,
    brake: 48,
    /** How fast speed above the running speed fades while still running, per second. Lower keeps momentum longer. */
    momentum: 0.9,
    /** Speed multipliers when facing somewhere other than the direction of travel. */
    strafe: 0.92,
    back: 0.78,
    /** How quickly the body turns to face its heading. */
    turn: 16,
    /** Fastest the body can turn, in degrees per second. 0 means no limit. The bigger something is, the slower this should be. */
    spin: 0,
    /** Tightest turn while moving, in degrees per second. 0 means it can change direction on the spot. */
    heading: 0,
    /** Never walk off a drop deeper than this. 0 allows it. */
    edge: 0,
    /** Speed away from the ground that sends it airborne, off the lip of a ramp for example. */
    unstick: 5,
  },
  jump: {
    on: true,
    /** Height of a full jump and of the shortest tap. */
    height: 1.8,
    tap: 0.75,
    /** Gravity while rising and while falling. Falling faster than you rise feels crisp instead of floaty. */
    gravity: 20,
    fall: 27,
    /** Below this vertical speed, holding jump lightens gravity by `hangGravity`, for time to aim at the top. */
    hang: 1.6,
    hangGravity: 0.6,
    maxFall: 42,
    /** Seconds after leaving a ledge when a jump still counts. */
    coyote: 0.12,
    airJumps: 1,
    airHeight: 1.6,
    /** How fully an air jump turns momentum toward the stick, 0..1. */
    airTurn: 0.75,
    cost: 0,
    airCost: 0,
  },
  air: {
    /** Steering force. It turns momentum but never adds to it. */
    accel: 24,
    /** Speed reachable from a standing jump. */
    speed: 6.2,
    /** Air strafing: the most speed along the stick that still earns acceleration, and how fast it is given. */
    strafe: 0.85,
    strafeAccel: 52,
    /** Strafing earns less past the first number and nothing past the second. */
    softCap: 13,
    hardCap: 19,
    /** Degrees of near-instant redirection per airtime when the stick is flicked to a new direction. */
    redirect: 130,
    redirectBoost: 5,
  },
  slide: {
    on: true,
    /** Slowest speed that starts a slide instead of a crouch. */
    enter: 4.6,
    /** Speed gained on entry, up to `boostMax`. Needs `cooldown` seconds to come back. */
    boost: 3.2,
    boostMax: 12,
    cooldown: 1.4,
    friction: 4.4,
    /** Air resistance. Sets the top speed on a long hill. */
    drag: 0.011,
    /** Share of gravity that pulls along a slope going down, and going up. The difference is what makes half-pipes build speed. */
    slope: 1.15,
    uphill: 0.7,
    steer: 110,
    exit: 3.2,
    /** Share of falling speed that becomes forward speed when landing in a slide, up to `hopMax` on flat ground. */
    convert: 0.35,
    hopMax: 13,
    unstick: 3.2,
    cost: 0,
  },
  dash: {
    on: true,
    /** 'dash' is a burst that works anywhere. 'roll' is a tumble that needs the ground. */
    style: 'dash',
    speed: 23,
    seconds: 0.17,
    /** Slowest speed left over afterward. Entering faster keeps the faster speed. */
    exit: 9.5,
    /** Seconds of safety from the first frame. */
    safe: 0.24,
    charges: 2,
    recharge: 1.1,
    /** Dashes allowed before touching ground or a wall again. */
    air: 1,
    cost: 0,
  },
  climb: {
    on: true,
    /** Upward speed at the start. Running at the wall adds to it. */
    speed: 5.8,
    fast: 8,
    seconds: 0.95,
    /** Speed on ladders and vines, which never tire. */
    ladder: 3.4,
    cost: 0,
  },
  bounce: {
    on: true,
    /** Seconds after touching a wall when a jump bounces off it. */
    window: 0.18,
    up: 7.4,
    /** Slowest speed away from the wall. Arriving faster leaves faster. */
    out: 7.5,
    cost: 0,
  },
  wallrun: {
    on: true,
    enter: 5,
    speed: 9,
    seconds: 1.7,
    /** Share of gravity at the end of the run. It starts at none. */
    gravity: 0.35,
    cost: 0,
  },
  mantle: {
    on: true,
    /** Highest ledge that can be grabbed, above the feet. */
    reach: 2.25,
    /** Ledges up to here are vaulted at full speed. */
    vault: 1.2,
    /** How near a ledge must be. */
    near: 0.55,
    base: 0.1,
    perMeter: 0.13,
    /** Slowest speed on the way out. */
    exit: 5,
    cost: 0,
  },
  glide: {
    on: true,
    /** Gravity under the glider. */
    gravity: 11,
    /** Speed below which the wing can't hold its own weight. */
    stall: 8,
    /** Air resistance, by speed squared. Sets how fast a dive gets and how much of it a flare gives back. */
    drag: 0.0035,
    /** Cost of lift. Higher makes slow flight and hard turns bleed more speed. */
    induced: 0.5,
    /** Path angle when looking level. */
    trim: -7,
    /** Strongest pull the wing can manage, in m/s². */
    pull: 34,
    maxSpeed: 40,
    cost: 0,
  },
  grapple: {
    on: true,
    range: 38,
    /** Degrees of help toward a marked grapple point. */
    assist: 14,
    pull: 46,
    maxSpeed: 25,
    swing: 16,
    gravity: 0.55,
    seconds: 3.2,
    cooldown: 0.9,
    /** Lift when jumping off the line. */
    release: 6.5,
    cost: 0,
  },
  fly: {
    on: false,
    speed: 12,
    sprint: 24,
    accel: 34,
    brake: 2.6,
    cost: 0,
  },
  swim: {
    on: true,
    speed: 3.8,
    sprint: 6.6,
    accel: 16,
    /** Share of the body under water that starts swimming. */
    depth: 0.68,
    /** Slowdown when wading at that depth. */
    wade: 0.45,
    leap: 7.2,
    drag: 1.6,
  },
}

export type MovementGroups = typeof hero
type Live<T> = { -readonly [K in keyof T]: T[K] extends number ? number : T[K] extends boolean ? boolean : string }
export type MovementProfile = { readonly name: string } & { readonly [K in keyof MovementGroups]: Live<MovementGroups[K]> }
export type MovementChanges = { [K in keyof MovementGroups]?: Partial<Live<MovementGroups[K]>> }

const profiles = new Map<string, MovementProfile>()

/**
 * Describe how a kind of creature moves. Give only what differs from the
 * profile it extends.
 *
 *   defineMovement({ name: 'wolf', extends: 'beast', run: { sprint: 12 } })
 */
export function defineMovement(d: { name: string; extends?: string } & MovementChanges): MovementProfile {
  const parent = d.extends ? movementProfile(d.extends) : undefined
  const out: Record<string, unknown> = { name: d.name }
  for (const key of Object.keys(hero) as (keyof MovementGroups)[]) {
    const values = { ...hero[key], ...parent?.[key], ...d[key] }
    for (const k of Object.keys(values)) {
      if (!(k in hero[key])) throw new Error(`Movement profile "${d.name}" sets "${key}.${k}", which doesn't exist`)
    }
    out[key] = tune(`movement.${d.name}.${key}`, values as TuneGroup)
  }
  const profile = out as unknown as MovementProfile
  profiles.set(d.name, profile)
  return profile
}

export function movementProfile(name: string): MovementProfile {
  const p = profiles.get(name)
  if (!p) throw new Error(`No movement profile named "${name}". Known: ${[...profiles.keys()].join(', ')}`)
  return p
}
export const movementProfiles = (): string[] => [...profiles.keys()]

/** The player's default: a full set of moves, each of which feeds the next. */
defineMovement({ name: 'hero' })

/** Townsfolk, soldiers, and other ordinary people. */
defineMovement({
  name: 'human',
  run: { speed: 3.6, sprint: 6, crouch: 1.6, accel: 28, brake: 26, momentum: 4, turn: 9, edge: 1.6 },
  jump: { height: 0.9, tap: 0.5, gravity: 19, fall: 21, hang: 0, airJumps: 0 },
  air: { accel: 7, speed: 3, strafe: 0, redirect: 0 },
  slide: { on: false },
  dash: { style: 'roll', speed: 7.5, seconds: 0.5, exit: 3.5, safe: 0.28, charges: 1, recharge: 1.2, air: 0 },
  climb: { speed: 0, on: true, ladder: 2.2 },
  bounce: { on: false },
  wallrun: { on: false },
  mantle: { reach: 2, base: 0.25, perMeter: 0.35, exit: 2.5 },
  glide: { on: false },
  grapple: { on: false },
  swim: { speed: 1.8, sprint: 2.8 },
})

/** Knights in plate, ogres, golems: slow to start and hard to stop. */
defineMovement({
  name: 'heavy',
  extends: 'human',
  body: { radius: 0.6, height: 2.6, crouch: 2, mass: 420, step: 0.6, push: 900 },
  run: { speed: 3, sprint: 6.8, accel: 11, brake: 13, momentum: 2, turn: 4.5, spin: 270, edge: 0, unstick: 7 },
  jump: { height: 1.3, tap: 1.1, gravity: 24, fall: 34 },
  dash: { style: 'dash', speed: 14, seconds: 0.32, exit: 5, safe: 0, recharge: 3 },
  climb: { on: false },
  mantle: { reach: 2.4, base: 0.35, perMeter: 0.4 },
  swim: { on: false },
})

/** Anything the size of a house. Whoever is quick can get behind it. */
defineMovement({
  name: 'giant',
  extends: 'heavy',
  run: { spin: 100 },
})

/** Four-legged runners: fast in a line, wide in a turn, dangerous when they leap. */
defineMovement({
  name: 'beast',
  extends: 'human',
  body: { radius: 0.34, height: 1.1, crouch: 0.9, mass: 60, step: 0.4, slope: 56 },
  run: { speed: 4.5, sprint: 11, accel: 26, brake: 24, momentum: 1.5, turn: 12, heading: 210, edge: 2.5 },
  jump: { height: 1.7, tap: 1.2, gravity: 20, fall: 25 },
  air: { accel: 5, speed: 5 },
  dash: { style: 'dash', speed: 17, seconds: 0.26, exit: 9, safe: 0.12, recharge: 1.6, air: 0 },
  climb: { on: false },
  mantle: { reach: 1.6, base: 0.18, perMeter: 0.2, exit: 4 },
  swim: { speed: 2.4, sprint: 3.6 },
})

/** Wisps, birds, and mages who never quite land. */
defineMovement({
  name: 'flyer',
  extends: 'human',
  body: { radius: 0.35, height: 1.5, mass: 30 },
  fly: { on: true, speed: 9, sprint: 19, accel: 24, brake: 2.2 },
  dash: { style: 'dash', speed: 24, seconds: 0.2, exit: 12, safe: 0.15, recharge: 2, air: 9 },
  mantle: { on: false },
})

/** Help for players who want fewer buttons to hold or less precision to master. */
export const assist = tune('movement.assist', {
  /** Break into a sprint after running steadily for a moment. */
  autoSprint: true,
  /** Vault and climb onto ledges without pressing jump. */
  autoMantle: true,
  /** Press once instead of holding. */
  toggleSprint: false,
  toggleSlide: false,
  toggleGlide: true,
  /** Extra seconds of forgiveness on jumps and other timed presses. */
  leniency: 0,
})
