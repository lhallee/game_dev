import { clamp, DEG, type Entity, hypot, lerp, simplex2, Transform, type TransformData, yawOf } from '@gf/core'
import { Layer } from '@gf/physics'
import { Vector3 } from 'three'
import { comfort } from './comfort.ts'
import { focusOf } from './follow.ts'
import { easeInOut, lookFrom, type Pose } from './pose.ts'
import type { CameraService, Rig } from './service.ts'

/**
 * A place in the world, an entity to stay with, or a function that finds the
 * place each frame. An offset turns with the entity it belongs to.
 */
export type Anchor = Vector3 | Entity | { entity: Entity; offset: Vector3 } | (() => Vector3)

/** One take. Give the end positions to make it move. */
export interface Shot {
  from: Anchor
  to?: Anchor
  /** What to look at, and where that ends up. */
  look: Anchor
  lookTo?: Anchor
  seconds: number
  fov?: number
  fovTo?: number
  /** Tilt in degrees. A few make a scene uneasy. */
  dutch?: number
  dutchTo?: number
  /** Sway of a person holding the camera, 0..1. */
  handheld?: number
  /** Seconds to blend from the previous shot. 0, the default, cuts. */
  blend?: number
  ease?: (t: number) => number
  /** Called when it begins, for a line of dialogue or a roar. */
  begin?: () => void
}

const a = new Vector3()
const b = new Vector3()
const from = new Vector3()
const look = new Vector3()

/** Plays shots one after another. Usually started with `playShots`. */
export class ShotRig implements Rig {
  readonly shots: readonly Shot[]
  private index = -1
  private time = 0
  private clock = 0
  private readonly held: Pose
  private readonly now: Pose
  private readonly cam: CameraService
  onEnd: (() => void) | null = null

  constructor(cam: CameraService, shots: readonly Shot[]) {
    this.cam = cam
    this.shots = shots
    this.held = { position: new Vector3(), quaternion: cam.steady.quaternion.clone(), fov: 45 }
    this.now = { position: new Vector3(), quaternion: cam.steady.quaternion.clone(), fov: 45 }
  }

  update(dt: number, out: Pose) {
    this.clock += dt
    if (this.index < 0) this.next()
    else this.time += dt
    while (this.time >= this.shots[this.index].seconds && this.index < this.shots.length - 1) {
      this.time -= this.shots[this.index].seconds
      this.next(this.time)
    }
    const s = this.shots[this.index]
    if (this.time >= s.seconds && this.onEnd) {
      const end = this.onEnd
      this.onEnd = null
      end()
    }
    const t = (s.ease ?? easeInOut)(Math.min(1, this.time / Math.max(1e-3, s.seconds)))
    resolve(this.cam, s.from, from)
    if (s.to !== undefined) from.lerp(resolve(this.cam, s.to, a), t)
    resolve(this.cam, s.look, look)
    if (s.lookTo !== undefined) look.lerp(resolve(this.cam, s.lookTo, b), t)

    const sway = (s.handheld ?? 0) * comfort.motion
    if (sway > 0) {
      const c = this.clock
      const reach = from.distanceTo(look)
      look.x += (simplex2(c * 0.7, 3) * 0.018 + simplex2(c * 2.1, 7) * 0.006) * reach * sway
      look.y += (simplex2(c * 0.6, 11) * 0.014 + simplex2(c * 2.4, 13) * 0.006) * reach * sway
      from.x += simplex2(c * 0.5, 17) * 0.05 * sway
      from.y += simplex2(c * 0.45, 19) * 0.05 * sway
    }
    const roll = lerp(s.dutch ?? 0, s.dutchTo ?? s.dutch ?? 0, t) + simplex2(this.clock * 0.4, 23) * 0.8 * sway
    this.now.position.copy(from)
    lookFrom(from, look, roll * DEG, this.now.quaternion)
    const fov = s.fov ?? 42
    this.now.fov = lerp(fov, s.fovTo ?? fov, t)

    const blend = s.blend ?? 0
    const k = blend > 0 && this.index > 0 ? easeInOut(this.time / blend) : 1
    out.position.lerpVectors(this.held.position, this.now.position, k)
    out.quaternion.slerpQuaternions(this.held.quaternion, this.now.quaternion, k)
    out.fov = lerp(this.held.fov, this.now.fov, k)
  }

  private next(time = 0) {
    this.held.position.copy(this.now.position)
    this.held.quaternion.copy(this.now.quaternion)
    this.held.fov = this.now.fov
    this.index++
    this.time = time
    this.shots[this.index].begin?.()
  }
}

function resolve(cam: CameraService, at: Anchor, out: Vector3): Vector3 {
  if (at instanceof Vector3) return out.copy(at)
  if (typeof at === 'function') return out.copy(at())
  if (typeof at === 'number') {
    const box = focusOf(cam, at)
    return box ? out.copy(box.center) : out
  }
  const t = cam.game.world.get(at.entity, Transform)
  return t ? out.copy(at.offset).applyQuaternion(t.viewQuaternion).add(t.viewPosition) : out
}

export interface ShotPlay {
  /** Resolves when the last shot ends or `stop` is called. */
  done: Promise<void>
  /** Cut it short and hand the view back. */
  stop(): void
}

/**
 * Play a series of shots, then hand the view back to the player.
 *
 *   playShots(cam, [
 *     { from: gateTop, to: gateLow, look: gate, seconds: 3, fov: 35 },
 *     { from: { entity: king, offset: new Vector3(0.6, 1.7, -2) }, look: king, seconds: 2, handheld: 0.6 },
 *   ])
 */
export function playShots(cam: CameraService, shots: readonly Shot[], o: { blendIn?: number; blendOut?: number } = {}): ShotPlay {
  if (!shots.length) return { done: Promise.resolve(), stop() {} }
  const rig = new ShotRig(cam, shots)
  const release = cam.push(rig, { seconds: o.blendIn ?? 0 })
  let finish = () => {}
  const done = new Promise<void>((resolve) => {
    finish = resolve
  })
  const stop = () => {
    rig.onEnd = null
    release({ seconds: o.blendOut ?? 0.9 })
    finish()
  }
  rig.onEnd = stop
  return { done, stop }
}

/**
 * Introduce something fearsome: a low look up its body, a slow turn around
 * its head, then a wide view that shows how small the player is next to it.
 * Works for any size, picks the side with a clear view, and ends with the
 * player's camera facing it.
 */
export function bossIntro(
  cam: CameraService,
  boss: Entity,
  o: {
    seconds?: number
    begin?: () => void
    /** Time to show its name. Hears on which side of the picture the player is going to stand, so the name can go on the other. */
    reveal?: (player?: 'left' | 'right') => void
    /** Meters from its middle to its furthest limb or snout. For anything longer than it's tall, or the camera would start under its belly. */
    reach?: number
    /** Where its head is right now, if that's not above its middle. The camera follows it, and stands where it's looking. */
    head?: () => Vector3
    /** Meters from its feet to its highest point, if that's more than it is tall for locking on. */
    top?: number
    /** Share of the picture that a film bar covers at the top, and another at the bottom. */
    bars?: number
  } = {},
): ShotPlay {
  const { world } = cam.game
  const t = world.get(boss, Transform)
  const box = focusOf(cam, boss)
  if (!t || !box) return { done: Promise.resolve(), stop() {} }
  const seconds = o.seconds ?? 5
  const { half } = box
  const center = box.center.clone()
  const reach = o.reach ?? 0
  const head = o.head?.().clone() ?? center.clone().setY(center.y + half * 0.75)
  const feet = center.y - half
  const player = cam.target === null ? undefined : world.get(cam.target, Transform)

  // Its face is what we want to see. Most turn to whoever comes, but something that lies asleep may look the other way.
  const ahead = new Vector3(0, 0, -1).applyQuaternion(t.viewQuaternion).setY(0)
  if (o.head && hypot(head.x - center.x, head.z - center.z) > half * 0.5) ahead.subVectors(head, center).setY(0)
  else if (player) ahead.subVectors(player.viewPosition, t.viewPosition).setY(0)
  if (ahead.lengthSq() < 0.01) ahead.set(0, 0, 1)
  ahead.normalize()
  const side = new Vector3(-ahead.z, 0, ahead.x)
  const physics = cam.game.maybe('physics')
  const place = (forward: number, across: number, height: number) =>
    center
      .clone()
      .addScaledVector(ahead, forward)
      .addScaledVector(side, across)
      .setY(feet + height)
  const seen = (p: Vector3) => !physics || physics.clear(p, head, { layers: Layer.terrain | Layer.static, ignore: boss })

  const far = Math.max(half * 2.6 + 1.6, reach * 1.1 + half * 2 + 1)
  let sign = 1
  if (!seen(place(far, far * 0.35, 0.5)) && seen(place(far, -far * 0.35, 0.5))) sign = -1
  const clear = (p: Vector3, face = head) => {
    if (!physics) return p
    // Pull a blocked camera in until it can see the head.
    const d = p.clone().sub(face)
    const length = d.length()
    const h = physics.sphereCast(face, 0.3, d.divideScalar(length), length, { layers: Layer.terrain | Layer.static, ignore: boss })
    return h ? face.clone().addScaledVector(d, Math.max(half * 0.8, h.distance - 0.2)) : p
  }

  // Either of them may be walking, so each point keeps its place next to the one it belongs to.
  const beside = (who: TransformData, p: Vector3): Anchor => {
    const off = p.clone().sub(who.viewPosition)
    const now = new Vector3()
    return () => now.copy(who.viewPosition).add(off)
  }

  const headNow: Anchor = o.head ?? beside(t, head)
  /** Which shoulder of the player the last shot looks over. Settled for good when the name appears, which goes on the other side. */
  let way = sign
  let settle = () => {}
  const near = Math.max(half * 1.5, 1.4, reach + half * 0.5)
  const shots: Shot[] = [
    {
      from: beside(t, clear(place(far * 0.8, far * 0.3 * sign, Math.max(0.35, half * 0.16)))),
      to: beside(t, clear(place(far * 0.72, far * 0.24 * sign, Math.max(0.5, half * 0.3)))),
      look: beside(t, center.clone().setY(feet + half * 0.5)),
      lookTo: headNow,
      seconds: seconds * 0.38,
      fov: 38,
      dutch: 5 * sign,
      dutchTo: 1.5 * sign,
      handheld: 0.5,
      begin: o.begin,
    },
    {
      from: beside(t, clear(place(near, near * 0.95 * sign, half * 1.62))),
      to: beside(t, clear(place(near * 1.15, near * 0.35 * sign, half * 1.7))),
      look: headNow,
      seconds: seconds * 0.27,
      fov: 33,
      fovTo: 30,
      handheld: 0.8,
      begin: () => {
        settle()
        o.reveal?.(player && (way > 0 ? 'right' : 'left'))
      },
    },
  ]
  if (player) {
    const p = player.viewPosition
    // The player's own camera waits behind the cut, already facing it.
    const face = () => cam.face(yawOf(t.viewPosition.x - p.x, t.viewPosition.z - p.z), 2 * DEG)
    /** From behind the player and low, so both are in the picture and their sizes compare. Looks over the better shoulder, unless that's settled. */
    const over = (settled: boolean): Pick<Shot, 'from' | 'to' | 'look' | 'fov'> => {
      const middle = (focusOf(cam, boss) ?? box).center.clone()
      const face = o.head?.().clone() ?? middle.clone().setY(middle.y + half * 0.75)
      const floor = middle.y - half
      const away = new Vector3().subVectors(p, middle).setY(0)
      if (away.lengthSq() < 0.01) away.copy(ahead)
      away.normalize()
      const across = new Vector3(-away.z, 0, away.x)
      let aside = 0.9 + half * 0.12
      const stand = (way: number, further = 0) =>
        clear(
          p
            .clone()
            .addScaledVector(away, 3 + half * 0.7 + further)
            .addScaledVector(across, aside * way)
            .setY(p.y + 1.1 + further * 0.57),
          face,
        )
      // The player must not stand in front of its face, so take the side that keeps them further apart.
      const apart = (way: number) => {
        const from = stand(way)
        const x = (face.x - from.x) * (p.z - from.z) - (face.z - from.z) * (p.x - from.x)
        return Math.min(12 * DEG, Math.abs(x) / (hypot(face.x - from.x, face.z - from.z) * hypot(p.x - from.x, p.z - from.z) || 1))
      }
      if (!settled && apart(-way) > apart(way) + 2 * DEG) way = -way
      // It may have walked behind them since. Then step further aside.
      for (let k = 0; k < 5 && apart(way) < 9 * DEG; k++) aside *= 1.3
      const eye = stand(way)
      // Fit the player's feet at the bottom of the frame and the top of the boss at the top.
      const low = Math.atan2(p.y - 0.15 - eye.y, hypot(p.x - eye.x, p.z - eye.z))
      const top = Math.max(middle.y + half, floor + (o.top ?? 0)) + half * 0.05
      const high = Math.atan2(top - eye.y, hypot(middle.x - eye.x, middle.z - eye.z))
      const open = 1 - 2 * (o.bars ?? 0)
      const look = middle.lerp(p, 0.25)
      look.y = eye.y + Math.tan((low + high) / 2) * hypot(look.x - eye.x, look.z - eye.z)
      return {
        from: beside(player, eye),
        to: beside(player, stand(way, 0.7)),
        look: beside(t, look),
        fov: clamp((2 * Math.atan(Math.tan(((high - low) / 2) * 1.12) / open)) / DEG, 34, 70),
      }
    }
    settle = () => void over(false)
    const last: Shot = {
      ...over(false),
      seconds: seconds * 0.35,
      handheld: 0.3,
      // Both may have moved since the introduction began.
      begin: () => {
        Object.assign(last, over(true))
        face()
      },
    }
    shots.push(last)
    face()
  }
  return playShots(cam, shots, { blendIn: 0, blendOut: 1.1 })
}
