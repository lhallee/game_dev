import { Combatant, hitSpec } from '@gf/combat'
import { type Entity, type Game, Transform, tune } from '@gf/core'
import { Motor } from '@gf/movement'
import { Vector3 } from 'three'
import { countDown } from '../count-down.ts'
import type { ElementGrid } from './grid.ts'
import { type Cell, type CellChannel, type Contact, contacts } from './table.ts'

const feel = tune('magic.contact', {
  /** How far above the ground still counts as standing in it, in meters. */
  reach: 0.55,
  /** Ground set alight or charged by someone's own side does this share of its harm to them, so swords and spells mix. */
  friendly: 0.3,
})

interface Standing {
  /** Seconds until each rule may hit this body again. */
  wait: Map<string, number>
  slow: number
  slip: number
  /** Horizontal velocity at the start of the step, for sliding on ice. */
  vx: number
  vz: number
}

/**
 * What the ground does to whoever stands on it. Fire burns, live water shocks,
 * ice slides, and roots catch at the feet, for heroes and enemies alike.
 */
export class GroundContact {
  /** Who last changed the ground here, so a kill by fire goes to whoever lit it. */
  readonly owners = new Map<string, Entity>()
  private readonly game: Game
  private readonly grid: ElementGrid
  private readonly bodies = new Map<Entity, Standing>()
  private readonly cell: Cell = {} as Cell
  private readonly at = new Vector3()
  private readonly up = new Vector3(0, 1, 0)

  constructor(game: Game, grid: ElementGrid) {
    this.game = game
    this.grid = grid
    game.world.onRemove(Combatant, (e) => void this.bodies.delete(e))
  }

  /** Note who changed this part of the ground. */
  claim(x: number, z: number, radius: number, by: Entity | null) {
    if (by === null) return
    const r = Math.ceil(radius / 8)
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) this.owners.set(slot(x + i * 8, z + j * 8), by)
    if (this.owners.size > 4000) for (const k of this.owners.keys()) if (this.owners.delete(k) && this.owners.size < 3000) break
  }
  ownerAt(x: number, z: number): Entity | null {
    const e = this.owners.get(slot(x, z))
    return e !== undefined && this.game.world.exists(e) ? e : null
  }

  /** How the ground is treating a body right now: speed left, and loss of grip. */
  footing(e: Entity): { slow: number; slip: number } {
    const s = this.bodies.get(e)
    return { slow: s?.slow ?? 1, slip: s?.slip ?? 0 }
  }

  /** Work out who stands in what, and hurt those who should be. */
  update(dt: number) {
    const combat = this.game.maybe('combat')
    const land = this.game.maybe('land')
    const rules = [...contacts.values()]
    this.game.world.each([Combatant, Transform], (e, c, t) => {
      if (c.dead || c.protected) return
      const p = t.position
      let s = this.bodies.get(e)
      if (!this.grid.read(p.x, p.z, this.cell)) {
        if (s) s.slip = 1 - (s.slow = 1)
        return
      }
      if (!s) {
        s = { wait: new Map(), slow: 1, slip: 0, vx: 0, vz: 0 }
        this.bodies.set(e, s)
      }
      s.slow = 1
      s.slip = 0
      const m = this.game.world.get(e, Motor)
      const standing = m ? m.grounded || m.waterDepth > 0.05 : p.y - (land?.heightAt(p.x, p.z) ?? p.y) < feel.reach
      if (s.wait.size) countDown(s.wait, dt)
      if (!standing || (m && m.invulnerable > 0)) return
      for (let i = 0; i < rules.length; i++) {
        const r = rules[i]
        const k = strength(r, this.cell)
        if (k <= 0) continue
        if (r.slow !== undefined) s.slow = Math.min(s.slow, 1 - (1 - r.slow) * k)
        if (r.slip) s.slip = Math.max(s.slip, r.slip * k)
        if (!combat || s.wait.has(r.id)) continue
        const every = r.every ?? 0.5
        s.wait.set(r.id, every)
        const owner = this.ownerAt(p.x, p.z)
        const by = owner !== null && owner !== e && combat.hostile(owner, e) ? owner : null
        const share = owner !== null && by === null && r.hit ? feel.friendly : 1
        for (const st of r.status ?? []) combat.addStatus(e, st.name, st.amount * every * k * share, by)
        if (r.hit) {
          const spec = hitSpec({ ...r.hit, damage: (r.hit.damage ?? 5) * k * share })
          combat.strike(e, spec, { attacker: by, at: this.at.copy(p).clone(), direction: this.up.clone() })
        }
      }
    })
  }

  /** Before anyone moves: roots slow the legs. */
  before() {
    this.bodies.forEach(this.hold)
  }
  private readonly hold = (s: Standing, e: Entity) => {
    const m = this.game.world.get(e, Motor)
    if (!m) return
    s.vx = m.velocity.x
    s.vz = m.velocity.z
    if (s.slow < 1 && m.grounded) m.intent.move.multiplyScalar(s.slow)
  }
  /** After everyone moved: on ice, most of the change in speed didn't take. */
  after() {
    this.bodies.forEach(this.glide)
  }
  private readonly glide = (s: Standing, e: Entity) => {
    if (s.slip <= 0) return
    const m = this.game.world.get(e, Motor)
    if (!m?.grounded || m.drive || m.mode !== 'ground') return
    m.velocity.x = s.vx + (m.velocity.x - s.vx) * (1 - s.slip)
    m.velocity.z = s.vz + (m.velocity.z - s.vz) * (1 - s.slip)
  }
}

const slot = (x: number, z: number) => `${Math.floor(x / 8)},${Math.floor(z / 8)}`

/** How strongly a rule applies: how far the scarcest thing it needs is past its threshold. */
function strength(r: Contact, cell: Cell): number {
  let k = 1
  for (const ch in r.needs) {
    const need = r.needs[ch as CellChannel] as number
    const v = cell[ch as CellChannel]
    if (v < need) return 0
    k = Math.min(k, 0.5 + 0.5 * (need >= 1 ? 1 : (v - need) / (1 - need)))
  }
  return k
}
