import { DEG, type Entity, type Game, hashString } from '@gf/core'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { groundAt, standing } from './who.ts'

/** Who is in the picture. */
export interface Sitting {
  /** The one it's about: whoever is speaking, or what a scene looks at. */
  subject: Vector3
  height: number
  /** Which way they face. The camera goes to that side when they're alone, or it would film the back of their head. */
  facing: Vector3
  /** Whoever they're facing, if anyone. */
  other: Vector3 | null
  otherHeight: number
  /** Which side of the line between them the camera keeps to. Crossing it mid-scene confuses people. */
  side: 1 | -1
}
/** Where to stand and what to look at. The end positions, if given, are reached over the length of the shot. */
export interface Setup {
  from: Vector3
  look: Vector3
  fov: number
  to?: Vector3
  lookTo?: Vector3
}
export type Framing = (s: Sitting) => Setup

const up = (p: Vector3, y: number) => new Vector3(p.x, p.y + y, p.z)

/** Unit vectors along the line from the subject to whoever they face, and across it. */
function axes(s: Sitting) {
  const along = s.other ? new Vector3(s.other.x - s.subject.x, 0, s.other.z - s.subject.z) : s.facing.clone().setY(0)
  if (along.lengthSq() < 0.01) along.set(0, 0, -1)
  along.normalize()
  return { along, across: new Vector3(-along.z * s.side, 0, along.x * s.side) }
}

/** Aim lower, so that the subject moves up in the picture by that many half pictures. */
export function lift(s: Setup, by: number): Setup {
  const down = s.from.distanceTo(s.look) * Math.tan((s.fov * DEG) / 2) * by
  s.look.y -= down
  if (s.lookTo) s.lookTo.y -= down
  return s
}

const close: Framing = (s) => {
  const { along, across } = axes(s)
  const eyes = s.height * 0.91
  return {
    from: up(s.subject, eyes + 0.03)
      .addScaledVector(along, 1.05)
      .addScaledVector(across, 0.42),
    look: up(s.subject, eyes - 0.03).addScaledVector(across, -0.09),
    fov: 34,
  }
}

/**
 * Camera setups by name, for conversations and scenes: `{ shot: 'low' }`, or
 * `camera: 'close'` on a line. Add your own with `framings.set('keyhole', ...)`.
 */
export const framings: Map<string, Framing> = new Map<string, Framing>([
  ['close', (s) => close(s)],
  [
    'over-shoulder',
    (s) => {
      if (!s.other) return close(s)
      const { along, across } = axes(s)
      const eyes = s.height * 0.9
      return {
        from: up(s.other, s.otherHeight * 0.95)
          .addScaledVector(along, 0.62)
          .addScaledVector(across, 0.52),
        look: up(s.subject, eyes - 0.06).addScaledVector(across, -0.12),
        fov: 36,
      }
    },
  ],
  [
    'two-shot',
    (s) => {
      const { along, across } = axes(s)
      const gap = s.other ? s.subject.distanceTo(s.other) : 1
      const mid = up(s.subject, 0).addScaledVector(along, gap / 2)
      return {
        from: up(mid, s.height * 0.82).addScaledVector(across, 1.7 + gap * 0.75),
        look: up(mid, s.height * 0.78),
        fov: 38,
      }
    },
  ],
  [
    'wide',
    (s) => {
      const { along, across } = axes(s)
      const from = up(s.subject, s.height * 1.5)
        .addScaledVector(across, 7)
        .addScaledVector(along, 5)
      return { from, look: up(s.subject, s.height * 0.8), fov: 42, to: from.clone().addScaledVector(across, -0.8) }
    },
  ],
  [
    'low',
    (s) => {
      const { along, across } = axes(s)
      return {
        from: up(s.subject, 0.35).addScaledVector(along, 2).addScaledVector(across, 0.8),
        look: up(s.subject, s.height * 0.86),
        fov: 40,
      }
    },
  ],
  ['overhead', (s) => ({ from: up(s.subject, 11).add(new Vector3(0.6, 0, 3.4)), look: up(s.subject, 0.6), fov: 40 })],
])

/** Someone who might stand between the camera and its subject. */
export interface Bystander {
  at: Vector3
  height: number
}
const NOBODY: readonly Bystander[] = []
/** Half as wide as a person with their hair and clothes, in meters. */
const ELBOWS = 0.27

const SOLID = { layers: Layer.terrain | Layer.static }
/** Rays through a picture: across and up in half pictures, and how much each counts. The middle has to be free all the way. */
const RAYS = [
  [0, 0, 5],
  [-0.5, 0.1, 1],
  [0.5, 0.1, 1],
  [0, 0.5, 1],
  [-0.8, -0.3, 0.5],
  [0.8, -0.3, 0.5],
] as const
const axisUp = new Vector3(0, 1, 0)

/**
 * How much of a picture is hidden behind trees, houses, hills, and `people`:
 * 0 is a clear view, 1 is a face full of leaves. What stands beside the
 * subject, or behind it, belongs in the picture, and so does a shoulder at
 * its edge.
 */
export function coverOf(game: Game, from: Vector3, look: Vector3, fov: number, people = NOBODY): number {
  const ahead = look.clone().sub(from)
  const far = ahead.length()
  if (far < 0.2) return 0
  ahead.divideScalar(far)
  const across = ahead.clone().cross(axisUp).normalize()
  const above = across.clone().cross(ahead)
  const half = Math.tan((fov * DEG) / 2)
  const physics = game.maybe('physics')
  // Only trunks are solid, so crowns are asked for separately. They're close enough to eggs.
  const eggs = (game.maybe('plants')?.near((from.x + look.x) / 2, (from.z + look.z) / 2, far / 2 + 14) ?? []).map((p) => {
    const bare = p.plant.collider && p.plant.collider.height < p.plant.height ? p.plant.collider.height * p.scale : 0
    return {
      at: up(p.position, (bare + p.height) / 2).sub(from),
      wide: p.plant.radius * p.scale,
      tall: Math.max(0.3, (p.height - bare) / 2),
    }
  })
  // Whoever is right at the camera would fill the picture, wherever it points.
  for (const { at, height } of people) eggs.push({ at: up(at, height / 2).sub(from), wide: ELBOWS, tall: height * 0.54 })
  let hidden = 0
  let all = 0
  const ray = new Vector3()
  for (const [x, y, weight] of RAYS) {
    all += weight
    const reach = x === 0 && y === 0 ? far * 0.92 : far * 0.55
    ray
      .copy(ahead)
      .addScaledVector(across, x * half * 1.78)
      .addScaledVector(above, y * half)
      .normalize()
    if (eggs.some((c) => meets(ray, c.at, c.wide, c.tall, reach)) || physics?.raycast(from, ray, reach, SOLID)) hidden += weight
  }
  return hidden / all
}
/** Whether a ray from the origin gets into something shaped like an egg before `reach`. */
function meets(ray: Vector3, at: Vector3, wide: number, tall: number, reach: number): boolean {
  // Squash the world until the egg is a ball.
  const k = wide / tall
  const [rx, ry, rz, cx, cy, cz] = [ray.x, ray.y * k, ray.z, at.x, at.y * k, at.z]
  const rr = rx * rx + ry * ry + rz * rz
  const t = Math.min(reach, Math.max(0, (rx * cx + ry * cy + rz * cz) / rr))
  return (rx * t - cx) ** 2 + (ry * t - cy) ** 2 + (rz * t - cz) ** 2 < wide * wide
}

/**
 * The same shot from a little further around, higher up, or closer, if
 * something would be in the way. Scenes are written without knowing where the
 * trees stand, and the subject matters more than the angle.
 */
export function openShot(game: Game, s: Setup, people = NOBODY): Setup {
  const placed = (at: Vector3, turn: number, size: number, lift: number) => {
    const p = at.clone().sub(s.look).applyAxisAngle(axisUp, turn).multiplyScalar(size).add(s.look)
    p.y += lift
    p.y = Math.max(p.y, groundAt(game, p.x, p.z, p.y - 1) + 0.25)
    return p
  }
  const far = s.from.distanceTo(s.look)
  let best = s
  let least = Number.POSITIVE_INFINITY
  for (const [size, lift, price] of [
    [1, 0, 0],
    [1, far * 0.2, 0.12],
    [0.65, 0, 0.16],
    [1.1, far * 0.45, 0.24],
  ])
    for (let i = 0; i < 21; i++) {
      // Out to either side in turns, to just short of the opposite direction.
      const turn = Math.ceil(i / 2) * (i % 2 ? 0.3 : -0.3)
      const extra = price + Math.abs(turn) * 0.09
      if (extra >= least) break
      const from = placed(s.from, turn, size, lift)
      const to = s.to && placed(s.to, turn, size, lift)
      const cost =
        extra +
        coverOf(game, from, s.look, s.fov, people) * (to ? 0.6 : 1) +
        (to ? coverOf(game, to, s.lookTo ?? s.look, s.fov, people) * 0.4 : 0)
      if (cost < least) {
        least = cost
        best = { ...s, from, to }
      }
    }
  return best
}

/**
 * A picture of someone alone. It should show their face, so if there's no room
 * for the camera in front of them, they're the one who turns.
 */
export function openFace(game: Game, framing: Framing, s: Sitting, people = NOBODY): { setup: Setup; facing: Vector3 } {
  let best = { setup: framing(s), facing: s.facing }
  let least = Number.POSITIVE_INFINITY
  for (let i = 0; i < 13; i++) {
    const turn = Math.ceil(i / 2) * (i % 2 ? 0.5 : -0.5)
    const price = Math.abs(turn) * 0.1
    if (price >= least) break
    const facing = s.facing.clone().applyAxisAngle(axisUp, turn)
    for (const side of [s.side, s.side === 1 ? -1 : 1] as const) {
      const setup = framing({ ...s, facing, side })
      const cost = price + coverOf(game, setup.from, setup.look, setup.fov, people)
      if (cost < least) {
        least = cost
        best = { setup, facing }
      }
    }
  }
  return best
}

/** Pull a camera in if something solid stands between it and what it should show, and keep it out of the ground. */
export function clearView(game: Game, from: Vector3, look: Vector3): Vector3 {
  const physics = game.maybe('physics')
  const dir = from.clone().sub(look)
  const far = dir.length()
  if (physics && far > 0.2) {
    dir.divideScalar(far)
    const hit = physics.raycast(look, dir, far + 0.2, SOLID)
    if (hit) from.copy(look).addScaledVector(dir, Math.max(0.45, hit.distance - 0.2))
  }
  from.y = Math.max(from.y, groundAt(game, from.x, from.z, from.y - 1) + 0.25)
  return from
}

/** The picture of two people talking, or of one person or place alone. */
export function sittingFor(game: Game, subject: Entity | Vector3, other: Entity | null, seed: string): Sitting {
  const a = subject instanceof Vector3 ? { at: subject, height: 1.75 } : standing(game, subject)
  const b = other === null ? null : standing(game, other)
  const facing = new Vector3(0, 0, -1)
  if (a && 'turn' in a) facing.applyQuaternion(a.turn)
  return {
    subject: (a?.at ?? new Vector3()).clone(),
    height: a?.height ?? 1.75,
    facing,
    other: b?.at.clone() ?? null,
    otherHeight: b?.height ?? 1.75,
    side: hashString(seed) % 2 ? 1 : -1,
  }
}

/** Degrees of view that keep the same width on narrow screens, so faces aren't cropped on a phone. */
export const fitFov = (fov: number, aspect: number) =>
  aspect >= 1.5 ? fov : Math.min(75, (2 * Math.atan((Math.tan((fov * DEG) / 2) * 1.5) / Math.max(0.5, aspect))) / DEG)
