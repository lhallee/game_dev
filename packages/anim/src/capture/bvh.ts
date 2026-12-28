import { hypot } from '@gf/core'
import { Euler, Quaternion, Vector3 } from 'three'
import { BODY_BONES, HUMAN_BONES, type HumanBone, PARENT } from '../bones.ts'
import type { Clip } from '../clip/clip.ts'
import { REFERENCE } from '../clip/posing.ts'
import type { Body } from '../model/body.ts'
import { restPose } from '../rig/pose.ts'
import { type Arr, qAxis, qLerp, qMul, qRot } from '../rig/quat.ts'
import { humanShape, Rig } from '../rig/skeleton.ts'

/** One joint of a recorded skeleton. */
export interface TakeJoint {
  name: string
  /** Index of the joint it hangs from, or -1. Parents come first. */
  parent: number
  /** Where it is from its parent when nothing is turned, in the file's units. */
  offset: Vector3
  /** Where its bone ends, for joints that nothing hangs from. */
  tip: Vector3 | null
}

/** A recording as it was made: somebody's skeleton, and how each joint turned in every frame. In the file's own units and axes. */
export class Take {
  readonly joints: readonly TakeJoint[]
  /** Frames per second. */
  readonly rate: number
  readonly count: number
  /** Rotation of each joint relative to its parent: four numbers per joint, frame after frame. */
  readonly turns: Float32Array
  /** Place of each joint relative to its parent: three numbers per joint, frame after frame. */
  readonly places: Float32Array

  constructor(joints: readonly TakeJoint[], rate: number, turns: Float32Array, places: Float32Array) {
    this.joints = joints
    this.rate = rate
    this.turns = turns
    this.places = places
    this.count = turns.length / (joints.length * 4)
  }
  get seconds() {
    return Math.max(1, this.count - 1) / this.rate
  }

  /** How every joint is turned and where it is at a frame, which may lie between two. Without a frame, with nothing turned. */
  solve(frame: number | null, q: Arr, p: Arr) {
    const { joints, turns, places } = this
    const n = joints.length
    const f = frame === null ? 0 : Math.min(Math.max(frame, 0), this.count - 1)
    const a = Math.floor(f)
    const b = Math.min(this.count - 1, a + 1)
    const t = f - a
    for (let j = 0; j < n; j++) {
      const { parent, offset } = joints[j]
      if (frame === null) {
        tq[0] = tq[1] = tq[2] = 0
        tq[3] = 1
        offset.toArray(tv)
      } else {
        qLerp(tq, 0, turns, (a * n + j) * 4, turns, (b * n + j) * 4, t)
        for (let k = 0; k < 3; k++) {
          const x = places[(a * n + j) * 3 + k]
          tv[k] = x + (places[(b * n + j) * 3 + k] - x) * t
        }
      }
      if (parent < 0) {
        for (let k = 0; k < 4; k++) q[j * 4 + k] = tq[k]
        for (let k = 0; k < 3; k++) p[j * 3 + k] = tv[k]
        continue
      }
      qRot(tw, 0, q, parent * 4, tv[0], tv[1], tv[2])
      for (let k = 0; k < 3; k++) p[j * 3 + k] = p[parent * 3 + k] + tw[k]
      qMul(q, j * 4, q, parent * 4, tq, 0)
    }
  }
}
const tq = new Float64Array(4)
const tv = [0, 0, 0]
const tw = new Float64Array(3)

const CHANNELS: Record<string, number> = { xposition: 0, yposition: 1, zposition: 2, xrotation: 3, yrotation: 4, zrotation: 5 }

/** Read the text of a BVH file. */
export function parseBvh(text: string): Take {
  if (/^\uFEFF?\s*</.test(text))
    throw new Error(
      'This is a web page, not a BVH file, so the address is probably wrong. What is in a game\'s folder "public/assets" is found at "assets/...".',
    )
  if (!/^\uFEFF?\s*HIERARCHY\b/i.test(text)) throw new Error('This is not a BVH file: those begin with the word HIERARCHY.')
  const split = /^[ \t]*MOTION\b/im.exec(text)
  if (!split)
    throw new Error('This BVH file has a skeleton but no MOTION section. It may have been cut short: export or download it again.')

  // --- the skeleton ---
  const joints: TakeJoint[] = []
  /** What each number of a frame is for. */
  const joint: number[] = []
  const kind: number[] = []
  const open: number[] = []
  let ending = false
  text
    .slice(0, split.index)
    .split(/\r\n|\r|\n/)
    .forEach((raw, i) => {
      const line = raw.trim()
      const word = (/^[a-z]+|^[{}]/i.exec(line)?.[0] ?? '').toUpperCase()
      const rest = line
        .slice(word.length)
        .replace(/\{\s*$/, '')
        .trim()
      const wrong = (what: string) => new Error(`BVH line ${i + 1}: ${what}, but it says "${line}".`)
      const numbers = () => rest.split(/\s+/).map(Number)
      if (word === 'ROOT' || word === 'JOINT') {
        open.push(joints.length)
        joints.push({ name: rest || `joint-${joints.length}`, parent: open[open.length - 2] ?? -1, offset: new Vector3(), tip: null })
      } else if (word === 'END') ending = true
      else if (word === 'OFFSET') {
        const [x, y, z] = numbers()
        const at = joints[open[open.length - 1]]
        if (!at || !Number.isFinite(x + y + z)) throw wrong('OFFSET needs three numbers inside a joint')
        if (ending) at.tip = new Vector3(x, y, z)
        else at.offset.set(x, y, z)
      } else if (word === 'CHANNELS') {
        const [n, ...names] = rest.split(/\s+/)
        if (!open.length || names.length < Number(n)) throw wrong(`CHANNELS promises ${n} names inside a joint`)
        for (const c of names.slice(0, Number(n))) {
          joint.push(open[open.length - 1])
          kind.push(CHANNELS[c.toLowerCase()] ?? -1)
        }
      } else if (word === '}')
        for (const c of line) {
          if (c !== '}') continue
          if (ending) ending = false
          else open.pop()
        }
    })
  if (!joints.length || !kind.length) throw new Error('This BVH file has no joints that move.')

  // --- the frames ---
  const head = /Frames\s*:?\s*(\d+)[\s\S]*?Frame\s*Time\s*:?\s*([\d.eE+-]+)/i.exec(text.slice(split.index, split.index + 400))
  if (!head) throw new Error('The MOTION section of this BVH file should start with "Frames:" and "Frame Time:".')
  let i = split.index + head.index + head[0].length
  const width = kind.length
  const count = Math.min(Number(head[1]), Math.ceil((text.length - i) / (width * 2)))
  const n = joints.length
  const turns = new Float32Array(count * n * 4)
  const places = new Float32Array(count * n * 3)
  const row = new Float64Array(width)
  /** Joints whose position channels come on top of the offset. Most programs write positions that already include it. */
  let onTop: boolean[] | null = null
  let done = 0
  for (; done < count; done++) {
    let c = 0
    for (; c < width; c++) {
      while (i < text.length && text.charCodeAt(i) <= 32) i++
      if (i >= text.length) break
      const from = i
      while (i < text.length && text.charCodeAt(i) > 32) i++
      const v = Number(text.slice(from, i))
      // A hole in the data keeps what was there before.
      if (Number.isFinite(v)) row[c] = v
    }
    if (c < width) break
    if (!onTop) {
      onTop = joints.map(({ offset }, j) => {
        tv.fill(0)
        for (c = 0; c < width; c++) if (joint[c] === j && kind[c] >= 0 && kind[c] < 3) tv[kind[c]] = row[c]
        return hypot(tv[0] - offset.x, tv[1] - offset.y, tv[2] - offset.z) > hypot(tv[0], tv[1], tv[2])
      })
    }
    for (let j = 0; j < n; j++) {
      joints[j].offset.toArray(places, (done * n + j) * 3)
      turns[(done * n + j) * 4 + 3] = 1
    }
    for (c = 0; c < width; c++) {
      const at = done * n + joint[c]
      if (kind[c] < 0) continue
      if (kind[c] < 3) places[at * 3 + kind[c]] = row[c] + (onTop[joint[c]] ? joints[joint[c]].offset.getComponent(kind[c]) : 0)
      else {
        const axis = kind[c] - 3
        qAxis(tq, 0, axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0, (row[c] * Math.PI) / 180)
        qMul(turns, at * 4, turns, at * 4, tq, 0)
      }
    }
  }
  if (!done)
    throw new Error(`This BVH file holds no complete frame: its skeleton needs ${width} numbers for each. It may have been cut short.`)
  const step = Number(head[2])
  return new Take(joints, step > 0 ? 1 / step : 30, turns.subarray(0, done * n * 4), places.subarray(0, done * n * 3))
}

const FINGER = { Thumb: 'Thumb', Index: 'Index', Middle: 'Middle', Ring: 'Ring', Little: 'Pinky' } as const
const PART: Record<string, string> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine1',
  upperChest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  Shoulder: 'Shoulder',
  UpperArm: 'Arm',
  LowerArm: 'ForeArm',
  Hand: 'Hand',
  UpperLeg: 'UpLeg',
  LowerLeg: 'Leg',
  Foot: 'Foot',
  Toes: 'ToeBase',
}
/** What Mixamo, MotionBuilder, and most libraries of recordings call a bone. */
export function commonName(bone: HumanBone): string {
  const side = /^(left|right)(.*)$/.exec(bone)
  if (!side) return PART[bone] ?? bone
  const s = side[1] === 'left' ? 'Left' : 'Right'
  const finger = /^(Thumb|Index|Middle|Ring|Little)(.*)$/.exec(side[2])
  if (!finger) return s + (PART[side[2]] ?? side[2])
  const joint = finger[1] === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']
  return `${s}Hand${FINGER[finger[1] as keyof typeof FINGER]}${joint.indexOf(finger[2]) + 1}`
}

export interface BvhOptions {
  /** Whose body to write it for. Default: the 1.7 m adult that clips are made on. */
  body?: Body
  /** What to call the bones. Default: the names that Mixamo and MotionBuilder use. */
  names?: (bone: HumanBone) => string
  /** How each bone is turned from our T-pose in the pose that the file starts from. Default: not at all. */
  rest?: (bone: HumanBone) => Quaternion
  /** Units in a meter. Default 100: centimeters. */
  scale?: number
  up?: 'y' | 'z'
  /** Frames per second. Default 30. */
  rate?: number
  /** Default: the whole clip, once. */
  seconds?: number
  fingers?: boolean
}

/** Write one of our clips as a BVH file, to look at or change in Blender and other programs. `loadBvh` reads it back. */
export function writeBvh(clip: Clip, o: BvhOptions = {}): string {
  const { body = REFERENCE, names = commonName, scale = 100, up = 'y', rate = 30, fingers = true } = o
  const rig = new Rig(humanShape(body))
  const rest = HUMAN_BONES.map((b) => o.rest?.(b) ?? new Quaternion())
  // Files face +Z with Y up, or -Y with Z up.
  const axes = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI)
  if (up === 'z') axes.premultiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2))
  const back = axes.clone().invert()
  const written = HUMAN_BONES.map((name, i) => ({ name, i })).filter(({ name, i }) => !/Eye|jaw/.test(name) && (fingers || i < BODY_BONES))
  const child = (i: number) => written.filter((b) => PARENT[b.i] === i)
  const place = (v: Vector3) => {
    v.applyQuaternion(axes).multiplyScalar(scale)
    return `${tidy(v.x)} ${tidy(v.y)} ${tidy(v.z)}`
  }
  const out: string[] = ['HIERARCHY']
  const order: number[] = []
  const describe = (i: number, depth: number) => {
    const tab = '\t'.repeat(depth)
    order.push(i)
    const v = new Vector3().fromArray(rig.shape.offset, i * 3)
    const root = depth === 0
    const tip = tipOf(body, HUMAN_BONES[i], v).applyQuaternion(rest[i])
    if (!root) v.applyQuaternion(rest[PARENT[i]])
    out.push(`${tab}${root ? 'ROOT' : 'JOINT'} ${names(HUMAN_BONES[i])}`, `${tab}{`, `${tab}\tOFFSET ${root ? '0 0 0' : place(v)}`)
    out.push(`${tab}\tCHANNELS ${root ? '6 Xposition Yposition Zposition' : '3'} Zrotation Xrotation Yrotation`)
    const below = child(i)
    for (const b of below) describe(b.i, depth + 1)
    if (!below.length) out.push(`${tab}\tEnd Site`, `${tab}\t{`, `${tab}\t\tOFFSET ${place(tip)}`, `${tab}\t}`)
    out.push(`${tab}}`)
  }
  describe(0, 0)
  const seconds = o.seconds ?? clip.length
  const count = Math.max(2, Math.round(seconds * rate) + 1)
  out.push('MOTION', `Frames: ${count}`, `Frame Time: ${(1 / rate).toFixed(6)}`)
  const pose = restPose()
  const undo = rest.map((r) => r.clone().invert())
  const q = new Quaternion()
  const e = new Euler()
  const v = new Vector3()
  const moved = new Vector3()
  const turned = new Quaternion()
  const Y = new Vector3(0, 1, 0)
  for (let f = 0; f < count; f++) {
    const time = f / rate
    rig.setPose(clip.sample(time, pose))
    const [right, rise, forward, turn] = clip.travelAt(time)
    turned.setFromAxisAngle(Y, turn)
    v.copy(rig.root)
      .applyQuaternion(turned)
      .add(moved.set(right, rise, -forward))
    const line = [place(v)]
    for (const i of order) {
      q.fromArray(rig.local, i * 4).multiply(undo[i])
      q.premultiply(i === 0 ? turned : rest[PARENT[i]])
      q.premultiply(axes).multiply(back)
      e.setFromQuaternion(q, 'ZXY')
      line.push(`${tidy((e.z * 180) / Math.PI)} ${tidy((e.x * 180) / Math.PI)} ${tidy((e.y * 180) / Math.PI)}`)
    }
    out.push(line.join(' '))
  }
  return `${out.join('\n')}\n`
}
const tidy = (v: number) => {
  const s = v.toFixed(4).replace(/\.?0+$/, '')
  return s === '-0' ? '0' : s
}

/** Where the last bone of a limb ends. */
function tipOf(body: Body, bone: HumanBone, offset: Vector3): Vector3 {
  if (bone === 'head') return new Vector3(0, body.headHeight * 0.87, 0)
  if (bone.endsWith('Toes')) return new Vector3(0, 0, -0.03 * body.k)
  if (bone.endsWith('Hand')) return new Vector3(Math.sign(offset.x) * 0.1 * body.k, 0, 0)
  return offset.clone().multiplyScalar(0.8)
}
