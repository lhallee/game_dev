import { type Game, hypot, yawOf } from '@gf/core'
import { poseOf, sketchProp, type TownPlan, type TownProp } from '@gf/world'
import { Vector3 } from 'three'

/** What people do at something that stands about in a town. */
export interface Use {
  /** The clip it takes: 'sit', 'hammer', 'warm-hands'. */
  act: string
  /** The activities it suits: 'work', 'rest', 'eat', 'socialize', 'pray', 'study'. */
  for: readonly string[]
  /** Whose work this is, when it's for `work`. */
  trade?: string
}

const seat: Use = { act: 'sit', for: ['rest', 'eat', 'socialize'] }
const warm: Use = { act: 'warm-hands', for: ['rest', 'socialize'] }
const prayer: Use = { act: 'pray', for: ['pray'] }

/**
 * What the things in towns are for, by the name of the prop. A game adds its
 * own the same way:
 *
 *   uses.set('loom', { act: 'crank', for: ['work'], trade: 'weaver' })
 */
export const uses = new Map<string, Use>([
  ['bench', seat],
  ['log-seat', seat],
  ['chair', seat],
  ['stool', seat],
  ['campfire', warm],
  ['brazier', warm],
  ['shrine', prayer],
  ['altar', prayer],
  ['grave', prayer],
  ['notice-board', { act: 'think', for: ['study', 'rest'] }],
  ['anvil', { act: 'hammer', for: ['work'], trade: 'smith' }],
  ['grindstone', { act: 'crank', for: ['work'], trade: 'smith' }],
  ['chopping-block', { act: 'chop', for: ['work'], trade: 'woodcutter' }],
  ['woodpile', { act: 'gather', for: ['work'], trade: 'woodcutter' }],
  ['cook-pot', { act: 'stir', for: ['work'], trade: 'cook' }],
  ['drying-rack', { act: 'gather', for: ['work'], trade: 'fisher' }],
  ['laundry', { act: 'gather', for: ['work'], trade: 'washer' }],
  ['trough', { act: 'gather', for: ['work'], trade: 'farmer' }],
  ['well', { act: 'crank', for: ['work'], trade: 'farmer' }],
])

/** One place at a prop, on ground that is known. */
export interface Station {
  at: Vector3
  yaw: number
  use: Use
}

const p = new Vector3()

/** Where people stand or sit to use a prop, or null while the ground under it isn't loaded. Empty if it has no use. */
export function stationsOf(prop: TownProp, heightAt: (x: number, z: number) => number): Station[] | null {
  const use = uses.get(prop.prop)
  if (!use) return []
  const pose = poseOf(prop, heightAt)
  if (!pose) return null
  const { anchors, box } = sketchProp(prop)
  const out: Station[] = []
  if (use.act === 'sit') {
    for (const a of anchors) {
      if (a.kind !== 'sit') continue
      const at = new Vector3(...a.at).applyMatrix4(pose.matrix)
      p.set(...(a.dir ?? [0, 0, -1])).applyQuaternion(pose.quaternion)
      out.push({ at, yaw: yawOf(p.x, p.z), use })
    }
    return out
  }
  // The front of a prop is its -Z side. Someone at work stands there and faces it.
  const place = anchors.find((a) => a.kind === 'interact')?.at ?? [0, 0, box[1] - 0.45]
  const at = new Vector3(...place).applyMatrix4(pose.matrix)
  at.y = heightAt(at.x, at.z)
  if (Number.isNaN(at.y)) return null
  return [{ at, yaw: yawOf(pose.position.x - at.x, pose.position.z - at.z), use }]
}

/** Props this close to the player can be used, in meters. */
const REACH = 130

/** Lets the people near the player sit on the benches, work at the anvils, and warm their hands at the fires that a town has. */
export class TownSpots {
  private readonly game: Game
  private readonly added = new Map<TownProp, (() => void)[]>()
  /** Whatever has been smashed is no use anymore. */
  private readonly broken: Vector3[] = []
  /** Where everything was looked over last. */
  private from = { plans: null as readonly TownPlan[] | null, x: 0, z: 0 }

  constructor(game: Game) {
    this.game = game
    const smashed = ({ at }: { at: Vector3 }) => {
      this.broken.push(at.clone())
      if (this.broken.length > 200) this.broken.shift()
      for (const [prop] of this.added) if (hypot(prop.x - at.x, prop.z - at.z) < 0.9) this.drop(prop)
    }
    game.events.on('structure:break', smashed)
    game.events.on('game:load', () => {
      this.broken.length = 0
    })
  }

  /** Keep up with where the player is. */
  update(plans: readonly TownPlan[], x: number, z: number) {
    const { from } = this
    // There's nothing new to find within a step or two.
    if (from.plans === plans && hypot(from.x - x, from.z - z) < 2) return
    this.from = { plans, x, z }
    const { spots } = this.game.service('ai').life
    const land = this.game.service('land')
    for (const [prop] of this.added) if (hypot(prop.x - x, prop.z - z) > REACH * 1.25) this.drop(prop)
    for (const plan of plans) {
      if (hypot(plan.site.x - x, plan.site.z - z) > plan.radius + REACH + 60) continue
      for (const prop of plan.props) {
        if (!uses.has(prop.prop) || this.added.has(prop) || hypot(prop.x - x, prop.z - z) > REACH) continue
        if (this.broken.some((b) => hypot(prop.x - b.x, prop.z - b.z) < 0.9)) continue
        const stations = stationsOf(prop, (px, pz) => land.heightAt(px, pz))
        if (stations)
          this.added.set(
            prop,
            stations.map((s) => spots.add({ at: s.at, yaw: s.yaw, act: s.use.act, for: s.use.for })),
          )
        // The ground there hasn't arrived yet.
        else this.from.plans = null
      }
    }
  }

  private drop(prop: TownProp) {
    for (const remove of this.added.get(prop) ?? []) remove()
    this.added.delete(prop)
  }
  clear() {
    for (const prop of [...this.added.keys()]) this.drop(prop)
    this.from.plans = null
  }
}
