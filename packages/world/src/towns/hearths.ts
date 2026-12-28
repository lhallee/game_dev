import { hashString } from '@gf/core'
import type { Anchor } from '@gf/procgen'
import { type Quaternion, Vector3 } from 'three'

/** What this needs from `@gf/vfx`, which knows about worlds and so can't be imported here. */
export interface Effects {
  play(id: string, o: object): { kill(): void }
  spawn(o: object): { light(o: object): unknown; kill(): void }
}

/** Something that stands in a town and may smoke, burn, or shine. */
export interface Hearth {
  id: string
  position: Vector3
  quaternion: Quaternion
  anchors: readonly Anchor[]
  /** Footprint of a house: least x and z, then greatest. Null for something that stands outdoors. */
  walls: readonly [number, number, number, number] | null
}
interface Spark {
  id: string
  distance: number
  at: Vector3
  power: number
}
type Burning = Map<string, { kill(): void }>

/**
 * Smoke over the nearest chimneys, fire in the nearest hearths, and light
 * around the nearest lamps once it's dark. There are only a few of each at a
 * time. The rest of the town glows through its windows, which costs nothing.
 */
export class Hearths {
  private readonly vfx: Effects
  private readonly smoke: Burning = new Map()
  private readonly fires: Burning = new Map()
  private readonly lamps: Burning = new Map()

  constructor(vfx: Effects) {
    this.vfx = vfx
  }

  /** `dark` is 0 by day and 1 on a dark night. */
  update(eye: Vector3, dark: number, near: Iterable<Hearth>, most: { smoke: number; fires: number; lamps: number }) {
    const { vfx } = this
    const smoke: Spark[] = []
    const fires: Spark[] = []
    const lamps: Spark[] = []
    for (const h of near) {
      const vents = h.anchors.filter((a) => a.kind === 'smoke')
      const roll = hashString(h.id)
      // Not every hearth is lit, and one column is enough for a house with many smoke holes.
      const vent = h.walls && roll % 5 < 3 ? vents[(roll >>> 8) % vents.length] : undefined
      const burns = h.anchors.some((a) => a.kind === 'flame')
      // Light goes through walls, so a fire indoors only burns for someone who is in there or at the door.
      const shown = !h.walls || inside(h.walls, eye.clone().sub(h.position).applyQuaternion(h.quaternion.clone().invert()))
      for (const [i, a] of h.anchors.entries()) {
        const list = a === vent ? smoke : a.kind === 'flame' && shown ? fires : a.kind === 'light' && dark > 0.3 && !burns ? lamps : null
        if (!list) continue
        const at = new Vector3(...a.at).applyQuaternion(h.quaternion).add(h.position)
        const distance = at.distanceTo(eye)
        if (distance < (list === smoke ? 230 : 70)) list.push({ id: `${h.id}#${i}`, distance, at, power: a.power ?? 0.5 })
      }
    }
    keep(this.smoke, smoke, most.smoke, (s) => vfx.play('chimney-smoke', { at: s.at, scale: 0.7 + s.power * 0.8 }))
    keep(this.fires, fires, most.fires, (s) => vfx.play('campfire', { at: s.at, scale: s.power }))
    keep(this.lamps, lamps, most.lamps, (s) => {
      const fx = vfx.spawn({ at: s.at, seconds: Number.POSITIVE_INFINITY, palette: 'fire' })
      fx.light({ bright: Math.min(1, 0.25 + s.power * 0.12), reach: 11, flicker: 0.25, priority: 0 })
      return fx
    })
  }

  clear() {
    for (const on of [this.smoke, this.fires, this.lamps]) {
      for (const fx of on.values()) fx.kill()
      on.clear()
    }
  }
}

const inside = ([x0, z0, x1, z1]: readonly [number, number, number, number], p: Vector3) =>
  p.x > x0 - 0.8 && p.x < x1 + 0.8 && p.z > z0 - 0.8 && p.z < z1 + 0.8

/** Keep the nearest few going. Those already going get to stay a little longer, so that they don't take turns. */
function keep(on: Burning, list: Spark[], most: number, start: (s: Spark) => { kill(): void }) {
  const cost = (s: Spark) => s.distance * (on.has(s.id) ? 0.8 : 1)
  const best = new Map(
    list
      .sort((a, b) => cost(a) - cost(b))
      .slice(0, most)
      .map((s) => [s.id, s]),
  )
  for (const [id, fx] of on)
    if (!best.has(id)) {
      fx.kill()
      on.delete(id)
    }
  for (const [id, s] of best) if (!on.has(id)) on.set(id, start(s))
}
