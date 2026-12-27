import { type Entity, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { Body, Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Field } from './field.ts'
import type { Magic } from './service.ts'

/**
 * Places where time runs slow. Everything inside takes the same path it would
 * have taken, only later: runners, falling stones, and spells in flight.
 */
export class SlowTime {
  private readonly magic: Magic
  private readonly fields: Field[] = []
  private readonly held = new Map<Entity, { p: Vector3; v: Vector3; k: number }>()
  private readonly loose = new Map<Entity, { p: Vector3; v: Vector3; k: number }>()

  constructor(magic: Magic) {
    this.magic = magic
  }

  add(f: Field) {
    this.fields.push(f)
    f.onEnd(() => {
      const i = this.fields.indexOf(f)
      if (i >= 0) this.fields.splice(i, 1)
    })
  }

  /** How fast time runs at a point for something belonging to `owner`. 1 is normal. */
  at(p: Vector3, owner: Entity): number {
    let k = 1
    for (const f of this.fields) {
      if (!f.o.slow || !f.holds(p)) continue
      if (!f.o.slowsAll && (owner === f.owner || !this.magic.hostile(f.owner, owner))) continue
      k = Math.min(k, f.o.slow)
    }
    return k
  }

  /** Remember where everyone inside is before they move. */
  before() {
    this.held.clear()
    if (this.fields.length === 0) return
    for (const f of this.fields)
      for (const e of f.inside) {
        const t = this.magic.game.world.get(e, Transform)
        const m = this.magic.game.world.get(e, Motor)
        if (!t || !m || !f.o.slow) continue
        const k = Math.min(f.o.slow, this.held.get(e)?.k ?? 1)
        this.held.set(e, { p: t.position.clone(), v: m.velocity.clone(), k })
      }
  }
  /** After they moved: only a part of that step happened. */
  after() {
    for (const [e, s] of this.held) {
      const t = this.magic.game.world.get(e, Transform)
      const m = this.magic.game.world.get(e, Motor)
      if (!t || !m) continue
      t.position.lerpVectors(s.p, t.position, s.k)
      m.velocity.lerpVectors(s.v, m.velocity, s.k)
    }
  }

  beforePhysics() {
    this.loose.clear()
    const physics = this.magic.game.maybe('physics')
    if (!physics || this.fields.length === 0) return
    for (const f of this.fields) {
      if (!f.o.slow) continue
      const mid = f.position.clone().setY(f.position.y + f.height * 0.4)
      for (const e of physics.overlapSphere(mid, Math.max(f.radius, f.height * 0.5), { layers: Layer.dynamic | Layer.debris })) {
        const r = this.magic.game.world.get(e, Body)?.rigid
        if (!r) continue
        const p = r.translation()
        const v = r.linvel()
        this.loose.set(e, { p: new Vector3(p.x, p.y, p.z), v: new Vector3(v.x, v.y, v.z), k: f.o.slow })
      }
    }
  }
  afterPhysics() {
    for (const [e, s] of this.loose) {
      const r = this.magic.game.world.get(e, Body)?.rigid
      if (!r) continue
      const p = r.translation()
      const v = r.linvel()
      r.setTranslation({ x: s.p.x + (p.x - s.p.x) * s.k, y: s.p.y + (p.y - s.p.y) * s.k, z: s.p.z + (p.z - s.p.z) * s.k }, false)
      r.setLinvel({ x: s.v.x + (v.x - s.v.x) * s.k, y: s.v.y + (v.y - s.v.y) * s.k, z: s.v.z + (v.z - s.v.z) * s.k }, false)
    }
  }
}
