import { Combatant, type CombatantData } from '@gf/combat'
import { type Entity, type Game, Player, Transform, type TransformData } from '@gf/core'
import { Motor, type MotorData } from '@gf/movement'
import type { Mind } from './brain/mind.ts'

/** Someone the AI can perceive, bump into, or fight: anything with a body that moves or can be hurt. */
export interface Being {
  entity: Entity
  t: TransformData
  motor: MotorData | undefined
  body: CombatantData | undefined
  mind: Mind | null
  player: boolean
  cell: number
}

const SIZE = 8
const cellOf = (x: number, z: number) => (Math.floor(x / SIZE) + 4194304) * 8388608 + (Math.floor(z / SIZE) + 4194304)

/** Everyone, sorted into a coarse grid so that finding neighbors costs the same in a crowd of ten or a thousand. */
export class Crowd {
  readonly all: Being[] = []
  readonly players: Being[] = []
  private readonly byEntity = new Map<Entity, Being>()
  private readonly cells = new Map<number, Being[]>()
  private readonly game: Game

  constructor(game: Game) {
    this.game = game
    const { world } = game
    world.onAdd(Motor, (e) => this.join(e))
    world.onAdd(Combatant, (e) => this.join(e))
    world.onAdd(Player, (e) => this.join(e))
    world.onRemove(Transform, (e) => this.leave(e))
    world.onRemove(Combatant, (e) => {
      const b = this.byEntity.get(e)
      if (b) b.body = undefined
    })
    for (const def of [Motor, Combatant]) for (const e of world.query(def)) this.join(e)
  }

  get(e: Entity): Being | undefined {
    return this.byEntity.get(e)
  }

  private join(e: Entity) {
    const { world } = this.game
    const t = world.get(e, Transform)
    const motor = world.get(e, Motor)
    const body = world.get(e, Combatant)
    if (!t || (!motor && !body)) return
    const player = world.has(e, Player)
    let b = this.byEntity.get(e)
    if (!b) {
      b = { entity: e, t, motor, body, mind: null, player, cell: Number.NaN }
      this.byEntity.set(e, b)
      this.all.push(b)
      this.place(b)
    }
    b.t = t
    b.motor = motor
    b.body = body
    if (player && !this.players.includes(b)) this.players.push(b)
    b.player = player
  }

  private leave(e: Entity) {
    const b = this.byEntity.get(e)
    if (!b) return
    this.byEntity.delete(e)
    drop(this.all, b)
    drop(this.players, b)
    const c = this.cells.get(b.cell)
    if (c) drop(c, b)
  }

  private place(b: Being) {
    const { x, z } = b.t.position
    const cell = cellOf(x, z)
    if (cell === b.cell) return
    const old = this.cells.get(b.cell)
    if (old) {
      drop(old, b)
      if (old.length === 0) this.cells.delete(b.cell)
    }
    b.cell = cell
    let list = this.cells.get(cell)
    if (!list) this.cells.set(cell, (list = []))
    list.push(b)
  }

  /** @internal */
  _update() {
    for (const b of this.all) this.place(b)
  }

  /** Fill `out` with everyone whose position is within `radius`, in no particular order. Returns `out`. */
  near(x: number, z: number, radius: number, out: Being[]): Being[] {
    out.length = 0
    const r2 = radius * radius
    // Past this size, looking at everyone is cheaper than visiting cells.
    if (radius > SIZE * 5) {
      for (const b of this.all) if ((b.t.position.x - x) ** 2 + (b.t.position.z - z) ** 2 <= r2) out.push(b)
      return out
    }
    const x1 = Math.floor((x + radius) / SIZE)
    const z1 = Math.floor((z + radius) / SIZE)
    for (let j = Math.floor((z - radius) / SIZE); j <= z1; j++)
      for (let i = Math.floor((x - radius) / SIZE); i <= x1; i++) {
        const list = this.cells.get((i + 4194304) * 8388608 + (j + 4194304))
        if (!list) continue
        for (const b of list) if ((b.t.position.x - x) ** 2 + (b.t.position.z - z) ** 2 <= r2) out.push(b)
      }
    return out
  }
}

function drop<T>(list: T[], item: T) {
  const i = list.indexOf(item)
  if (i < 0) return
  const last = list.pop() as T
  if (i < list.length) list[i] = last
}

export const radiusOf = (b: Being) => b.body?.radius ?? b.motor?.radius ?? 0.35
export const heightOf = (b: Being) => b.motor?.bodyHeight ?? b.body?.height ?? 1.7
