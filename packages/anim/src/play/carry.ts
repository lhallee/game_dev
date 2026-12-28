import { ease } from '@gf/core'
import { Box3, type Object3D, Quaternion, Vector3 } from 'three'
import type { Side } from '../bones.ts'
import type { Hold } from '../clip/swing.ts'
import type { Rig, SocketName } from '../rig/skeleton.ts'

/**
 * Where a weapon is. `ready` is in the hand, `rest` is put away for a walk or
 * a talk, and `stowed` leaves both hands free, for climbing and swimming.
 */
export type Carrying = 'ready' | 'rest' | 'stowed'

/** Where something goes at rest: to the hip, across the back with the handle or the head up, or it stays in the hand, held upright. */
export type RestingPlace = 'hip' | 'back' | 'head-up' | 'hand'
export const placeOf = (h: Hold): RestingPlace =>
  h.carry ?? (h.grip === 'pole' ? 'hand' : h.grip === 'bow' || h.weight > 0.45 ? 'back' : 'hip')

/** Whether a weapon held like this is in the hand. */
export const inHand = (c: Carrying, h: Hold) => c === 'ready' || (c === 'rest' && placeOf(h) === 'hand')

/** Scabbards, by the weapon they belong to. */
const cases = new WeakMap<Object3D, Object3D>()
/** Give a weapon its scabbard. It hangs where the weapon goes at rest, and stays there while the weapon is out. */
export function fitSheath<T extends Object3D>(weapon: T, sheath: Object3D | null): T {
  if (sheath) cases.set(weapon, sheath)
  else cases.delete(weapon)
  return weapon
}
export const sheathOf = (weapon: Object3D): Object3D | null => cases.get(weapon) ?? null

interface Spot {
  socket: SocketName
  at: Vector3
  turn: Quaternion
}
interface Item {
  object: Object3D
  side: Side
  /** Its length as it was made. Fast blades stretch from there. */
  long: number
  hand: Spot
  /** At rest, and with both hands free. */
  rest: Spot
  stowed: Spot
  now: Spot
  off: () => void
  /** Where it came from, as seen from where it is going, and how much of the way is left. */
  readonly at: Vector3
  readonly turn: Quaternion
  left: number
  seconds: number
  sheath: { object: Object3D; off: () => void } | null
}

const box = new Box3()
const p = new Vector3()
const q = new Quaternion()
const p2 = new Vector3()
const q2 = new Quaternion()
const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)
const Z = new Vector3(0, 0, 1)
const turned = (axis: Vector3, a: number) => new Quaternion().setFromAxisAngle(axis, a)

/**
 * The things someone carries, and where on the body each of them is. Things
 * change places in a short slide, so a blade is seen going into its scabbard.
 */
export class Carried {
  readonly items: Item[] = []
  private readonly rig: Rig
  private shown = true

  constructor(rig: Rig) {
    this.rig = rig
  }

  /**
   * Hand over what is carried, right hand first. `clothes` is how thick they
   * are around the body, in meters, and `k` the body's size next to 1.7 m.
   */
  take(objects: readonly (Object3D | null)[], hold: Hold, carrying: Carrying, clothes: number, k: number) {
    this.drop()
    const place = placeOf(hold)
    objects.forEach((object, i) => {
      if (!object) return
      object.removeFromParent()
      const shield = i === 1 && hold.shield === true
      const side: Side = i === 1 || hold.grip === 'bow' ? 'left' : 'right'
      const hand: Spot = { socket: side === 'left' ? 'handL' : 'handR', at: object.position.clone(), turn: object.quaternion.clone() }
      const [low, high] = this.ends(object, hold)
      const away = shield ? this.behind(clothes, k) : this.spot(place === 'hand' ? 'head-up' : place, side, low, high, clothes, k)
      // However it sits in the hand, it lies along the same line on the body.
      away.at.add(p.copy(hand.at).applyQuaternion(away.turn))
      away.turn.multiply(hand.turn)
      const item: Item = {
        object,
        side,
        long: object.scale.y,
        hand,
        // A sentry keeps the spear in the hand and the shield on the arm.
        rest: place === 'hand' ? hand : away,
        stowed: away,
        now: hand,
        off: () => {},
        at: new Vector3(),
        turn: new Quaternion(),
        left: 0,
        seconds: 1,
        sheath: null,
      }
      const sheath = sheathOf(object)
      if (sheath && place === 'hip') {
        sheath.position.copy(item.rest.at)
        sheath.quaternion.copy(item.rest.turn)
        item.sheath = { object: sheath, off: this.rig.attach(sheath, item.rest.socket) }
      }
      this.items.push(item)
      this.put(item, this.spotFor(item, carrying))
    })
    this.show(this.shown)
  }
  drop() {
    for (const i of this.items) {
      i.off()
      i.sheath?.off()
      i.object.visible = true
      i.object.scale.y = i.long
      i.object.position.copy(i.hand.at)
      i.object.quaternion.copy(i.hand.turn)
    }
    this.items.length = 0
  }

  /** Everything goes where it belongs, on its way for `seconds`. */
  move(to: Carrying, seconds: number) {
    const { rig } = this
    for (const i of this.items) {
      const spot = this.spotFor(i, to)
      if (spot === i.now) continue
      // Where it is now, in the space of the place it is going to.
      rig.socketAt(i.now.socket, p, q)
      p.add(p2.copy(i.object.position).applyQuaternion(q))
      q.multiply(i.object.quaternion)
      rig.socketAt(spot.socket, p2, q2)
      q2.invert()
      i.at.copy(p.sub(p2).applyQuaternion(q2))
      i.turn.copy(q2.multiply(q))
      this.put(i, spot)
      i.seconds = i.left = seconds
      this.slide(i)
    }
  }
  private spotFor(i: Item, c: Carrying) {
    return c === 'ready' ? i.hand : c === 'rest' ? i.rest : i.stowed
  }
  private put(i: Item, spot: Spot) {
    i.off()
    i.off = this.rig.attach(i.object, spot.socket)
    i.now = spot
    i.left = 0
    i.object.scale.y = i.long
    i.object.position.copy(spot.at)
    i.object.quaternion.copy(spot.turn)
  }
  update(dt: number) {
    for (const i of this.items) {
      if (i.left <= 0) continue
      i.left = Math.max(0, i.left - dt)
      this.slide(i)
    }
  }
  private slide(i: Item) {
    const k = ease('quadInOut', 1 - i.left / Math.max(1e-3, i.seconds))
    i.object.position.lerpVectors(i.at, i.now.at, k)
    i.object.quaternion.slerpQuaternions(i.turn, i.now.turn, k)
  }

  show(on: boolean) {
    this.shown = on
    for (const i of this.items) {
      i.object.visible = on
      if (i.sheath) i.sheath.object.visible = on
    }
  }

  /** Meters from the grip to both ends. */
  private ends(o: Object3D, hold: Hold): [low: number, high: number] {
    box.setFromObject(o)
    return box.isEmpty() ? [-0.2, hold.length] : [box.min.y, box.max.y]
  }

  private get back() {
    return this.rig.shape.sockets.find((s) => s.name === 'back')
  }
  /** Where on the body something goes, so that it clears the clothes, the shoulder, and the ground. */
  private spot(place: RestingPlace, side: Side, low: number, high: number, clothes: number, k: number): Spot {
    if (place === 'hip')
      // The guard sits at the belt and the handle in front of it. The tip swings a little outward, past the coat.
      return { socket: side === 'left' ? 'hipR' : 'hip', at: new Vector3(clothes + 0.022 * k, -0.1 * k, 0), turn: turned(Z, -0.12) }
    // One end stands up behind the right shoulder. The socket's +Y runs from there down to the left hip.
    const flip = place === 'head-up'
    const [up, down] = flip ? [high, -low] : [-low, high]
    const { back, rig } = this
    // Long things ride higher, so that they don't drag.
    const room = back ? (rig.shape.bindP[back.bone * 3 + 1] + back.at.y - 0.16 * k) / 0.85 : 1.2 * k
    const at = new Vector3(0, Math.min(up - 0.34 * k, room - down), clothes + 0.03 * k)
    // Flat against the back, with the edge away from the neck.
    const turn = turned(Y, flip ? -Math.PI / 2 : Math.PI / 2)
    return { socket: 'back', at, turn: flip ? turn.premultiply(turned(Z, Math.PI)) : turn }
  }
  /** A shield hangs upright, facing backward. */
  private behind(clothes: number, k: number): Spot {
    const turn = this.back?.turn.clone().invert() ?? new Quaternion()
    const at = new Vector3(0, -0.02 * k, clothes + 0.08 * k).applyQuaternion(turn)
    return { socket: 'back', at, turn: turn.multiply(turned(Y, Math.PI)) }
  }
}

/** How far a hand held upright at someone's side is from their hips: right, up, and forward, for a body 1.7 m tall. */
export const UPRIGHT = [0.29, 0.1, 0.17] as const
/** A hair off vertical, away from the face. */
export const uprightTurn = turned(X, -0.05).multiply(turned(Z, -0.05))
