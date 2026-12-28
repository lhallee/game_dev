/** Someone who casts: a character whose body follows the spell, then their feet, in that order. */
import { CAST } from '@gf/anim/cast'
import { clip, clips } from '@gf/anim/clip/clip'
import { cycleTime, gaitPose, MOVE_STYLES } from '@gf/anim/clip/gait'
import { makePose, mergePose } from '@gf/anim/clip/posing'
import '@gf/anim/clips/index'
import { characterAsset, makePerson, type PersonView } from '@gf/anim/look/person'
import { applyExpression, EXPRESSIONS, neutral } from '@gf/anim/model/face'
import { Cloth, type WindAt } from '@gf/anim/rig/cloth'
import { blendPose, HAND_R, type Pose, restPose } from '@gf/anim/rig/pose'
import { dampAngle, type Entity, type Game, hypot, smoothstep, Transform } from '@gf/core'
import { type ClipInfo, castBody, type Magic } from '@gf/magic'
import { Motor } from '@gf/movement'
import { weapons } from '@gf/procgen'
import { type RenderService, windAtCpu } from '@gf/render'
import * as THREE from 'three/webgpu'
import { carry } from './swordplay.ts'

const UP = new THREE.Vector3(0, 1, 0)
const GRIP = [0.62, 0.78, 0.84, 0.88, 0.9, 0]
const wind = new THREE.Vector3()

const info: ClipInfo = (name) => {
  const plain = name.replace(/~$/, '')
  if (!clips.has(plain)) return null
  const c = clip(plain)
  return { length: c.length, release: c.markers.release }
}

export class Mage {
  readonly person: PersonView
  private readonly game: Game
  private readonly magic: Magic
  private readonly entity: Entity
  private readonly cloth: Cloth
  private readonly air: WindAt
  private readonly tipOf = new THREE.Object3D()
  private readonly pose: Pose = restPose()
  private readonly from: Pose = restPose()
  private readonly want: Pose = restPose()
  private key = ''
  private blend = 0
  private blended = 1
  private stride = 0
  private yaw: number
  private since = 0
  private face = ''
  /** The last release motion, which plays to its end unless they start walking. */
  private last: { clip: string; time: number; key: string } | null = null

  constructor(game: Game, render: RenderService, magic: Magic, entity: Entity, who: keyof typeof CAST) {
    this.game = game
    this.magic = magic
    this.entity = entity
    const asset = characterAsset(CAST[who])
    this.person = makePerson(asset)
    this.cloth = new Cloth(asset.model.sheets, asset.colliders)
    render.add(this.person.rig.object)
    this.yaw = game.world.need(entity, Motor).yaw
    const env = render.environment
    this.air = (x, z, out) => {
      windAtCpu(env, x, z, wind)
      out.x = wind.x
      out.z = wind.z
    }
    const staff = weapons.make({ type: 'staff', style: 'star', seed: 5, ornament: 0.7, wear: 0.2, magic: '#9fd8ff' })
    const mesh = game.service('surfaces').mesh(staff)
    this.person.rig.attach(mesh, 'handR')
    this.tipOf.position.set(...staff.tip)
    mesh.add(this.tipOf)
  }

  /** Where the staff ends. Spells start there. */
  tip(out: THREE.Vector3): THREE.Vector3 {
    this.tipOf.updateWorldMatrix(true, false)
    return out.setFromMatrixPosition(this.tipOf.matrixWorld)
  }
  get object() {
    return this.person.rig.object
  }

  update(dt: number) {
    const { world } = this.game
    if (!world.exists(this.entity)) return
    const t = world.need(this.entity, Transform)
    const m = world.need(this.entity, Motor)
    this.since += dt
    const next = this.choose(dt, m)
    if (next.key !== this.key) {
      this.from.set(this.pose)
      this.key = next.key
      this.blend = next.blend
      this.blended = 0
      this.since = 0
    }
    this.blended = this.blend > 0 ? Math.min(1, this.blended + dt / this.blend) : 1
    blendPose(this.pose, this.from, this.want, this.blended >= 1 ? 1 : smoothstep(0, 1, this.blended))
    for (let i = 0; i < 6; i++) this.pose[HAND_R + i] = GRIP[i]
    const { rig } = this.person
    this.yaw = dampAngle(this.yaw, m.yaw, 16, dt)
    rig.object.position.copy(t.viewPosition as THREE.Vector3)
    rig.object.quaternion.setFromAxisAngle(UP, this.yaw)
    rig.setPose(this.pose)
    rig.solve()
    rig.write()
    if (dt > 0) this.cloth.step(rig, rig.object.position, rig.object.quaternion, Math.min(dt, 1 / 30), this.air, 0)
    if (next.face !== this.face) {
      this.face = next.face
      applyExpression(
        this.person.face,
        next.face === 'neutral' ? neutral() : { ...neutral(), ...EXPRESSIONS[next.face as keyof typeof EXPRESSIONS] },
      )
    }
  }

  private choose(
    dt: number,
    m: { velocity: { x: number; y: number; z: number }; grounded: boolean; yaw: number; mode: string },
  ): { key: string; blend: number; face: string } {
    const cue = castBody(this.magic, this.entity, info, 'staff')
    if (cue) {
      this.sample(cue.clip, cue.time)
      this.last = cue.key.startsWith('go') ? { clip: cue.clip, time: cue.time, key: cue.key } : null
      return { key: cue.key, blend: cue.blend, face: cue.key.startsWith('go') || cue.key.startsWith('channel') ? 'furious' : 'focused' }
    }
    const speed = hypot(m.velocity.x, m.velocity.z)
    if (this.last && speed < 1 && m.grounded) {
      const { last } = this
      last.time += dt
      if (last.time < clip(last.clip.replace(/~$/, '')).length) {
        this.sample(last.clip, last.time)
        return { key: last.key, blend: 0.1, face: 'focused' }
      }
    }
    this.last = null
    if (!m.grounded) {
      const up = m.velocity.y > 0.5
      clip(up ? 'rise' : 'fall').sample(this.since, this.want)
      return { key: up ? 'rise' : 'fall', blend: up ? 0.08 : 0.22, face: 'focused' }
    }
    if (m.mode === 'slide') {
      clip('slide').sample(this.since, this.want)
      return { key: 'slide', blend: 0.1, face: 'focused' }
    }
    if (speed > 0.35) {
      this.stride = (this.stride + dt / cycleTime(speed)) % 1
      const sin = Math.sin(this.stride * Math.PI * 2)
      const [fx, fz] = [-Math.sin(m.yaw), -Math.cos(m.yaw)]
      const ahead = m.velocity.x * fx + m.velocity.z * fz
      const right = -m.velocity.x * fz + m.velocity.z * fx
      makePose(
        mergePose(
          gaitPose(speed, this.stride, Math.atan2(-right, ahead), MOVE_STYLES.graceful),
          carry('staff', smoothstep(2.6, 5, speed), sin),
        ),
        this.want,
      )
      return { key: speed > 3 ? 'run' : 'walk', blend: 0.16, face: 'neutral' }
    }
    const breath = Math.sin(this.game.time.elapsed * 1.6)
    makePose(
      {
        hips: [0, -0.02 + breath * 0.004, 0],
        turn: [1, -10, 0],
        spine: [2 - breath, 6, 0],
        legR: { at: [0.11, 0, -0.06], foot: [0, 22, 0] },
        legL: { at: [0.09, 0, 0.08], foot: [0, 6, 0] },
        // The staff stands upright beside them.
        armR: { reach: [0.32, 1.06, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1], hand: 'grip' },
      },
      this.want,
    )
    return { key: 'calm', blend: 0.35, face: 'neutral' }
  }

  private sample(name: string, time: number) {
    clip(name).sample(time, this.want)
    if (!name.endsWith('~')) return
    // The left hand casts. The right keeps hold of the staff.
    const hold = makePose({
      armR: { reach: [0.32, 1.06, 0.24], elbow: [0.7, -0.8, -0.3], blade: [0.04, 0.98, 0.14], edge: [0, -0.1, 1], hand: 'grip' },
    })
    blendPose(this.want, this.want, hold, 1, ARM_R)
  }
}

const ARM_R = Float32Array.from({ length: 64 }, (_, i) => (i >= 13 && i <= 16 ? 1 : 0))
