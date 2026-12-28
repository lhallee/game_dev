import { Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { B, BODY_BONES, HUMAN_BONES, PARENT, SIDES, sideSign } from '../bones.ts'
import type { Body } from '../model/body.ts'
import type { Sheet } from '../model/sheet.ts'
import { HAND_L, HAND_R, HIPS, type Pose } from './pose.ts'
import { qInvMul, qMul, qRot, qRotV, qUnrot } from './quat.ts'

/** The bones of a model and where they rest. Shared by everyone with the same body. */
export interface SkeletonShape {
  names: readonly string[]
  /** Parent of each bone, or -1. Parents come first. */
  parent: ArrayLike<number>
  /** Offset from the parent in the zero pose, three numbers per bone. */
  offset: Float32Array
  /** Where the mesh was built around each bone: rotation and position in character space. */
  bindQ: Float32Array
  bindP: Float32Array
  /** Meters from hip to sole. Clips store hip movement as a fraction of this. */
  legs: number
  height: number
  sockets: readonly SocketDef[]
}

/** A place on the body to hang things. */
export interface SocketDef {
  name: string
  bone: number
  /** In the bone's own space, with every rotation at rest. */
  at: Vector3
  turn: Quaternion
  /** Halfway between these two instead of at `at`. It still turns with `bone`. */
  between?: readonly [SocketDef, SocketDef]
  /** What hangs here hangs straight down, however the bone turns. */
  upright?: boolean
}

/** Skeleton measurements of a person. */
export function humanShape(body: Body): SkeletonShape {
  const n = HUMAN_BONES.length
  const offset = new Float32Array(n * 3)
  const bindQ = new Float32Array(n * 4)
  const bindP = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    body.offsets[i].toArray(offset, i * 3)
    body.bind[i].toArray(bindQ, i * 4)
    body.joints[i].toArray(bindP, i * 3)
  }
  const k = body.k
  const sockets: SocketDef[] = []
  const X = new Vector3()
  const Y = new Vector3()
  const Z = new Vector3()
  for (const s of SIDES) {
    const x = sideSign(s)
    // A weapon's handle runs through the fist: its tip (+Y) leaves on the thumb side, its edge (-Z) leads with the knuckles.
    Z.set(-x, 0, 0)
    Y.set(0, 0, -1)
    X.crossVectors(Y, Z)
    sockets.push({
      name: s === 'left' ? 'handL' : 'handR',
      bone: B[`${s}Hand`],
      at: new Vector3(x * 0.077 * body.height * 0.58, -0.03 * k, 0.0),
      turn: new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(X.clone(), Y.clone(), Z.clone())),
    })
  }
  const back = body.torso(body.torsoY(0.6), 0, 0.055 * k)
  const hip = body.torso(body.torsoY(0.1), -1.9, 0.03 * k)
  const hipR = body.torso(body.torsoY(0.1), 1.9, 0.03 * k)
  const rel = (p: Vector3, bone: number) => p.clone().sub(body.joints[bone])
  sockets.push(
    // Slung across the back, handle up over the right shoulder.
    {
      name: 'back',
      bone: B.upperChest,
      at: rel(back, B.upperChest),
      turn: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI - 0.55),
    },
    // At the left hip, tip down and behind.
    {
      name: 'hip',
      bone: B.hips,
      at: rel(hip, B.hips),
      turn: new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(new Vector3(-1, 0, 0), new Vector3(0, -0.8, 0.6), new Vector3(0, 0.6, 0.8)),
      ),
    },
    // The same on the right, for the second of a pair. +X points away from the body on both.
    {
      name: 'hipR',
      bone: B.hips,
      at: rel(hipR, B.hips),
      turn: new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(new Vector3(1, 0, 0), new Vector3(0, -0.8, 0.6), new Vector3(0, -0.6, -0.8)),
      ),
    },
    { name: 'head', bone: B.head, at: new Vector3(0, body.headHeight * 0.87, 0.01 * k), turn: new Quaternion() },
    { name: 'mouth', bone: B.head, at: new Vector3(0, body.headHeight * 0.03, -body.headHeight * 0.4), turn: new Quaternion() },
    { name: 'eyes', bone: B.head, at: new Vector3(0, body.headHeight * 0.36, -body.headHeight * 0.36), turn: new Quaternion() },
    { name: 'footL', bone: B.leftFoot, at: new Vector3(0, -body.joints[B.leftFoot].y, -0.07 * k), turn: new Quaternion() },
    { name: 'footR', bone: B.rightFoot, at: new Vector3(0, -body.joints[B.rightFoot].y, -0.07 * k), turn: new Quaternion() },
    { name: 'chest', bone: B.upperChest, at: rel(body.torso(body.torsoY(0.7), Math.PI, 0.02 * k), B.upperChest), turn: new Quaternion() },
  )
  // For what takes both arms: a crate, a book, a scroll.
  const [left, right] = sockets
  sockets.push({ name: 'hands', bone: B.upperChest, at: new Vector3(), turn: new Quaternion(), between: [left, right] })
  // For what swings from a handle: a basket, a bucket, a lantern.
  sockets.push({ ...left, name: 'hangL', upright: true }, { ...right, name: 'hangR', upright: true })
  return {
    names: HUMAN_BONES,
    parent: PARENT,
    offset,
    bindQ,
    bindP,
    legs: body.joints[B.leftUpperLeg].y,
    height: body.height,
    sockets,
  }
}

export type SocketName =
  | 'handR'
  | 'handL'
  | 'hands'
  | 'hangR'
  | 'hangL'
  | 'back'
  | 'hip'
  | 'hipR'
  | 'head'
  | 'eyes'
  | 'mouth'
  | 'chest'
  | 'footL'
  | 'footR'
  | (string & {})

const tq = new Float32Array(4)
const tv = new Float32Array(3)

/**
 * One character's skeleton in motion. Set a pose, adjust it with IK, then
 * `write` the matrices that bend the mesh. Everything here is in character
 * space: feet at the origin, facing -Z.
 */
export class Rig {
  readonly shape: SkeletonShape
  /** Local rotation of each bone. */
  readonly local: Float32Array
  /** Rotation and position of each bone in character space. */
  readonly q: Float32Array
  readonly p: Float32Array
  /** Position of the root bone. */
  readonly root = new Vector3()
  /** Sixteen numbers per bone, for the mesh. */
  readonly matrices: Float32Array
  /** Put this in a `View`. Meshes and sockets hang from it. */
  readonly object = new Object3D()
  readonly sockets = new Map<string, Object3D>()
  readonly sheets: readonly Sheet[]
  /** Reshapes the whole body around the feet, for squash and stretch. */
  readonly squash = new Matrix4()
  /** Every bone that moves with a given one, itself included, parents first. */
  private readonly subtree: Int16Array[]
  private readonly held = new Map<Object3D, SocketDef>()

  constructor(shape: SkeletonShape, sheets: readonly Sheet[] = [], bones = shape.names.length) {
    this.shape = shape
    this.sheets = sheets
    const n = shape.names.length
    this.local = new Float32Array(n * 4)
    this.q = new Float32Array(n * 4)
    this.p = new Float32Array(n * 3)
    this.matrices = new Float32Array(bones * 16)
    for (let i = 0; i < bones; i++) for (const d of [0, 5, 10, 15]) this.matrices[i * 16 + d] = 1
    for (let i = 0; i < n; i++) this.local[i * 4 + 3] = 1
    this.root.fromArray(shape.offset, 0)
    this.subtree = Array.from({ length: n }, (_, b) => {
      const inside = new Set([b])
      for (let i = b + 1; i < n; i++) if (inside.has(shape.parent[i])) inside.add(i)
      return Int16Array.from(inside)
    })
    for (const s of shape.sockets) {
      const o = new Object3D()
      o.name = s.name
      o.matrixAutoUpdate = false
      this.sockets.set(s.name, o)
      this.held.set(o, s)
      this.object.add(o)
    }
    this.solve()
    this.write()
  }

  bone(name: string): number {
    const i = this.shape.names.indexOf(name)
    if (i < 0) throw new Error(`No bone "${name}". This skeleton has: ${this.shape.names.join(', ')}`)
    return i
  }

  /** Hang an object from the body. A held weapon has its grip at the origin, its tip along +Y, and its edge toward -Z. */
  attach(object: Object3D, socket: SocketName): () => void {
    const s = this.sockets.get(socket)
    if (!s) throw new Error(`No socket "${socket}". This body has: ${[...this.sockets.keys()].join(', ')}`)
    s.add(object)
    return () => {
      if (object.parent === s) s.remove(object)
    }
  }

  /** Load a human pose into the local rotations. */
  setPose(pose: Pose) {
    const { local, shape } = this
    for (let i = 0; i < BODY_BONES * 4; i++) local[i] = pose[i]
    curl(local, 25, pose, HAND_L, -1)
    curl(local, 40, pose, HAND_R, 1)
    const o = shape.offset
    this.root.set(o[0] + pose[HIPS] * shape.legs, o[1] + pose[HIPS + 1] * shape.legs, o[2] + pose[HIPS + 2] * shape.legs)
  }

  /** Work out where every bone is from the local rotations. */
  solve() {
    const { parent, offset } = this.shape
    const { local, q, p, root } = this
    for (let i = 0; i < parent.length; i++) {
      const a = parent[i]
      if (a < 0) {
        for (let k = 0; k < 4; k++) q[i * 4 + k] = local[i * 4 + k]
        p[i * 3] = root.x
        p[i * 3 + 1] = root.y
        p[i * 3 + 2] = root.z
        continue
      }
      qMul(q, i * 4, q, a * 4, local, i * 4)
      qRotV(tv, 0, q, a * 4, offset, i * 3)
      p[i * 3] = p[a * 3] + tv[0]
      p[i * 3 + 1] = p[a * 3 + 1] + tv[1]
      p[i * 3 + 2] = p[a * 3 + 2] + tv[2]
    }
  }

  /** Recompute a bone and everything below it, after changing its local rotation. */
  solveFrom(bone: number) {
    const { parent, offset } = this.shape
    const { local, q, p } = this
    for (const i of this.subtree[bone]) {
      const a = parent[i]
      if (a < 0) continue
      qMul(q, i * 4, q, a * 4, local, i * 4)
      qRotV(tv, 0, q, a * 4, offset, i * 3)
      p[i * 3] = p[a * 3] + tv[0]
      p[i * 3 + 1] = p[a * 3 + 1] + tv[1]
      p[i * 3 + 2] = p[a * 3 + 2] + tv[2]
    }
  }

  /** Turn a bone to a rotation in character space, carrying everything attached to it. */
  setRotation(bone: number, g: ArrayLike<number>, at = 0) {
    const a = this.shape.parent[bone]
    tq[0] = g[at]
    tq[1] = g[at + 1]
    tq[2] = g[at + 2]
    tq[3] = g[at + 3]
    if (a < 0) for (let k = 0; k < 4; k++) this.local[bone * 4 + k] = this.q[bone * 4 + k] = tq[k]
    else qInvMul(this.local, bone * 4, this.q, a * 4, tq, 0)
    this.solveFrom(bone)
  }

  /** Slide the whole body. */
  shift(x: number, y: number, z: number) {
    this.root.x += x
    this.root.y += y
    this.root.z += z
    const { p } = this
    for (let i = 0; i < p.length; i += 3) {
      p[i] += x
      p[i + 1] += y
      p[i + 2] += z
    }
  }

  position(bone: number, out = new Vector3()) {
    return out.fromArray(this.p, bone * 3)
  }
  rotation(bone: number, out = new Quaternion()) {
    return out.fromArray(this.q, bone * 4)
  }
  /** A point fixed to a bone, given in the bone's own space. */
  point(bone: number, at: Vector3, out = new Vector3()) {
    qRot(tv, 0, this.q, bone * 4, at.x, at.y, at.z)
    return out.set(this.p[bone * 3] + tv[0], this.p[bone * 3 + 1] + tv[1], this.p[bone * 3 + 2] + tv[2])
  }
  /** Where a character-space point is in a bone's own space. */
  toBone(bone: number, at: Vector3, out = new Vector3()) {
    qUnrot(tv, 0, this.q, bone * 4, at.x - this.p[bone * 3], at.y - this.p[bone * 3 + 1], at.z - this.p[bone * 3 + 2])
    return out.set(tv[0], tv[1], tv[2])
  }

  /** Fill in the mesh's matrices and move the sockets. */
  write() {
    const { bindQ, bindP, parent } = this.shape
    const { q, p, matrices } = this
    for (let i = 0; i < parent.length; i++) {
      // Rotation from the pose the mesh was built in to the pose it has now: q * inverse(bind).
      tq[0] = -bindQ[i * 4]
      tq[1] = -bindQ[i * 4 + 1]
      tq[2] = -bindQ[i * 4 + 2]
      tq[3] = bindQ[i * 4 + 3]
      qMul(tq, 0, q, i * 4, tq, 0)
      writeMatrix(matrices, i * 16, tq, 0, p, i * 3, bindP, i * 3)
    }
    this.object.matrixWorldNeedsUpdate = true
    for (const [o, s] of this.held) {
      if (o.children.length === 0) continue
      this.spot(s, v)
      this.turnOf(s, r)
      o.matrix.compose(v, r, ONE).premultiply(this.squash)
      o.matrixWorldNeedsUpdate = true
    }
  }

  /** Apply `squash` to the finished matrices. Call it after everything that writes them. */
  deform() {
    const e = this.squash.elements
    if (e[0] === 1 && e[5] === 1 && e[10] === 1 && e[1] === 0 && e[4] === 0 && e[12] === 0 && e[13] === 0) return
    const m = this.matrices
    for (let i = 0; i < m.length; i += 16)
      for (let c = 0; c < 16; c += 4) {
        const x = m[i + c]
        const y = m[i + c + 1]
        const z = m[i + c + 2]
        const w = m[i + c + 3]
        m[i + c] = e[0] * x + e[4] * y + e[8] * z + e[12] * w
        m[i + c + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] * w
        m[i + c + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] * w
      }
  }

  /** Its bones, for `pinOn`. The strips of cloth and hair after them are left out. */
  skinned() {
    return { bones: this.shape.names.length, matrix: (b: number, out: Matrix4) => out.fromArray(this.matrices, b * 16) }
  }

  /** Where a socket is, in character space. */
  socketAt(name: SocketName, position: Vector3, rotation?: Quaternion) {
    const s = this.shape.sockets.find((x) => x.name === name)
    if (!s) throw new Error(`No socket "${name}". This body has: ${[...this.sockets.keys()].join(', ')}`)
    this.spot(s, position)
    if (rotation) this.turnOf(s, rotation)
  }
  private turnOf(s: SocketDef, out: Quaternion) {
    return s.upright ? out.identity() : this.rotation(s.bone, out).multiply(s.turn)
  }
  private spot(s: SocketDef, out: Vector3) {
    if (!s.between) return this.point(s.bone, s.at, out)
    const [a, b] = s.between
    this.point(b.bone, b.at, w)
    this.point(a.bone, a.at, out)
    return out.add(w).multiplyScalar(0.5)
  }
}
const v = new Vector3()
const w = new Vector3()
const r = new Quaternion()
const ONE = new Vector3(1, 1, 1)

/** Matrix that rotates about the point `b[bi]` and moves it to `p[pi]`. */
export function writeMatrix(
  m: Float32Array,
  i: number,
  q: ArrayLike<number>,
  qi: number,
  p: ArrayLike<number>,
  pi: number,
  b: ArrayLike<number>,
  bi: number,
) {
  const bx = b[bi]
  const by = b[bi + 1]
  const bz = b[bi + 2]
  const x = q[qi]
  const y = q[qi + 1]
  const z = q[qi + 2]
  const w = q[qi + 3]
  const m0 = 1 - 2 * (y * y + z * z)
  const m1 = 2 * (x * y + w * z)
  const m2 = 2 * (x * z - w * y)
  const m4 = 2 * (x * y - w * z)
  const m5 = 1 - 2 * (x * x + z * z)
  const m6 = 2 * (y * z + w * x)
  const m8 = 2 * (x * z + w * y)
  const m9 = 2 * (y * z - w * x)
  const m10 = 1 - 2 * (x * x + y * y)
  m[i] = m0
  m[i + 1] = m1
  m[i + 2] = m2
  m[i + 3] = 0
  m[i + 4] = m4
  m[i + 5] = m5
  m[i + 6] = m6
  m[i + 7] = 0
  m[i + 8] = m8
  m[i + 9] = m9
  m[i + 10] = m10
  m[i + 11] = 0
  m[i + 12] = p[pi] - (m0 * bx + m4 * by + m8 * bz)
  m[i + 13] = p[pi + 1] - (m1 * bx + m5 * by + m9 * bz)
  m[i + 14] = p[pi + 2] - (m2 * bx + m6 * by + m10 * bz)
  m[i + 15] = 1
}

const D = Math.PI / 180
/** Spread of each finger at spread 1, in degrees toward the thumb. */
export const FAN = [0, 9, 2, -6, -14]

/** Turn finger curls into rotations. `side` is 1 for the right hand. */
function curl(local: Float32Array, first: number, pose: ArrayLike<number>, at: number, side: number) {
  const spread = pose[at + 5]
  for (let f = 0; f < 5; f++) {
    const c = pose[at + f]
    const b = (first + f * 3) * 4
    if (f === 0) {
      // The thumb folds across the palm rather than into it.
      const ax = 0.42
      const ay = -0.62 * side
      const az = -0.66 * side
      const turn = (deg: number, i: number) => {
        const s = Math.sin((deg * D) / 2)
        local[i] = ax * s
        local[i + 1] = ay * s
        local[i + 2] = az * s
        local[i + 3] = Math.cos((deg * D) / 2)
      }
      turn(c * 34 - spread * 14, b)
      turn(c * 34, b + 4)
      turn(c * 52, b + 8)
      continue
    }
    const bend = [78, 96, 58]
    const fan = FAN[f] * spread * (1 - Math.min(1, Math.max(0, c))) * D * side
    for (let j = 0; j < 3; j++) {
      const a = (-side * c * bend[j] * D) / 2
      const s = Math.sin(a)
      const w = Math.cos(a)
      if (j === 0) {
        // Fan about Y, then bend about Z.
        const fs = Math.sin(fan / 2)
        const fw = Math.cos(fan / 2)
        local[b] = fs * s
        local[b + 1] = fs * w
        local[b + 2] = fw * s
        local[b + 3] = fw * w
      } else {
        local[b + j * 4] = 0
        local[b + j * 4 + 1] = 0
        local[b + j * 4 + 2] = s
        local[b + j * 4 + 3] = w
      }
    }
  }
}
