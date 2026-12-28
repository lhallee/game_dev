import { at, hypot } from '@gf/core'
import { MovementLab } from './lab.ts'
import { requestMove } from './motor.ts'
import { movementProfile } from './profile.ts'
import { Updraft } from './zones.ts'

/**
 * What a character can do, measured by making it do it. Meters, seconds, and
 * meters per second. Null means the profile doesn't have that move.
 */
export interface MovementMetrics {
  profile: string
  /** Top speeds. */
  run: number
  sprint: number
  /** From standing to 95% of sprinting, and from sprinting to a stop. */
  timeToSprint: number
  timeToStop: number
  /** Standing full jump, shortest tap, and with an air jump at the top. */
  jumpHeight: number
  tapHeight: number
  doubleJumpHeight: number | null
  /** Level gap crossed by a sprinting jump, by one with every air jump, and with an air dash as well. */
  jumpGap: number
  doubleJumpGap: number | null
  dashJumpGap: number | null
  jumpSeconds: number
  /** Distance and time of a slide from a sprint on flat ground, and its speed at the start. */
  slideLength: number | null
  slideSeconds: number | null
  slideSpeed: number | null
  /** Average speed over a chain of slide jumps. */
  slideHopSpeed: number | null
  /** Speed after sliding 30 m down a 25 degree hill. */
  hillSpeed: number | null
  dashLength: number | null
  dashSeconds: number | null
  /** Highest ledge reached by jumping at a wall, climbing, and pulling up. */
  ledgeHeight: number
  /** Highest ledge above the feet it can grab, wherever the feet are. */
  grabHeight: number | null
  vaultHeight: number | null
  wallRunLength: number | null
  /** Level distance per meter of height lost, and speed, when gliding straight. */
  glideRatio: number | null
  glideSpeed: number | null
  /** Speed at the end of a dive from 60 m, and height regained by pulling up out of it. */
  diveSpeed: number | null
  flareHeight: number | null
  updraftClimb: number | null
  swimSpeed: number | null
  flySpeed: number | null
  /** Deepest drop a careful walker will step off. 0 means any. */
  edge: number
}

/**
 * Measure a movement profile without rendering anything. Level designers can
 * read off which gaps and ledges work, and tests can check that a tuning
 * change didn't break them.
 */
export async function measureMovement(profile: string): Promise<MovementMetrics> {
  const p = movementProfile(profile)
  const walkSpeed = p.run.sprint

  const runner = async (o: { floor?: boolean; z?: number; y?: number } = {}) => {
    const lab = await MovementLab.create()
    if (o.floor !== false) lab.floor()
    lab.spawn(0, o.y ?? 0.02, o.z ?? 0, { profile })
    lab.run(0.4)
    return lab
  }
  const sprinting = async (o: { floor?: boolean; z?: number } = {}) => {
    const lab = await runner(o)
    lab.m.intent.sprint = true
    lab.push(0)
    lab.run(2.5)
    return lab
  }
  const jump = (lab: MovementLab, hold: boolean) => {
    lab.m.intent.jumpHeld = hold
    requestMove(lab.m, 'jump')
    lab.step()
  }

  // --- on foot ---
  const jog = await runner()
  jog.push(0)
  jog.run(2)
  const run = jog.speed
  jog.release()
  jog.run(2)
  jog.m.intent.sprint = true
  jog.push(0)
  const timeToSprint = jog.until(() => jog.speed >= walkSpeed * 0.95, 5) ?? 0
  jog.run(2)
  const sprint = jog.speed
  jog.release()
  const timeToStop = jog.until(() => jog.speed < 0.05, 5) ?? 0

  // --- jumping ---
  const height = async (hold: boolean, again: boolean) => {
    const lab = await runner()
    jump(lab, hold)
    let top = 0
    lab.until(() => {
      top = Math.max(top, lab.feet.y)
      if (again && lab.m.velocity.y < 0.4 && lab.s.airJumps > 0) requestMove(lab.m, 'jump')
      return lab.m.grounded
    }, 6)
    return top
  }
  const gap = async (airJumps: boolean, dash: boolean) => {
    const lab = await sprinting()
    const z = lab.feet.z
    jump(lab, true)
    const seconds = lab.until(() => {
      const falling = lab.m.velocity.y < -3
      if (falling && airJumps && lab.s.airJumps > 0) requestMove(lab.m, 'jump')
      else if (falling && dash && lab.s.airDashes > 0) requestMove(lab.m, 'dodge')
      return lab.m.grounded
    }, 9)
    return { length: z - lab.feet.z, seconds: seconds ?? 0 }
  }
  const single = await gap(false, false)
  const air = p.jump.airJumps > 0

  // --- sliding ---
  let slide: { length: number; seconds: number; speed: number } | null = null
  let slideHopSpeed: number | null = null
  let hillSpeed: number | null = null
  if (p.slide.on) {
    const lab = await sprinting()
    const z = lab.feet.z
    lab.m.intent.slide = true
    lab.step()
    const speed = lab.speed
    const seconds = lab.until(() => lab.m.mode !== 'slide', 8) ?? 0
    slide = { length: z - lab.feet.z, seconds, speed }

    const hop = await sprinting()
    hop.m.intent.slide = true
    hop.m.intent.jumpHeld = true
    let hops = 0
    let from = 0
    let since = 0
    hop.until(() => {
      if (hop.m.mode === 'slide' && hop.m.modeTime > 0.08) {
        requestMove(hop.m, 'jump')
        if (++hops === 3) {
          from = hop.feet.z
          since = hop.time
        }
      }
      return hops >= 9
    }, 14)
    slideHopSpeed = (from - hop.feet.z) / Math.max(0.01, hop.time - since)

    const hill = await MovementLab.create()
    const a = (25 * Math.PI) / 180
    hill.box([0, Math.sin(a) * -50 - 0.5 * Math.cos(a), -Math.cos(a) * 50 + 0.5 * Math.sin(a)], [20, 1, 110], [-25, 0, 0])
    hill.spawn(0, 0.3, 0, { profile })
    hill.m.intent.sprint = true
    hill.push(0)
    hill.run(0.5)
    hill.m.intent.slide = true
    const top = hill.feet.clone()
    hill.until(() => hill.feet.distanceTo(top) > 30, 9)
    hillSpeed = hill.m.velocity.length()
  }

  // --- dashing ---
  let dash: { length: number; seconds: number } | null = null
  if (p.dash.on) {
    const lab = await runner()
    lab.push(0)
    const z = lab.feet.z
    requestMove(lab.m, 'dodge')
    lab.step()
    const seconds = lab.until(() => lab.m.mode !== 'dash', 3) ?? 0
    dash = { length: z - lab.feet.z, seconds }
  }

  // --- getting onto things ---
  const reaches = async (h: number, how: 'run' | 'jump') => {
    const lab = await runner({ z: 4 })
    lab.box([0, h / 2, -7], [8, h, 8])
    lab.m.intent.sprint = true
    lab.push(0)
    if (how === 'jump') {
      lab.until(() => lab.feet.z < -3 + p.body.radius + 1.1 + walkSpeed * 0.05, 4)
      jump(lab, true)
    }
    return lab.until(() => lab.m.grounded && lab.feet.y > h - 0.05, how === 'run' ? 2 : 4) !== null
  }
  const highest = async (how: 'run' | 'jump', most: number) => {
    let ok = p.body.step
    for (let step = most / 2, h = most / 2; step > 0.02; step /= 2) {
      if (await reaches(h, how)) {
        ok = Math.max(ok, h)
        h += step / 2
      } else h -= step / 2
    }
    return ok
  }
  const ledgeHeight = await highest('jump', 14)
  const vaultHeight = p.mantle.on ? await highest('run', 4) : null

  let wallRunLength: number | null = null
  if (p.wallrun.on) {
    const lab = await runner()
    lab.box([2.2, 10, -100], [1, 24, 260])
    lab.m.intent.sprint = true
    lab.push(-16)
    lab.run(0.55)
    jump(lab, true)
    if (lab.until(() => lab.m.mode === 'wallrun', 2) !== null) {
      const z = lab.feet.z
      lab.push(-3)
      lab.until(() => lab.m.mode !== 'wallrun', 5)
      wallRunLength = z - lab.feet.z
    }
  }

  // --- in the air ---
  let glideRatio: number | null = null
  let glideSpeed: number | null = null
  let diveSpeed: number | null = null
  let flareHeight: number | null = null
  let updraftClimb: number | null = null
  if (p.glide.on) {
    const lab = await runner({ floor: false, y: 900 })
    lab.m.intent.glide = true
    lab.push(0)
    lab.look(0, -4)
    lab.run(9)
    const a = lab.feet.clone()
    lab.run(5)
    glideRatio = (a.z - lab.feet.z) / (a.y - lab.feet.y)
    glideSpeed = lab.m.velocity.length()

    const high = lab.feet.y
    lab.look(0, -65)
    lab.until(() => high - lab.feet.y >= 60, 12)
    diveSpeed = lab.m.velocity.length()
    lab.look(0, 45)
    let low = lab.feet.y
    let top = low
    lab.run(5, () => {
      if (lab.m.velocity.y < 0 && top === low) low = top = lab.feet.y
      top = Math.max(top, lab.feet.y)
    })
    flareHeight = top - low

    const draft = await runner({ floor: false, y: 20 })
    draft.game.world.spawn(at(0, 0, 0), Updraft({ radius: 12, height: 300, speed: 13 }))
    draft.m.intent.glide = true
    draft.run(4, () => circle(draft))
    const y = draft.feet.y
    draft.run(8, () => circle(draft))
    updraftClimb = (draft.feet.y - y) / 8
  }

  let swimSpeed: number | null = null
  if (p.swim.on) {
    const lab = await runner()
    lab.movement.waterAt = () => 6
    lab.run(3)
    lab.m.intent.sprint = true
    lab.push(0)
    lab.run(3)
    swimSpeed = lab.speed
  }
  let flySpeed: number | null = null
  if (p.fly.on) {
    const lab = await runner({ floor: false, y: 50 })
    lab.m.intent.fly = lab.m.intent.sprint = true
    lab.push(0)
    lab.run(3)
    flySpeed = lab.speed
  }

  const double = air ? await gap(true, false) : null
  const dashJump = p.dash.on && p.dash.air > 0 && p.dash.style === 'dash' ? await gap(air, true) : null
  return {
    profile,
    run,
    sprint,
    timeToSprint,
    timeToStop,
    jumpHeight: await height(true, false),
    tapHeight: await height(false, false),
    doubleJumpHeight: air ? await height(true, true) : null,
    jumpGap: single.length,
    doubleJumpGap: double?.length ?? null,
    dashJumpGap: dashJump?.length ?? null,
    jumpSeconds: single.seconds,
    slideLength: slide?.length ?? null,
    slideSeconds: slide?.seconds ?? null,
    slideSpeed: slide?.speed ?? null,
    slideHopSpeed,
    hillSpeed,
    dashLength: dash?.length ?? null,
    dashSeconds: dash?.seconds ?? null,
    ledgeHeight,
    grabHeight: p.mantle.on ? p.mantle.reach : null,
    vaultHeight,
    wallRunLength,
    glideRatio,
    glideSpeed,
    diveSpeed,
    flareHeight,
    updraftClimb,
    swimSpeed,
    flySpeed,
    edge: p.run.edge,
  }
}

/** Fly a circle around the origin, nose slightly up. */
function circle(lab: MovementLab) {
  const { x, z } = lab.feet
  const r = Math.max(0.5, hypot(x, z))
  // Along the circle, leaning inward when outside it and outward when inside.
  const pull = Math.max(-1, Math.min(1.2, (r - 6) / 5))
  const degrees = (Math.atan2(-(z / r - (x / r) * pull), -(-x / r - (z / r) * pull)) * 180) / Math.PI
  lab.look(degrees, 10)
}

const ROWS: [keyof MovementMetrics, string, string][] = [
  ['run', 'Run', 'm/s'],
  ['sprint', 'Sprint', 'm/s'],
  ['timeToSprint', 'Standing to sprint', 's'],
  ['timeToStop', 'Sprint to a stop', 's'],
  ['jumpHeight', 'Jump height', 'm'],
  ['tapHeight', 'Shortest jump', 'm'],
  ['doubleJumpHeight', 'Double jump height', 'm'],
  ['jumpSeconds', 'Time in the air', 's'],
  ['jumpGap', 'Gap: sprint and jump', 'm'],
  ['doubleJumpGap', 'Gap: double jump', 'm'],
  ['dashJumpGap', 'Gap: double jump and dash', 'm'],
  ['vaultHeight', 'Vaulted while running', 'm'],
  ['grabHeight', 'Ledge it can grab, above its feet', 'm'],
  ['ledgeHeight', 'Highest ledge from the ground, with a wall to run up', 'm'],
  ['wallRunLength', 'Wall run', 'm'],
  ['slideSpeed', 'Slide, at the start', 'm/s'],
  ['slideLength', 'Slide on flat ground', 'm'],
  ['slideSeconds', 'Slide lasts', 's'],
  ['slideHopSpeed', 'Slide-jump chain, average', 'm/s'],
  ['hillSpeed', '30 m slide down 25°', 'm/s'],
  ['dashLength', 'Dash', 'm'],
  ['dashSeconds', 'Dash lasts', 's'],
  ['glideSpeed', 'Glide, level', 'm/s'],
  ['glideRatio', 'Glide, meters forward per meter down', ''],
  ['diveSpeed', 'After a 60 m dive', 'm/s'],
  ['flareHeight', 'Height won back from it', 'm'],
  ['updraftClimb', 'Climb in a 13 m/s updraft', 'm/s'],
  ['swimSpeed', 'Swim', 'm/s'],
  ['flySpeed', 'Fly', 'm/s'],
]

/** The measurements as a Markdown table, one column per profile. */
export function metricsTable(all: readonly MovementMetrics[]): string {
  const cell = (v: number | string | null) =>
    typeof v === 'number' ? (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(v < 1 ? 2 : 1)) : (v ?? '–')
  const lines = [`| | ${all.map((m) => m.profile).join(' | ')} | |`, `|---|${all.map(() => '--:|').join('')}---|`]
  for (const [key, label, unit] of ROWS) {
    if (all.every((m) => m[key] === null)) continue
    lines.push(`| ${label} | ${all.map((m) => cell(m[key] as number | null)).join(' | ')} | ${unit} |`)
  }
  return lines.join('\n')
}
