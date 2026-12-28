/** A fighter on screen: a character whose pose follows what the rules say it is doing. */
import { CAST } from '@gf/anim/cast'
import { clip } from '@gf/anim/clip/clip'
import { cycleTime, gaitPose, MOVE_STYLES } from '@gf/anim/clip/gait'
import { makePose, mergePose, type PoseDef } from '@gf/anim/clip/posing'
import '@gf/anim/clips/index'
import { BODY_BONES } from '@gf/anim/bones'
import { characterAsset, makePerson, type PersonView } from '@gf/anim/look/person'
import { applyExpression, EXPRESSIONS, neutral } from '@gf/anim/model/face'
import { Cloth, type WindAt } from '@gf/anim/rig/cloth'
import { blendPose, HAND_L, HAND_R, restPose } from '@gf/anim/rig/pose'
import {
  type AttackRun,
  type Combat,
  Combatant,
  type CombatantData,
  Fighter,
  type FighterData,
  movesets,
  Reaction,
  type ReactionData,
} from '@gf/combat'
import { clamp, dampAngle, type Entity, type Game, hypot, lerp, Order, smoothstep, Transform, type TransformData, yawToDir } from '@gf/core'
import { Motor, type MotorData } from '@gf/movement'
import { type Model, weapons } from '@gf/procgen'
import { windAtCpu } from '@gf/render'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { atEase, attackPose, blockStance, carry, guardStance, holds, openedPose, standing } from './swordplay.ts'

export type CastName = keyof typeof CAST
type Expression = keyof typeof EXPRESSIONS | 'neutral'

const GRIP = [0.62, 0.78, 0.84, 0.88, 0.9, 0]
const UP = new THREE.Vector3(0, 1, 0)
const v = new THREE.Vector3()
const wind = new THREE.Vector3()

interface Aim {
  /** Changes when the motion does, which starts a crossfade. */
  key: string
  /** Seconds to blend from whatever was showing. */
  blend: number
  face?: Expression
}

/** Which weapon's poses a moveset uses. */
const baseOf = (set: string) => movesets.get(set)?.base ?? set

const models = new Map<string, Model>()
function modelFor(set: string): Model | null {
  const look = movesets.get(set)?.weapon
  if (!look || look.grip === 'none') return null
  let m = models.get(set)
  if (!m) {
    const plain = set !== baseOf(set)
    m = weapons.make({
      type: look.type,
      style: look.style,
      length: look.length,
      seed: set,
      ornament: plain ? 0.1 : 0.55,
      wear: plain ? 0.75 : 0.35,
    })
    models.set(set, m)
  }
  return m
}

export class Duelist {
  readonly entity: Entity
  readonly person: PersonView
  readonly weapons = new Map<string, THREE.Object3D[]>()
  private readonly game: Game
  private readonly cloth: Cloth
  private readonly flash = new THREE.Vector4()
  /** Shown now, shown when the last motion ended, and wanted. */
  private readonly pose = restPose()
  private readonly from = restPose()
  private readonly want = restPose()
  private readonly other = restPose()
  private key = ''
  private blendFor = 0
  private blended = 1
  private stride = 0
  private face = ''
  private held = ''
  private yaw = 0
  /** Seconds since the motion changed, not counting time held by hit stop. */
  private since = 0
  private readonly offs: (() => void)[] = []
  private hit = { kind: 'hit-front', length: 0.3 }
  private opened = 0
  private readonly shake = new THREE.Vector3()
  /** Meters the body is knocked about while a blow holds it. */
  private jolt = 0
  readonly style: string
  private readonly air: WindAt
  /** Counts attacks and blows, so each one restarts its motion. */
  private run: AttackRun | null = null
  private runs = 0
  private blows = 0

  constructor({ game, render }: DemoContext, entity: Entity, who: CastName, style = 'plain') {
    this.game = game
    this.entity = entity
    this.style = style
    const asset = characterAsset(CAST[who])
    this.person = makePerson(asset)
    this.cloth = new Cloth(asset.model.sheets, asset.colliders)
    render.add(this.person.rig.object)
    this.person.head.userData.flash = this.person.rest.userData.flash = this.flash
    this.yaw = game.world.need(entity, Motor).yaw
    const env = render.environment
    this.air = (x, z, out) => {
      windAtCpu(env, x, z, wind)
      out.x = wind.x
      out.z = wind.z
    }

    const { events } = game
    this.offs.push(
      events.on('combat:hit', (h) => {
        if (h.target !== entity || h.result === 'dodged' || h.result === 'immune') return
        this.blows++
        const facing = yawToDir(game.world.need(entity, Motor).yaw)
        const ahead = h.direction.x * facing.x + h.direction.z * facing.z
        const right = -h.direction.x * facing.z + h.direction.z * facing.x
        const heavy = h.spec.poise >= 24 || h.critical
        // Name of the side it came from.
        this.hit.kind =
          Math.abs(right) > Math.abs(ahead) * 1.1
            ? right > 0
              ? 'hit-left'
              : 'hit-left~'
            : ahead > 0
              ? 'hit-back'
              : heavy
                ? 'hit-heavy'
                : 'hit-front'
        this.shake.copy(h.direction).setY(0).normalize()
        if (h.result === 'hit' || h.result === 'killed') {
          this.flash.set(1, 0.93, 0.82, heavy ? 0.9 : 0.75)
          this.jolt = heavy ? 0.075 : 0.045
        } else this.jolt = 0.03
      }),
      events.on('combat:reaction', (r) => {
        if (r.entity !== entity) return
        if (r.kind === 'parried' || r.kind === 'guardbreak') this.opened = 0.42
        if (r.kind === 'flinch') this.hit.length = Math.max(0.2, r.seconds)
      }),
    )
  }

  /** Build the weapon a moveset asks for and put it in their hands. */
  private arm(set: string) {
    if (this.weapons.has(set)) return
    const model = modelFor(set)
    const list: THREE.Object3D[] = []
    if (model) {
      const h = holds[baseOf(set)]
      for (const hand of h.dual ? (['handR', 'handL'] as const) : h.left ? (['handL'] as const) : (['handR'] as const)) {
        const mesh = this.game.service('surfaces').mesh(model)
        mesh.visible = false
        this.person.rig.attach(mesh, hand)
        list.push(mesh)
      }
    }
    this.weapons.set(set, list)
  }

  dispose() {
    for (const off of this.offs) off()
    this.person.dispose()
  }

  update(dt: number) {
    const { world } = this.game
    if (!world.exists(this.entity)) return
    const t: TransformData = world.need(this.entity, Transform)
    const m = world.need(this.entity, Motor)
    const f = world.need(this.entity, Fighter)
    const c = world.need(this.entity, Combatant)
    const r = world.get(this.entity, Reaction)
    const set = f.weapons[f.weapon] ?? 'unarmed'
    const weapon = baseOf(set)
    const held = !!f.attack?.paused || (r?.frozen ?? 0) > 0
    if (!held) {
      this.since += dt
      this.opened = Math.max(0, this.opened - dt)
    }

    const aim = this.aim(dt, weapon, m, f, c, r)
    if (aim.key !== this.key) {
      this.from.set(this.pose)
      this.key = aim.key
      this.blended = 0
      this.blendFor = aim.blend
      this.since = 0
      // The clock restarted, so ask again for the first moment of the new motion.
      this.aim(0, weapon, m, f, c, r)
    }
    this.blended = this.blendFor > 0 ? Math.min(1, this.blended + dt / this.blendFor) : 1
    blendPose(this.pose, this.from, this.want, this.blended >= 1 ? 1 : smoothstep(0, 1, this.blended))
    const h = holds[weapon]
    // Fingers stay closed around a weapon whatever the rest of the body does.
    if (h && !h.bare) {
      if (!h.left) for (let i = 0; i < 6; i++) this.pose[HAND_R + i] = GRIP[i]
      if (h.left || h.dual) for (let i = 0; i < 6; i++) this.pose[HAND_L + i] = GRIP[i]
    }
    if (set !== this.held) {
      this.arm(set)
      for (const [id, list] of this.weapons) for (const o of list) o.visible = id === set
      this.held = set
    }

    const { rig } = this.person
    this.yaw = held ? this.yaw : dampAngle(this.yaw, m.yaw, f.attack ? 40 : 22, dt)
    const at = v.copy(t.viewPosition)
    if (held && this.jolt > 0) at.addScaledVector(this.shake, this.jolt * (Math.floor(this.game.time.realElapsed * 60) % 2 ? 1 : -0.6))
    if (!held) this.jolt = Math.max(0, this.jolt - dt * 0.4)
    rig.object.position.copy(at)
    rig.object.quaternion.setFromAxisAngle(UP, this.yaw)
    rig.setPose(this.pose)
    rig.solve()
    rig.write()
    if (dt > 0) this.cloth.step(rig, rig.object.position, rig.object.quaternion, Math.min(dt, 1 / 30), this.air, 0)
    // Gone after a few frames, held still or not, or it would hide the pose.
    this.flash.w = Math.max(0, this.flash.w - this.game.time.realDt * 8)
    if (aim.face !== undefined && aim.face !== this.face) {
      this.face = aim.face
      applyExpression(this.person.face, aim.face === 'neutral' ? neutral() : { ...neutral(), ...EXPRESSIONS[aim.face] })
    }
  }

  /** Decide what the body should look like, write it to `want`, and say how to get there. */
  private aim(dt: number, w: string, m: MotorData, f: FighterData, c: CombatantData, r: ReactionData | undefined): Aim {
    const play = (name: string, time: number) => clip(name).sample(time, this.want)
    const pose = (d: PoseDef) => makePose(d, this.want)

    const airborne = r?.kind === 'airborne' || (c.dead && !m.grounded)
    if (airborne) {
      play('thrown', this.since)
      return { key: 'thrown', blend: 0.07, face: 'pained' }
    }
    if (r?.kind === 'down' || (c.dead && this.key !== 'death' && (this.key === 'thrown' || this.key === 'down'))) {
      // The clip starts standing; the ground arrives at 0.22 s.
      const at = 0.22 + this.since
      if (at < 0.7) play('knockdown', at)
      else play('down', c.dead ? 0 : at)
      return { key: 'down', blend: 0.05, face: c.dead ? 'dead' : 'pained' }
    }
    if (c.dead) {
      play('death', this.since)
      return { key: 'death', blend: 0.05, face: 'dead' }
    }
    if (r?.kind === 'rising') {
      const k = clamp(this.since / Math.max(0.2, r.time + this.since), 0, 1)
      play('get-up', 0.1 + k * 0.85)
      return { key: 'rising', blend: 0.12, face: 'pained' }
    }
    if (this.opened > 0) {
      pose(standing(openedPose(w, smoothstep(0, 0.2, this.opened))))
      return { key: 'opened', blend: 0.03, face: 'surprised' }
    }
    if (r?.kind === 'stagger') {
      play('stagger', this.since)
      return { key: 'stagger', blend: 0.16, face: 'pained' }
    }
    if (r?.kind === 'flinch') {
      const motion = clip(this.hit.kind)
      motion.sample(clamp(this.since / this.hit.length, 0, 1) * motion.length, this.want)
      return { key: `flinch${this.blows}`, blend: 0.025, face: 'pained' }
    }

    if (f.attack) return this.attacking(f.attack, w, m)

    if (r && r.blockstun > 0) {
      pose(standing(blockStance(w, clamp(r.blockstun / 0.25, 0, 1))))
      return { key: 'blocked', blend: 0.02, face: 'pained' }
    }
    if (m.mode === 'dash') {
      const facing = yawToDir(m.yaw)
      const speed = Math.max(0.1, hypot(m.velocity.x, m.velocity.z))
      const ahead = (m.velocity.x * facing.x + m.velocity.z * facing.z) / speed
      const right = (-m.velocity.x * facing.z + m.velocity.z * facing.x) / speed
      const name = ahead < -0.6 ? 'dodge-back' : Math.abs(right) > 0.6 ? (right > 0 ? 'dodge-left~' : 'dodge-left') : 'dash'
      play(name, m.modeTime)
      this.weaponArms(w, 1)
      return { key: name, blend: 0.04, face: 'focused' }
    }
    if (m.mode === 'slide') {
      play('slide', this.since)
      this.weaponArms(w, 1)
      return { key: 'slide', blend: 0.1, face: 'focused' }
    }
    if (!m.grounded) {
      const up = m.velocity.y > 0.5
      play(up ? 'rise' : 'fall', this.since)
      this.weaponArms(w, up ? 1 : 0)
      return { key: up ? 'rise' : 'fall', blend: up ? 0.08 : 0.22, face: 'focused' }
    }

    // On their feet.
    const facing = yawToDir(m.yaw)
    const ahead = m.velocity.x * facing.x + m.velocity.z * facing.z
    const right = -m.velocity.x * facing.z + m.velocity.z * facing.x
    const speed = hypot(ahead, right)
    const guarding = c.guarding
    const calm = !guarding && !this.threatened()
    if (speed > 0.35) {
      this.stride = (this.stride + dt / cycleTime(speed)) % 1
      const run = smoothstep(2.6, 5, speed)
      const step = gaitPose(speed, this.stride, Math.atan2(-right, ahead), MOVE_STYLES[this.style], guarding ? 0.5 : 0.2 * (1 - run))
      const g = guarding ? blockStance(w).body : guardStance(w).body
      const sway = Math.sin(this.stride * Math.PI * 2)
      const hold = run > 0.5 && !guarding ? carry(w, 1, sway) : { armR: g.armR, armL: g.armL }
      // Someone on guard keeps their shoulders turned, whatever their feet do.
      const turned = guarding || run < 0.5 ? { turn: mix(step.turn, g.turn, 0.7), spine: mix(step.spine, g.spine, 0.7) } : {}
      pose(mergePose(step, { ...turned, ...hold }))
      return { key: guarding ? 'guard-walk' : run > 0.5 ? 'run' : 'walk', blend: 0.16, face: calm ? 'neutral' : 'focused' }
    }
    if (guarding) {
      pose(standing(blockStance(w)))
      return { key: 'guard', blend: c.guardTime < 0.2 ? 0.06 : 0.14, face: 'focused' }
    }
    if (calm) {
      const breath = Math.sin(this.game.time.elapsed * 1.7 + this.entity)
      pose(
        mergePose(
          {
            hips: [0, -0.02 + breath * 0.004, 0],
            turn: [1, -10, 0],
            spine: [3 - breath, 6, 0],
            legR: { at: [0.11, 0, -0.06], foot: [0, 22, 0] },
            legL: { at: [0.09, 0, 0.08], foot: [0, 6, 0] },
          },
          atEase(w),
        ),
      )
      return { key: 'calm', blend: 0.5, face: 'neutral' }
    }
    pose(standing(guardStance(w, this.game.time.elapsed * 2.6 + this.entity * 1.7)))
    return { key: 'ready', blend: 0.2, face: 'focused' }
  }

  private attacking(run: AttackRun, w: string, m: MotorData): Aim {
    const { move } = run
    if (run !== this.run) {
      this.run = run
      this.runs++
    }
    const s = attackPose(move, run.frame, w, !m.grounded && move.volumes.some((x) => x.kind !== 'burst'))
    makePose(standing(s), this.want)
    if (s.settle > 0) {
      makePose(standing(guardStance(w)), this.other)
      blendPose(this.want, this.want, this.other, s.settle)
    }
    return {
      key: `attack${this.runs}`,
      blend: Math.min(0.1, (move.windup * 0.62) / 60),
      face: run.phase === 'active' ? 'shout' : 'furious',
    }
  }

  /** Lay the weapon hold over a clip that knows nothing about weapons. */
  private weaponArms(w: string, run: number) {
    if (holds[w]?.bare) return
    makePose(carry(w, run), this.other)
    const h = holds[w]
    const both = h.dual || (run < 0.5 && h.second !== null)
    blendPose(this.want, this.want, this.other, 1, h.left ? ARM_L : both ? ARMS : ARM_R)
  }

  private threatened(): boolean {
    const combat = this.game.service('combat') as Combat
    return (
      combat.near(this.game.world.need(this.entity, Transform).position, 16, (e) => e !== this.entity && combat.hostile(this.entity, e))
        .length > 0
    )
  }
}

const mix = (a: PoseDef['turn'], b: PoseDef['turn'], t: number) =>
  [0, 1, 2].map((i) => lerp(a?.[i] ?? 0, b?.[i] ?? 0, t)) as unknown as NonNullable<PoseDef['turn']>
const mask = (...ranges: [number, number][]) =>
  Float32Array.from({ length: BODY_BONES }, (_, i) => (ranges.some(([a, b]) => i >= a && i <= b) ? 1 : 0))
// Shoulder, upper arm, forearm, and hand on each side.
const ARM_L = mask([9, 12])
const ARM_R = mask([13, 16])
const ARMS = mask([9, 16])

/** Keeps every fighter's body up to date. */
export function duelists(ctx: DemoContext): { list: Duelist[]; add(entity: Entity, who: CastName, style?: string): Duelist } {
  const list: Duelist[] = []
  ctx.game.system('update', Order.update.anim, 'duelists', (dt) => {
    for (let i = list.length - 1; i >= 0; i--) {
      if (!ctx.game.world.exists(list[i].entity)) {
        list[i].dispose()
        list.splice(i, 1)
      } else list[i].update(dt)
    }
  })
  return {
    list,
    add(entity, who, style) {
      const d = new Duelist(ctx, entity, who, style)
      list.push(d)
      return d
    },
  }
}
