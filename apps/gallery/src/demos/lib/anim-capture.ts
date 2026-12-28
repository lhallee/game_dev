/** What the page about motion capture shows: a recording to begin with, its bare skeleton, and the marks that feet leave. */
import { B, type Clip, clip, commonName, type Recording, Rig, writeBvh } from '@gf/anim'
import { Clip as Motion } from '@gf/anim/clip/clip'
import { BALL, REFERENCE } from '@gf/anim/clip/posing'
import { Body } from '@gf/anim/model/body'
import { blendPose, HIPS, PLANT, restPose } from '@gf/anim/rig/pose'
import { humanShape } from '@gf/anim/rig/skeleton'
import { DEG, simplex2, smoothstep } from '@gf/core'
import * as THREE from 'three/webgpu'

/** Which of our clips play one after another, from when, and how many seconds one takes to turn into the next. */
const SCRIPT = [
  { act: clip('walk'), from: 0, fade: 1e-3 },
  { act: clip('dance'), from: 2.35, fade: 0.5 },
  { act: clip('bow'), from: 5.7, fade: 0.45 },
]
const SECONDS = 7.9
/** Meters per second that the walk is made for. */
const PACE = 1.4

/** The performance of an actor who isn't there: walks in, dances, and bows. */
function performance(tremble: number): Clip {
  const other = restPose()
  const q = new THREE.Quaternion()
  const shake = new THREE.Quaternion()
  const e = new THREE.Euler()
  const strength = (i: number, time: number) => smoothstep(SCRIPT[i].from, SCRIPT[i].from + SCRIPT[i].fade, time)
  return new Motion({
    name: 'performance',
    length: SECONDS,
    rate: 60,
    exact: true,
    pose(time, out) {
      SCRIPT[0].act.sample(time, out)
      SCRIPT.forEach(({ act, from }, i) => {
        if (i > 0 && time > from) blendPose(out, out, act.sample(time - from, other), strength(i, time))
      })
      // Cheap trackers never hold still.
      const wobble = (k: number) => (simplex2(time * 9, k * 7.7, 5) + 0.5 * simplex2(time * 19, k * 7.7, 9)) * tremble
      for (let i = 0; i < HIPS; i += 4) {
        shake.setFromEuler(e.set(wobble(i) * DEG, wobble(i + 1) * DEG, wobble(i + 2) * DEG))
        q.fromArray(out, i).multiply(shake).toArray(out, i)
      }
      for (let i = 0; i < 3; i++) out[HIPS + i] += wobble(200 + i) * 0.004
    },
    travel(time, out) {
      // The walk comes to a stop while the dance begins.
      const { from, fade } = SCRIPT[1]
      const t = Math.min(1, Math.max(0, (time - from) / fade))
      out[2] = PACE * (Math.min(time, from) + fade * (t - t ** 3 + t ** 4 / 2))
    },
  })
}

/**
 * A BVH file such as a studio might send: a tall person, bones with names of
 * their own, Z up, centimeters, and a tracker that trembles.
 */
export const sampleFile = () =>
  writeBvh(performance(1.15), {
    body: new Body({ height: 1.93, age: 34, figure: 0.15 }),
    names: (bone) => `Actor:${commonName(bone)}`,
    up: 'z',
    rate: 60,
  })

const LEFT = new THREE.Color('#58d6ff').multiplyScalar(2.6)
const RIGHT = new THREE.Color('#ffa24d').multiplyScalar(2.6)
const MIDDLE = new THREE.Color('#f4f0ff').multiplyScalar(1.9)
const HEAD = new THREE.Color('#aeb4d6').multiplyScalar(0.55)
const Y = new THREE.Vector3(0, 1, 0)

/** A recording as it is: joints, and the lines between them. */
export class Bones {
  readonly object = new THREE.Group()
  private readonly recording: Recording
  private readonly bones: THREE.InstancedMesh
  private readonly joints: THREE.InstancedMesh
  private readonly points: THREE.Vector3[] = []
  private readonly head: [number, number] | null

  constructor(recording: Recording) {
    this.recording = recording
    const { take, lines, match } = recording
    const material = new THREE.MeshBasicNodeMaterial()
    const make = (g: THREE.BufferGeometry, n: number) => {
      const mesh = new THREE.InstancedMesh(g, material, n)
      mesh.castShadow = true
      mesh.frustumCulled = false
      this.object.add(mesh)
      return mesh
    }
    this.bones = make(new THREE.CylinderGeometry(0.4, 1, 1, 10), lines.length)
    // One more for the head, which would only be a line.
    this.joints = make(new THREE.SphereGeometry(1, 20, 14), take.joints.length + 1)
    this.head = lines.find(([a, b]) => a === match.head && b >= take.joints.length) ?? null
    // Left and right each have a color, as in most programs for this.
    const limbs = (['left', 'right'] as const).map((s) => new Set([match[s].shoulder, match[s].upperArm, match[s].upperLeg]))
    const colorOf = (joint: number) => {
      for (let j = joint; j >= 0; j = take.joints[j].parent) {
        if (limbs[0].has(j)) return LEFT
        if (limbs[1].has(j)) return RIGHT
      }
      return MIDDLE
    }
    lines.forEach(([a, b], i) => void this.bones.setColorAt(i, colorOf(b < take.joints.length ? b : a)))
    take.joints.forEach((_, j) => void this.joints.setColorAt(j, colorOf(j)))
    this.joints.setColorAt(take.joints.length, HEAD)
  }

  show(time: number) {
    const { bones, joints, points } = this
    const { lines, take } = this.recording
    this.recording.joints(time, points)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const size = new THREE.Vector3()
    const thick = new Float32Array(take.joints.length)
    lines.forEach(([a, b], i) => {
      const long = v.subVectors(points[b], points[a]).length()
      const wide = Math.min(0.02, 0.004 + long * 0.052)
      thick[a] = Math.max(thick[a], wide * 1.5)
      if (b < take.joints.length) thick[b] = Math.max(thick[b], wide * 1.25)
      q.setFromUnitVectors(Y, long > 1e-6 ? v.divideScalar(long) : Y)
      const middle = points[a].clone().addScaledVector(v, long / 2)
      bones.setMatrixAt(i, m.compose(middle, q, size.set(wide, Math.max(1e-4, long), wide)))
    })
    take.joints.forEach((_, j) => {
      joints.setMatrixAt(j, m.compose(points[j], q.identity(), size.setScalar(thick[j])))
    })
    if (this.head) {
      const [a, b] = this.head.map((i) => points[i])
      const long = v.subVectors(b, a).length()
      q.setFromUnitVectors(Y, v.divideScalar(Math.max(1e-6, long)))
      const middle = a.clone().addScaledVector(v, long * 0.58)
      joints.setMatrixAt(take.joints.length, m.compose(middle, q, size.set(long * 0.36, long * 0.46, long * 0.4)))
    } else joints.setMatrixAt(take.joints.length, m.makeScale(0, 0, 0))
    bones.instanceMatrix.needsUpdate = joints.instanceMatrix.needsUpdate = true
  }
  dispose() {
    this.object.removeFromParent()
    for (const m of [this.bones, this.joints]) {
      m.geometry.dispose()
      m.dispose()
    }
  }
}

const STILL = new THREE.Color('#5ff5df').multiplyScalar(1.5)
const SLID = new THREE.Color('#ff3b2f').multiplyScalar(2.4)
const MOST = 1200

/** Marks on the floor: a dot where a foot stands, and a red streak where it slides while it should be standing. */
export class Prints {
  readonly object: THREE.InstancedMesh
  private count = 0
  private readonly at = [new THREE.Vector3(), new THREE.Vector3()]
  private readonly down = [false, false]

  constructor() {
    this.object = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 20), new THREE.MeshBasicNodeMaterial(), MOST)
    this.object.frustumCulled = false
    this.clear()
  }
  clear() {
    this.count = this.object.count = 0
    this.down.fill(false)
  }
  /** Tell where a foot is, and whether it stands. Call it every frame. */
  step(foot: number, to: THREE.Vector3, stands: boolean) {
    const from = this.at[foot]
    if (stands && !this.down[foot]) {
      from.copy(to)
      this.mark(from, to, 0.055, STILL)
    } else if (stands && Math.hypot(to.x - from.x, to.z - from.z) > 0.012) {
      this.mark(from, to, 0.034, SLID)
      from.copy(to)
    }
    this.down[foot] = stands
  }
  private mark(a: THREE.Vector3, b: THREE.Vector3, wide: number, color: THREE.Color) {
    if (this.count >= MOST) return
    const { object } = this
    const long = Math.hypot(b.x - a.x, b.z - a.z)
    const turn = new THREE.Quaternion().setFromAxisAngle(Y, Math.atan2(b.x - a.x, b.z - a.z))
    // Streaks lie on top of dots, so that neither flickers.
    const high = color === SLID ? 0.006 : 0.004
    const middle = new THREE.Vector3((a.x + b.x) / 2, high / 2, (a.z + b.z) / 2)
    object.setMatrixAt(this.count, new THREE.Matrix4().compose(middle, turn, new THREE.Vector3(wide, high, wide + long)))
    object.setColorAt(this.count, color)
    this.count++
    object.count = this.count
    object.instanceMatrix.needsUpdate = true
    if (object.instanceColor) object.instanceColor.needsUpdate = true
  }
}

/** Whether a foot stands at a time, by the cleaned-up version of a clip. */
export const stands = (clean: Clip, time: number, foot: number, pose = restPose()) => clean.sample(time, pose)[PLANT + foot] > 0.5

/** How far a foot gets from where it came down while it should be standing: meters for each step, on average. */
export function slip(of: Clip, clean: Clip): number {
  const rig = new Rig(humanShape(REFERENCE))
  const pose = restPose()
  const other = restPose()
  const at = new THREE.Vector3()
  const landed = [new THREE.Vector3(), new THREE.Vector3()]
  const down = [false, false]
  const off = [0, 0]
  let sum = 0
  let steps = 0
  for (let time = 0; time < of.length; time += 1 / 60) {
    rig.setPose(of.sample(time, pose))
    rig.solve()
    const [right, , ahead, turn] = of.travelAt(time)
    for (const [k, foot] of [B.leftFoot, B.rightFoot].entries()) {
      rig.point(foot, BALL, at).applyAxisAngle(Y, turn)
      at.x += right
      at.z -= ahead
      const now = stands(clean, time, k, other)
      if (now && !down[k]) {
        landed[k].copy(at)
        off[k] = 0
        steps++
      }
      if (now) {
        const far = Math.hypot(at.x - landed[k].x, at.z - landed[k].z)
        sum += Math.max(0, far - off[k])
        off[k] = Math.max(off[k], far)
      }
      down[k] = now
    }
  }
  return sum / Math.max(1, steps)
}
