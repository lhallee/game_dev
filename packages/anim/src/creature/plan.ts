import type { Vector3 } from 'three'
import type { MeshBuilder } from '../model/mesh.ts'
import type { Sheet } from '../model/sheet.ts'
import type { BodyCollider } from '../rig/cloth.ts'
import type { Frame } from './sculpt.ts'

/** One leg: which bones it has and where its foot belongs. */
export interface LegPlan {
  id: string
  side: -1 | 1
  /** 0 is the front pair. */
  row: number
  /** From the hip down to the foot. `dog` legs have four (hip, knee, hock, foot) and `spider` legs three (hip, knee, tip). */
  bones: readonly number[]
  style: 'dog' | 'spider'
  /** Where the foot stands on the ground at rest. */
  home: Vector3
  /** Rest position of the last bone, above `home`. */
  ankle: Vector3
  /** Which way the knee points: 1 forward, -1 back. */
  bend: 1 | -1
}

export interface WingPlan {
  side: -1 | 1
  arm: number
  fore: number
  hand: number
  /** Bones of the fingers or long feathers, front to back. */
  fingers: readonly number[]
  /** Bones of the feathers along the forearm. */
  second: readonly number[]
  style: 'membrane' | 'feather' | 'insect'
}

/** How a creature is put together: everything its movements need to know. */
export interface Plan {
  kind: 'beast' | 'bird' | 'serpent' | 'crawler'
  /** Meters: height at the shoulder, or length for bodies that lie on the ground. */
  size: number
  /** Meters from hip to ground. */
  legLength: number
  /** Meters to the top of the head at rest. */
  height: number
  frame: Frame
  mesh: MeshBuilder
  sheets: Sheet[]
  boneCount: number
  colliders: BodyCollider[]
  root: number
  /** Bones after the root, toward the head. For serpents, the whole body from head to tail. */
  spine: readonly number[]
  neck: readonly number[]
  head: number
  /** -1 for mouths made of `petals`. */
  jaw: number
  /** Degrees the mouth can open. */
  gape: number
  tail: readonly number[]
  legs: readonly LegPlan[]
  wings: readonly WingPlan[]
  ears: readonly number[]
  eyes: readonly number[]
  sockets: { name: string; bone: number; at: Vector3 }[]
  /** Meters between bones along a serpent. */
  spacing: number
  /** Distance from the root to the ground when it lies on its belly, and on its side. */
  belly: number
  side: number
  /** For serpents: how many bones are raised off the ground, and whether the rest is under it. */
  raised?: number
  buried?: boolean
  /** Degrees it stands nose up. Birds are built level, as they fly, and tip up to stand. */
  tilt?: number
  /** Parts of a mouth that open sideways or like a flower, each about its own axis. */
  petals?: readonly Hinge[]
  /** Wing cases and lids that lift when the body swells. */
  lids?: readonly Hinge[]
}
export interface Hinge {
  bone: number
  axis: readonly [number, number, number]
}
