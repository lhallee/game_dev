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

/** Pull a camera in if something solid stands between it and what it should show, and keep it out of the ground. */
export function clearView(game: Game, from: Vector3, look: Vector3): Vector3 {
  const physics = game.maybe('physics')
  const dir = from.clone().sub(look)
  const far = dir.length()
  if (physics && far > 0.2) {
    dir.divideScalar(far)
    const hit = physics.raycast(look, dir, far + 0.2, { layers: Layer.terrain | Layer.static })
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
