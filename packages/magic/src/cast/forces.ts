import { Combatant } from '@gf/combat'
import { clamp, type Entity, hypot } from '@gf/core'
import { drive, launch, Motor, type MotorData } from '@gf/movement'
import { Body, Layer } from '@gf/physics'
import { Vector3 } from 'three'
import type { Field } from './field.ts'
import type { Magic } from './service.ts'

const GRAVITY = 13.5
const pull = new Vector3()
const to = new Vector3()

/**
 * Moves people and loose things the way spells push them. A body caught in a
 * storm or a star keeps its own momentum, so it swings, orbits, and is flung
 * instead of sliding along a rail.
 */
export class Forces {
  private readonly magic: Magic
  private readonly fields = new Set<Field>()
  private readonly afloat = new Map<Entity, { v: Vector3; seen: number; drive: NonNullable<MotorData['drive']> }>()
  private readonly carried = new Map<Entity, Vector3>()
  private tick = 0

  constructor(magic: Magic) {
    this.magic = magic
  }

  /** Act on everything inside a field this step. */
  add(f: Field) {
    this.fields.add(f)
  }
  /** Sweep someone along at a velocity this step. */
  carry(e: Entity, v: Vector3) {
    this.carried.set(e, v.clone())
  }
  /** Throw someone, whether or not a spell is holding them. */
  fling(e: Entity, v: Vector3) {
    const a = this.afloat.get(e)
    if (a) a.v.copy(v)
    else {
      const m = this.magic.game.world.get(e, Motor)
      if (m && !(m.invulnerable > 0)) launch(m, v, 0.5)
    }
  }
  /** Anyone currently held by a spell. */
  holding(e: Entity) {
    return this.afloat.has(e)
  }
  /** How many are held. */
  get size() {
    return this.afloat.size
  }

  step(dt: number) {
    const { magic } = this
    const { world } = magic.game
    this.tick++
    for (const f of this.fields) {
      if (f.done) continue
      for (const e of f.inside) this.act(f, e, dt)
      if (!f.stones) this.loose(f, dt)
    }
    this.fields.clear()
    for (const [e, v] of this.carried) {
      const m = world.get(e, Motor)
      const c = world.get(e, Combatant)
      if (m && !m.invulnerable) drive(m, v.multiplyScalar(weight(c?.maxPoise)), 0.1, 0.4)
    }
    this.carried.clear()
    for (const [e, a] of this.afloat) {
      const m = world.exists(e) ? world.get(e, Motor) : undefined
      if (!m) {
        this.afloat.delete(e)
        continue
      }
      if (a.seen !== this.tick) {
        // Let go: it leaves with whatever speed it had.
        this.afloat.delete(e)
        launch(m, a.v, 0.5)
        continue
      }
      a.drive.left = 0.05
      m.drive = a.drive
    }
  }

  private act(f: Field, e: Entity, dt: number) {
    const { magic } = this
    const m = magic.game.world.get(e, Motor)
    if (!m || m.invulnerable > 0) return
    const c = magic.game.world.get(e, Combatant)
    const k = weight(c?.maxPoise) * f.strength * f.cast.mods.power ** 0.5
    const force = f.o.force
    if (!force) return
    // Too heavy to lift: it stays on its feet and leans into it.
    const lifts = (force.lift ?? 0) * k > GRAVITY || !m.grounded || (force.pull ?? 0) * k > GRAVITY * 1.4
    if (!lifts) {
      this.pullAt(f, magic.bodyOf(e), k * 0.35)
      m.velocity.addScaledVector(pull.setY(0), dt)
      return
    }
    let a = this.afloat.get(e)
    if (!a) {
      const v = m.velocity.clone()
      // A small hop, or the ground would catch it again before it had risen a finger's width.
      if (m.grounded && (force.lift ?? 0) * k > GRAVITY) v.y = Math.max(v.y, 2.2)
      a = { v, seen: 0, drive: { velocity: v, left: 0.05, gravity: 0 } }
      this.afloat.set(e, a)
      m.grounded = false
    }
    a.seen = this.tick
    this.pullAt(f, magic.bodyOf(e), k)
    a.v.addScaledVector(pull, dt)
    a.v.y -= GRAVITY * dt
    a.v.multiplyScalar(Math.exp(-(force.drag ?? 0.6) * dt))
    const s = a.v.length()
    if (s > 34) a.v.multiplyScalar(34 / s)
  }

  /** Rubble, crates, and anything else that rolls. */
  private loose(f: Field, dt: number) {
    const physics = this.magic.game.maybe('physics')
    if (!physics) return
    const mid = to.copy(f.position).setY(f.position.y + f.height * 0.4)
    const found = physics.overlapSphere(mid, Math.max(f.radius, f.height * 0.5), { layers: Layer.dynamic | Layer.debris })
    const k = f.strength * f.cast.mods.power ** 0.5
    const drag = Math.exp(-(f.o.force?.drag ?? 0.6) * dt)
    for (const e of found) {
      const b = this.magic.game.world.get(e, Body)
      const p = b?.rigid ? physics.absolute(b.rigid.translation()) : null
      if (!b?.rigid || !p) continue
      this.pullAt(f, p, k)
      const v = b.rigid.linvel()
      pull.multiplyScalar(dt).add(new Vector3(v.x, v.y, v.z).multiplyScalar(drag))
      b.rigid.setLinvel(pull, true)
    }
  }

  /** The field's acceleration at a point, in `pull`. */
  private pullAt(f: Field, p: { x: number; y: number; z: number } | null, k: number) {
    pull.set(0, 0, 0)
    if (!p) return
    const { pull: inward = 0, swirl = 0, lift = 0 } = f.o.force ?? {}
    const dx = f.position.x - p.x
    const dz = f.position.z - p.z
    const d = Math.max(0.4, hypot(dx, dz))
    const edge = clamp(1.25 - d / f.radius, 0.15, 1)
    pull.x = ((dx / d) * inward * edge - (dz / d) * swirl * edge) * k
    pull.z = ((dz / d) * inward * edge + (dx / d) * swirl * edge) * k
    const high = clamp((p.y - f.position.y) / f.height, 0, 1)
    pull.y = lift * k * (1 - high ** 3)
  }
}

/** How much a force moves someone, by how hard they are to stagger. People fly, giants lean. */
const weight = (poise = 40) => clamp(45 / Math.max(1, poise), 0.08, 1.15)
