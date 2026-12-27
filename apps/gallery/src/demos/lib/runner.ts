/**
 * A stand-in person posed by a few rules per movement mode: no skeleton and no
 * clips. Pages about movement and cameras use it. Real characters come from
 * `@gf/anim`.
 */
import { angleDelta, clamp, damp, lerp, smoothstep } from '@gf/core'
import type { MotorData, MoveEvent, MoveStateData } from '@gf/movement'
import { SurfaceMaterial } from '@gf/render'
import { attribute, mix, smoothstep as smoothNode, vec3 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { color } from './props.ts'

const HIP = 0.93
const THIGH = 0.45
const SHIN = 0.45
const ARM = 0.28
const FOREARM = 0.26

/**
 * One pose, as plain numbers so that poses blend. Feet are relative to the
 * hips at rest, so y = -0.93 stands on the ground. Hands are relative to the
 * chest. Forward is -Z.
 */
const REST = {
  /** Hips up or down, and the whole body leaning forward and to its left. */
  hip: 0,
  pitch: 0,
  roll: 0,
  /** The spine alone: bent forward, and twisted left. */
  bend: 0.05,
  twist: 0,
  nod: 0,
  lx: -0.1,
  ly: -HIP,
  lz: 0.03,
  rx: 0.1,
  ry: -HIP,
  rz: -0.05,
  /** Toes up. */
  lt: 0,
  rt: 0,
  hlx: -0.27,
  hly: -0.5,
  hlz: -0.06,
  hrx: 0.27,
  hry: -0.5,
  hrz: -0.06,
}
type Pose = typeof REST
const KEYS = Object.keys(REST) as (keyof Pose)[]
/** Curled up, for flips and rolls. */
const CURLED: Pose = {
  ...REST,
  ...{ bend: 0.85, nod: 0.3, ly: -0.42, lz: -0.28, ry: -0.44, rz: -0.24 },
  ...{ hly: -0.36, hlz: -0.32, hry: -0.36, hrz: -0.32 },
}

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const DOWN = v(0, -1, 0)
const UP = v(0, 1, 0)
const RIGHT = v(1, 0, 0)

/** A tapered limb hanging from its origin. */
function limb(r0: number, r1: number, length: number, flat = 1) {
  const points: THREE.Vector2[] = []
  for (let i = 0; i <= 6; i++)
    points.push(new THREE.Vector2(Math.sin((i / 6) * Math.PI * 0.5) * r0, Math.cos((i / 6) * Math.PI * 0.5) * r0))
  for (let i = 1; i < 6; i++)
    points.push(new THREE.Vector2(lerp(r0, r1, i / 6) * (1 + Math.sin((i / 6) * Math.PI) * 0.12), -length * (i / 6)))
  for (let i = 0; i <= 6; i++)
    points.push(new THREE.Vector2(Math.cos((i / 6) * Math.PI * 0.5) * r1, -length - Math.sin((i / 6) * Math.PI * 0.5) * r1))
  return new THREE.LatheGeometry(points.reverse(), 18).scale(1, 1, flat)
}

const lathe = (points: [number, number][], flat = 1) =>
  new THREE.LatheGeometry(new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(points.length * 5), 28).scale(
    1,
    1,
    flat,
  )

export interface RunnerColors {
  cloth?: string
  tunic?: string
  scarf?: string
  hair?: string
}

export class RunnerFigure {
  readonly object = new THREE.Group()
  /** Middle of the body in the world, for trails. */
  readonly center = v()
  private readonly parts: Record<string, THREE.Mesh> = {}
  private readonly scarf: Scarf
  private readonly wing: THREE.Group
  private readonly rope: THREE.Mesh
  private readonly pose: Pose = { ...REST }
  private readonly offset: Pose = Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose
  private mode = ''
  private phase = 0
  private spin = 0
  private dip = 0
  private bank = 0
  private open = 0
  private heading = 0
  private yaw = 0
  private clock = 0

  constructor(o: RunnerColors = {}) {
    const cloth = new SurfaceMaterial({ color: o.cloth ?? '#33465f', roughness: 0.85, traits: { rim: 1, wrap: 0.15 } })
    const tunic = new SurfaceMaterial({ color: o.tunic ?? '#dccfb6', roughness: 0.9, traits: { rim: 1, wrap: 0.2 } })
    const leather = new SurfaceMaterial({ color: '#6b4a34', roughness: 0.6, traits: { rim: 1 } })
    const skin = new SurfaceMaterial({ color: '#e3b596', roughness: 0.6, traits: { rim: 1, scatter: vec3(1, 0.32, 0.2) } })
    const hair = new SurfaceMaterial({ color: o.hair ?? '#4a3027', roughness: 0.55, traits: { rim: 1 } })
    const add = (name: string, g: THREE.BufferGeometry, m: THREE.Material) => {
      const mesh = new THREE.Mesh(g, m)
      mesh.castShadow = mesh.receiveShadow = true
      this.parts[name] = mesh
      this.object.add(mesh)
      return mesh
    }
    for (const s of ['l', 'r']) {
      add(`${s}Thigh`, limb(0.088, 0.062, THIGH), cloth)
      add(`${s}Shin`, limb(0.064, 0.047, SHIN), leather)
      add(
        `${s}Foot`,
        limb(0.05, 0.042, 0.17)
          .rotateX(Math.PI / 2)
          .translate(0, -0.02, 0.03),
        leather,
      )
      add(`${s}Arm`, limb(0.058, 0.044, ARM), tunic)
      add(`${s}Forearm`, limb(0.044, 0.034, FOREARM), leather)
      add(`${s}Hand`, limb(0.036, 0.03, 0.08, 0.75), skin)
    }
    // Chest and the skirt of the tunic share one origin each: the chest's middle and the hips.
    add(
      'chest',
      lathe(
        [
          [0, -0.34],
          [0.125, -0.32],
          [0.135, -0.16],
          [0.165, 0.04],
          [0.16, 0.13],
          [0.09, 0.19],
          [0.055, 0.23],
          [0, 0.25],
        ],
        0.72,
      ),
      tunic,
    )
    add(
      'hips',
      lathe(
        [
          [0, -0.26],
          [0.2, -0.25],
          [0.175, -0.1],
          [0.142, 0.06],
          [0.13, 0.12],
          [0, 0.13],
        ],
        0.8,
      ),
      tunic,
    )
    add('belt', new THREE.TorusGeometry(0.137, 0.02, 8, 28).rotateX(Math.PI / 2).scale(1, 1.4, 0.8), leather)
    const head = add('head', new THREE.SphereGeometry(0.105, 26, 20).scale(0.9, 1.14, 1), skin)
    const locks = new THREE.Mesh(tuftedHair(), hair)
    locks.castShadow = true
    head.add(locks)
    this.wing = makeWing(o.scarf ?? '#d5472f')
    this.object.add(this.wing)
    this.rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, 0.5, 0),
      new SurfaceMaterial({ color: '#d9c69a', roughness: 0.8 }),
    )
    this.rope.visible = false
    this.object.add(this.rope)
    this.scarf = new Scarf(o.scarf ?? '#d5472f')
    this.object.add(this.scarf.mesh)
  }

  /** Flips, landings, and other moments. */
  on(e: MoveEvent) {
    if (e.kind === 'airjump') this.spin = 1
    if (e.kind === 'land') this.dip = Math.min(0.42, e.speed * 0.028)
  }

  /** Pose the figure. `at` is the feet, and `anchor` a grapple's end, both in the world. */
  update(dt: number, m: MotorData, s: MoveStateData, at: THREE.Vector3, anchor: THREE.Vector3 | null) {
    this.clock += dt
    // Giants take giant steps.
    const flat = Math.hypot(m.velocity.x, m.velocity.z) / this.object.scale.x
    // The body turns quickly but never snaps.
    this.yaw += angleDelta(this.yaw, m.yaw) * (1 - Math.exp(-18 * dt))
    this.object.position.copy(at)
    this.object.rotation.set(0, this.yaw, 0)
    const course = flat > 1 ? Math.atan2(-m.velocity.x, -m.velocity.z) : this.heading
    this.bank = damp(this.bank, dt > 0 ? clamp(angleDelta(this.heading, course) / dt, -4, 4) : 0, 7, dt)
    this.heading = course

    const mode =
      m.mode === 'dash' && s.rolling
        ? 'roll'
        : m.mode === 'ground' && s.crouching
          ? 'crouch'
          : m.mode === 'mantle' && s.ledge?.vault
            ? 'vault'
            : m.mode
    const want = this.target(mode, m, s, flat, dt, anchor)
    if (mode !== this.mode) {
      // Carry on from the pose of the moment, and let the difference fade.
      for (const k of KEYS) this.offset[k] = this.pose[k] - want[k]
      this.mode = mode
    }
    const fade = Math.exp(-(mode === 'slide' || mode === 'mantle' || mode === 'vault' ? 18 : 13) * dt)
    for (const k of KEYS) {
      this.offset[k] *= fade
      this.pose[k] = want[k] + this.offset[k]
    }
    this.dip = damp(this.dip, 0, 9, dt)
    this.spin = m.mode === 'air' ? Math.max(0, this.spin - dt / 0.46) : 0
    this.apply(dt, m, anchor)
  }

  private target(mode: string, m: MotorData, s: MoveStateData, flat: number, dt: number, anchor: THREE.Vector3 | null): Pose {
    const p: Pose = { ...REST }
    const legs = (l: number[], r: number[]) => {
      ;[p.lx, p.ly, p.lz, p.lt] = l
      ;[p.rx, p.ry, p.rz, p.rt] = r
    }
    const arms = (l: number[], r: number[]) => {
      ;[p.hlx, p.hly, p.hlz] = l
      ;[p.hrx, p.hry, p.hrz] = r
    }
    const body = (o: Partial<Pose>) => void Object.assign(p, o)
    const wave = (x: number) => Math.sin(x * Math.PI * 2)
    const speed = m.velocity.length()

    if (mode === 'ground' || mode === 'crouch' || mode === 'wallrun') {
      this.stride(p, flat, dt)
      if (mode === 'crouch') {
        body({ hip: p.hip - 0.36, bend: 0.6, nod: -0.5, lx: -0.16, rx: 0.16, hlz: p.hlz - 0.12, hrz: p.hrz - 0.12 })
      }
      if (mode === 'wallrun') {
        // Feet toward the wall, body leaning away, one hand brushing it.
        const w = s.wallSide
        body({ roll: w * 0.42, lx: p.lx + w * 0.1, rx: p.rx + w * 0.1 })
        body(w > 0 ? { hrx: 0.5, hry: 0.02, hrz: -0.18 } : { hlx: -0.5, hly: 0.02, hlz: -0.18 })
      }
    } else if (mode === 'slide') {
      body({ hip: -0.62, pitch: -0.5, bend: 0.42, nod: 0.1, twist: 0.25, roll: 0.12 + clamp(this.bank * 0.1, -0.3, 0.3) })
      legs([-0.12, -0.86, -0.78, 0.5], [0.17, -0.9, -0.34, 0.1])
      arms([-0.4, -0.42, 0.28], [0.36, 0.06, -0.34])
    } else if (mode === 'air') {
      const up = clamp((m.velocity.y + 5) / 11, 0, 1)
      const run = smoothstep(2, 9, flat)
      const reach = 0.4 + run * 0.6
      body({ bend: lerp(0.28, 0.1, up), pitch: 0.08 + run * 0.14, nod: lerp(0.1, -0.15, up) })
      legs(
        [-0.1, lerp(-0.8, -0.52, up), lerp(-0.22, -0.36, up) * reach, -0.2],
        [0.1, lerp(-0.72, -0.86, up), lerp(0.2, 0.34, up) * reach, -0.6],
      )
      arms(
        [lerp(-0.46, -0.3, up), lerp(0.12, -0.12, up), lerp(0.06, 0.24, up)],
        [lerp(0.46, 0.27, up), lerp(0.18, 0.12, up), lerp(0.02, -0.3, up)],
      )
      if (this.spin > 0) {
        // A flip on the second jump, curled up in the middle of it.
        const curl = Math.sin(this.spin * Math.PI) ** 0.6
        for (const k of KEYS) p[k] = lerp(p[k], CURLED[k], curl)
        p.pitch += (1 - smoothstep(0, 1, this.spin)) * Math.PI * 2
      }
    } else if (mode === 'dash') {
      body({ pitch: 0.75, bend: 0.2, nod: -0.65, hip: -0.12 })
      legs([-0.09, -0.82, 0.02, -0.7], [0.1, -0.7, 0.36, -1])
      arms([-0.3, -0.4, 0.34], [0.3, -0.36, 0.4])
    } else if (mode === 'roll') {
      Object.assign(p, CURLED)
      body({ hip: -0.5, pitch: clamp(m.modeTime / 0.5, 0, 1) * Math.PI * 2 })
    } else if (mode === 'climb') {
      this.phase = (this.phase + (Math.abs(m.velocity.y) * dt) / 1.7) % 1
      const a = wave(this.phase)
      body({ bend: 0.02, nod: -0.35, hip: 0.02, twist: a * 0.12 })
      legs([-0.13, -0.66 - a * 0.2, -0.24, 0.7], [0.13, -0.66 + a * 0.2, -0.24, 0.7])
      arms([-0.2, 0.24 + a * 0.2, -0.27], [0.2, 0.24 - a * 0.2, -0.27])
    } else if (mode === 'mantle') {
      const t = clamp(m.modeTime / (s.ledge?.seconds ?? 0.3), 0, 1)
      const press = lerp(0.42, -0.42, t)
      body({ bend: lerp(0.15, 0.7, t), pitch: lerp(0, 0.25, t), nod: -0.4 })
      legs([-0.12, lerp(-0.8, -0.5, t), lerp(0.05, -0.34, t), 0.2], [0.12, -0.8, 0.16, -0.6])
      arms([-0.22, press, -0.3], [0.22, press, -0.3])
    } else if (mode === 'vault') {
      // Over sideways on one hand.
      body({ roll: -0.55, pitch: 0.2, bend: 0.25, nod: -0.2, hip: 0.06 })
      legs([0.12, -0.5, -0.42, 0.2], [0.3, -0.6, -0.12, -0.2])
      arms([-0.3, -0.5, -0.18], [0.42, 0.2, 0.1])
    } else if (mode === 'glide') {
      body({ pitch: 1.12 - clamp(m.velocity.y * 0.03, -0.35, 0.35), bend: -0.16, nod: -0.7, roll: clamp(this.bank * 0.42, -0.7, 0.7) })
      legs([-0.07, -0.9, 0.05, -1.2], [0.08, -0.86, 0.12, -1.2])
      arms([-0.36, 0.3, 0.14], [0.36, 0.3, 0.14])
    } else if (mode === 'grapple') {
      // Hanging from one hand, legs trailing behind the swing.
      body({ pitch: 0.2 + clamp(speed / 22, 0, 1) * 0.55, bend: -0.05, nod: -0.4 })
      legs([-0.09, -0.84, 0.08, -0.9], [0.1, -0.64, 0.14, -0.9])
      const to = (anchor ? anchor.clone().sub(this.object.position) : v(0, 1, 0)).setY(
        (anchor?.y ?? 0) - this.object.position.y - HIP - 0.45,
      )
      // Into the frame of the chest, which is turned and pitched.
      to.applyAxisAngle(UP, -this.yaw)
        .normalize()
        .applyAxisAngle(RIGHT, p.pitch + p.bend)
      arms([-0.4, -0.1, 0.24], [0.1 + to.x * 0.55, to.y * 0.62, to.z * 0.6])
    } else if (mode === 'fly') {
      const go = smoothstep(1, 14, flat)
      body({ pitch: go * 1.05, bend: -0.05, nod: -0.5 * go, roll: clamp(this.bank * 0.35, -0.6, 0.6) })
      legs([-0.1, -0.9, 0.03, -1], [0.1, -0.78, 0.12, -1])
      arms([-0.34, -0.36, 0.2], [0.34, -0.36, 0.2])
    } else if (mode === 'swim') {
      const go = smoothstep(0.6, 2.6, speed)
      this.phase = (this.phase + dt * lerp(0.7, 1.15, go)) % 1
      const a = this.phase * Math.PI * 2
      const kick = Math.sin(a * 3) * 0.16
      const paddle = Math.sin(a) * 0.1
      body({ pitch: go * 1.32, bend: -0.1 * go, nod: -0.75 * go, hip: -0.05, roll: Math.sin(a) * 0.35 * go })
      legs([-0.1, -0.88, kick, -1], [0.1, -0.88, -kick, -1])
      arms(
        [-0.3, lerp(-0.12, Math.cos(a) * 0.5, go), lerp(paddle - 0.25, Math.sin(a) * 0.38, go)],
        [0.3, lerp(-0.12, -Math.cos(a) * 0.5, go), lerp(-paddle - 0.25, -Math.sin(a) * 0.38, go)],
      )
    }
    return p
  }

  /** Standing, walking, and running: one cycle of two steps, driven by the distance covered. */
  private stride(p: Pose, flat: number, dt: number) {
    const amount = smoothstep(0.3, 2.5, flat)
    const quick = smoothstep(2, 9, flat)
    // Faster running takes longer steps, not only more of them.
    this.phase = (this.phase + (flat * dt) / lerp(1.5, 3.7, smoothstep(1.5, 9, flat))) % 1
    const reach = lerp(0.16, 0.5, quick) * amount
    const lift = lerp(0.1, 0.46, quick) * amount
    const stance = lerp(0.6, 0.36, quick)
    const leg = (phase: number, x: number) => {
      const q = phase % 1
      const t = q < stance ? q / stance : (q - stance) / (1 - stance)
      if (q < stance) return [x, -HIP, lerp(-reach, reach * 1.15, t), lerp(0.25, -0.7, t * t) * amount]
      const high = Math.sin(t * Math.PI) ** 0.8 * lift * (t < 0.5 ? 1.15 : 0.8)
      return [x, -HIP + high, lerp(reach * 1.15, -reach, smoothstep(0, 1, t)), lerp(-0.9, 0.3, t) * amount]
    }
    const x = lerp(0.11, 0.06, amount)
    ;[p.lx, p.ly, p.lz, p.lt] = leg(this.phase, -x)
    ;[p.rx, p.ry, p.rz, p.rt] = leg(this.phase + 0.5, x)

    const pump = Math.sin((this.phase + stance * 0.25 + 0.25) * Math.PI * 2)
    const swing = lerp(0.12, 0.36, quick) * amount
    const rest = lerp(-0.5, -0.3, amount)
    // A hand rises as it comes forward and drops as it goes back.
    const hand = (k: number, side: number) => [
      side * lerp(0.26, 0.2, amount),
      rest + (k > 0 ? -0.3 : -0.35) * k * swing,
      -0.08 + k * swing - amount * 0.1,
    ]
    ;[p.hlx, p.hly, p.hlz] = hand(pump, -1)
    ;[p.hrx, p.hry, p.hrz] = hand(-pump, 1)
    p.twist = pump * 0.3 * amount
    p.hip = (Math.cos((this.phase + 0.1) * Math.PI * 4) * 0.035 - 0.04) * amount + Math.sin(this.clock * 1.7) * 0.006 * (1 - amount)
    p.bend = lerp(0.05, 0.3, quick)
    p.pitch = quick * 0.13
    p.roll = clamp(this.bank * flat * 0.012, -0.3, 0.3)
    p.nod = quick * -0.3
  }

  private apply(dt: number, m: MotorData, anchor: THREE.Vector3 | null) {
    const { pose: p, parts } = this
    const hips = v(0, HIP + p.hip - this.dip, 0)
    const body = new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.pitch, 0, p.roll, 'ZXY'))
    const spine = body.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.bend, p.twist, 0, 'YXZ')))
    const chest = v(0, 0.42, 0).applyQuaternion(spine).add(hips)
    parts.hips.position.copy(hips)
    parts.hips.quaternion.copy(body)
    parts.belt.position.copy(v(0, 0.09, 0).applyQuaternion(body).add(hips))
    parts.belt.quaternion.copy(body)
    parts.chest.position.copy(chest)
    parts.chest.quaternion.copy(spine)
    const neck = v(0, 0.19, 0).applyQuaternion(spine).add(chest)
    parts.head.quaternion.copy(spine).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.nod, -p.twist * 0.8, 0)))
    parts.head.position.copy(v(0, 0.145, -0.012).applyQuaternion(parts.head.quaternion).add(neck))

    for (const side of ['l', 'r'] as const) {
      const w = side === 'l' ? -1 : 1
      const hip = v(w * 0.085, -0.03, 0)
        .applyQuaternion(body)
        .add(hips)
      const foot = side === 'l' ? v(p.lx, p.ly - p.hip, p.lz) : v(p.rx, p.ry - p.hip, p.rz)
      foot.applyQuaternion(body).add(hips)
      if (m.grounded) foot.y = Math.max(foot.y, 0.05)
      const knees = v(w * 0.12, 0.1, -1).applyQuaternion(body)
      const knee = this.reach(hip, foot, knees, THIGH, SHIN, parts[`${side}Thigh`], parts[`${side}Shin`])
      const shoe = parts[`${side}Foot`]
      shoe.position.copy(foot)
      // Feet follow the shin, then point the way the pose asks.
      shoe.quaternion.copy(body).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(side === 'l' ? p.lt : p.rt, 0, 0)))
      const shin = foot.clone().sub(knee).normalize()
      const lean = new THREE.Quaternion().setFromUnitVectors(DOWN.clone().applyQuaternion(body), shin)
      shoe.quaternion.premultiply(new THREE.Quaternion().slerp(lean, m.grounded ? 0.15 : 0.6))

      const shoulder = v(w * 0.165, 0.115, 0)
        .applyQuaternion(spine)
        .add(chest)
      const hand = side === 'l' ? v(p.hlx, p.hly, p.hlz) : v(p.hrx, p.hry, p.hrz)
      hand.applyQuaternion(spine).add(chest)
      const elbows = v(w * 0.55, -0.5, 0.85).applyQuaternion(spine)
      const elbow = this.reach(shoulder, hand, elbows, ARM, FOREARM, parts[`${side}Arm`], parts[`${side}Forearm`])
      const palm = parts[`${side}Hand`]
      palm.position.copy(hand)
      palm.quaternion.setFromUnitVectors(DOWN, hand.clone().sub(elbow).normalize())
      if (side === 'r') this.string(anchor, hand)
    }

    // The wing opens overhead, and pitches with the path instead of the body.
    this.open = damp(this.open, m.mode === 'glide' ? 1 : 0, m.mode === 'glide' ? 12 : 20, dt)
    this.wing.visible = this.open > 0.03
    if (this.wing.visible) {
      const slope = Math.atan2(m.velocity.y, Math.max(3, Math.hypot(m.velocity.x, m.velocity.z)))
      this.wing.rotation.set(slope * 0.7 + 0.06, 0, p.roll * 1.1, 'ZXY')
      this.wing.position.copy(v(0, 0.62, -0.1).applyEuler(this.wing.rotation).add(chest))
      this.wing.scale.set(this.open, 1, lerp(0.6, 1, this.open))
    }
    this.object.updateMatrixWorld()
    this.center.copy(chest).lerp(hips, 0.5).applyMatrix4(this.object.matrixWorld)
    const back = v(0, 0.17, 0.09).applyQuaternion(spine).add(chest).applyMatrix4(this.object.matrixWorld)
    this.scarf.update(dt, back, m.velocity, this.object)
  }

  /** Bend two bones to put the end at `to`. Returns the joint between them. */
  private reach(from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, first: THREE.Mesh, second: THREE.Mesh) {
    const line = to.clone().sub(from)
    const d = clamp(line.length(), 0.08, (a + b) * 0.998)
    line.normalize()
    to.copy(from).addScaledVector(line, d)
    const along = (a * a - b * b + d * d) / (2 * d)
    const out = Math.sqrt(Math.max(0, a * a - along * along))
    const side = pole.addScaledVector(line, -pole.dot(line)).normalize()
    const joint = from.clone().addScaledVector(line, along).addScaledVector(side, out)
    first.position.copy(from)
    first.quaternion.setFromUnitVectors(DOWN, joint.clone().sub(from).normalize())
    second.position.copy(joint)
    second.quaternion.setFromUnitVectors(DOWN, to.clone().sub(joint).normalize())
    return joint
  }

  private string(anchor: THREE.Vector3 | null, hand: THREE.Vector3) {
    this.rope.visible = anchor !== null
    if (!anchor) return
    const end = anchor
      .clone()
      .sub(this.object.position)
      .applyAxisAngle(v(0, 1, 0), -this.yaw)
    const line = end.sub(hand)
    this.rope.position.copy(hand)
    this.rope.scale.set(1, line.length(), 1)
    this.rope.quaternion.setFromUnitVectors(v(0, 1, 0), line.normalize())
  }
}

function tuftedHair() {
  const g = new THREE.SphereGeometry(0.122, 30, 22, 0, Math.PI * 2, 0, 1.95).scale(0.94, 1.1, 1.05).rotateX(0.55).translate(0, 0.012, 0.014)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i))
    const k = 1 + Math.sin(a * 7 + p.getY(i) * 22) * 0.045 + Math.sin(a * 3 - p.getY(i) * 31) * 0.035
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k)
  }
  g.computeVertexNormals()
  return g
}

/** A cloth wing on a light frame. */
function makeWing(stripe: string): THREE.Group {
  const group = new THREE.Group()
  const g = new THREE.PlaneGeometry(2, 1, 32, 10).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  const tone = new Float32Array(p.count)
  const half = 2.05
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const c = p.getZ(i) + 0.5
    const a = Math.abs(x)
    const chord = lerp(1.35, 0.34, a ** 1.15)
    const ribs = Math.abs(Math.sin(x * Math.PI * 3))
    const scallop = 1 - ribs * 0.12
    p.setXYZ(
      i,
      x * half,
      0.26 - a * a * 0.42 + Math.sin(c * Math.PI) * 0.13 * (1 - a * 0.5) + ribs * 0.05 * Math.sin(c * Math.PI),
      a ** 1.4 * 0.75 - 0.6 + c * chord * scallop,
    )
    tone[i] = a
  }
  g.setAttribute('tone', new THREE.BufferAttribute(tone, 1))
  g.computeVertexNormals()
  const cloth = new SurfaceMaterial({
    roughness: 0.9,
    side: THREE.DoubleSide,
    traits: { rim: 0.6, wrap: 0.3, translucency: color('#ffb27a').mul(0.45) },
  })
  const t = attribute('tone', 'float')
  cloth.colorNode = mix(color('#efe3c8'), color(stripe), smoothNode(0.5, 0.515, t).mul(smoothNode(0.8, 0.785, t)))
  const sail = new THREE.Mesh(g, cloth)
  const wood = new SurfaceMaterial({ color: '#7a5636', roughness: 0.6, traits: { rim: 0.8 } })
  const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r, a.distanceTo(b), 8), wood)
    m.position.copy(a).add(b).multiplyScalar(0.5)
    m.quaternion.setFromUnitVectors(v(0, 1, 0), b.clone().sub(a).normalize())
    return m
  }
  for (const s of [-1, 1]) {
    group.add(rod(v(0, 0.25, -0.6), v(s * 1.0, 0.14, -0.33), 0.022), rod(v(s * 1.0, 0.14, -0.33), v(s * half, -0.17, 0.15), 0.018))
    group.add(rod(v(s * 0.36, -0.36, -0.06), v(s * 0.3, 0.26, -0.3), 0.013))
  }
  group.add(sail, rod(v(0, 0.26, -0.62), v(0, 0.24, 0.62), 0.02), rod(v(-0.4, -0.36, -0.06), v(0.4, -0.36, -0.06), 0.015))
  group.traverse((o) => {
    o.castShadow = o.receiveShadow = true
  })
  group.visible = false
  return group
}

const LINKS = 10
const LINK = 0.115

/** A strip of cloth that trails behind the neck. */
class Scarf {
  readonly mesh: THREE.Mesh
  private readonly points = Array.from({ length: LINKS }, () => v())
  private readonly before = Array.from({ length: LINKS }, () => v())
  private readonly last = v()
  private clock = 0
  private started = false

  constructor(tint: string) {
    const g = new THREE.PlaneGeometry(1, 1, 2, LINKS - 1)
    this.mesh = new THREE.Mesh(
      g,
      new SurfaceMaterial({
        color: tint,
        roughness: 0.85,
        side: THREE.DoubleSide,
        traits: { rim: 1, wrap: 0.3, translucency: color(tint).mul(0.4) },
      }),
    )
    this.mesh.castShadow = true
    this.mesh.frustumCulled = false
  }

  update(dt: number, at: THREE.Vector3, velocity: THREE.Vector3, parent: THREE.Object3D) {
    const { points, before } = this
    // Start over after a teleport or a shift of the render origin.
    if (!this.started || at.distanceTo(this.last) > 5 * parent.scale.x) {
      for (let i = 0; i < LINKS; i++) before[i].copy(points[i].copy(at).add(v(0, -i * LINK * 0.8, i * 0.03)))
      this.started = true
    }
    this.last.copy(at)
    this.clock += dt
    const steps = Math.max(1, Math.round(dt * 120))
    const h = dt / steps
    const link = LINK * parent.scale.x
    const step = v()
    const speed = velocity.length()
    for (let n = 0; n < steps && h > 0; n++) {
      for (let i = 1; i < LINKS; i++) {
        const p = points[i]
        step.copy(p).sub(before[i]).multiplyScalar(0.965)
        before[i].copy(p)
        p.add(step)
        p.y -= 7 * h * h
        // The faster it goes, the harder it flutters.
        const flap = Math.sin(this.clock * (9 + speed * 0.8) - i * 0.9) * Math.min(9, 1.2 + speed * 0.75) * (i / LINKS)
        p.x += velocity.z * (flap / Math.max(4, speed)) * h * h * 6
        p.z -= velocity.x * (flap / Math.max(4, speed)) * h * h * 6
        p.y += flap * h * h * 3
      }
      points[0].copy(at)
      for (let k = 0; k < 6; k++) {
        for (let i = 1; i < LINKS; i++) {
          step.copy(points[i]).sub(points[i - 1])
          const d = step.length() || 1e-6
          step.multiplyScalar((d - link) / d)
          points[i].addScaledVector(step, i === 1 ? -1 : -0.5)
          if (i > 1) points[i - 1].addScaledVector(step, 0.5)
        }
      }
    }
    // Lay the strip along the chain, in the figure's own space.
    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute
    const local = points.map((p) => parent.worldToLocal(p.clone()))
    const across = v()
    const along = v()
    for (let i = 0; i < LINKS; i++) {
      along
        .copy(local[Math.min(LINKS - 1, i + 1)])
        .sub(local[Math.max(0, i - 1)])
        .normalize()
      across.set(1, 0, 0).addScaledVector(along, -along.x).normalize()
      const half = lerp(0.055, 0.1, smoothstep(0, 0.6, i / (LINKS - 1)))
      for (let j = 0; j < 3; j++) {
        const w = (j - 1) * half
        const p = local[i]
        const fold = j === 1 ? 0.02 : 0
        pos.setXYZ(i * 3 + j, p.x + across.x * w, p.y + across.y * w + fold, p.z + across.z * w)
      }
    }
    pos.needsUpdate = true
    this.mesh.geometry.computeVertexNormals()
  }
}
