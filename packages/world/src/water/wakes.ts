import { clamp, type Entity, type Game, hypot, type Impact, Player, saturate, Transform } from '@gf/core'
import { Body, type Shape } from '@gf/physics'
import type { Vector3 } from 'three'
import type { Water } from './water.ts'

/** The part of `@gf/movement`'s move event that water cares about. */
interface Moved {
  kind: string
  speed: number
  at: Vector3
}

/** Where a body last pushed the water aside, and by how much. */
interface Dent {
  x: number
  z: number
  depth: number
  seen: number
}

/**
 * Everything that disturbs the water near the camera: swimmers, wading legs,
 * boats, things that fall in, footsteps, and blasts. Only for looks.
 *
 * A body pushes the water down where it is and gives it back where it was, so
 * something lying still makes no waves and something fast makes a wake.
 */
export class Wakes {
  private readonly game: Game
  private readonly water: Water
  private readonly dents = new Map<Entity, Dent>()
  private readonly off: (() => void)[]
  private frame = 0

  constructor(game: Game, water: Water) {
    this.game = game
    this.water = water
    const moved = (e: Moved) => {
      const s =
        e.kind === 'splash' || e.kind === 'land'
          ? saturate(e.speed / 14) * 0.8 + 0.12
          : e.kind === 'step'
            ? 0.1
            : e.kind === 'jump' || e.kind === 'dash'
              ? 0.25
              : 0
      if (s > 0) this.hit(e.at, 0.3 + s * 0.9, s)
    }
    this.off = [
      game.events.on('world:impact', (i: Impact) => this.hit(i.at, clamp(i.radius * 0.6, 0.4, 7), saturate(i.power / 22) + 0.1)),
      // Declared by the movement package, which this one doesn't depend on.
      (game.events as unknown as { on(name: string, fn: (e: Moved) => void): () => void }).on('move', moved),
    ]
  }

  /** Something struck at a point. Only matters if it reached the water. */
  private hit(at: Vector3, radius: number, strength: number) {
    const { water } = this
    if (!water.touch.covers(at.x, at.z)) return
    const level = water.store.waterAt(at.x, at.z)
    if (level === null || Math.abs(at.y - level) > radius + 1.2) return
    // Shallow water has less to throw.
    const depth = level - water.store.heightAt(at.x, at.z)
    if (water.iceAt(at.x, at.z) < 0.3) water.splash(at.x, at.z, radius, strength * saturate(0.25 + depth))
  }

  update() {
    const { water, dents, game } = this
    const { world } = game
    this.frame++
    const seen = (e: Entity, p: Vector3, radius: number, below: number, above: number) => {
      if (!water.touch.covers(p.x, p.z, radius + 1)) return
      const level = water.store.waterAt(p.x, p.z)
      const under = level === null ? 0 : clamp(level - (p.y - below), 0, below + above)
      // Something fully under and deep barely shows.
      const cover = level === null ? 0 : saturate(1 - (level - (p.y + above)) / 1.5)
      const depth = under > 0.03 && water.iceAt(p.x, p.z) < 0.3 ? Math.min(0.26, 0.05 + under * 0.2) * cover : 0
      const last = dents.get(e)
      if (!last) {
        if (depth > 0) dents.set(e, { x: p.x, z: p.z, depth: 0, seen: this.frame })
        return
      }
      last.seen = this.frame
      const moved = hypot(p.x - last.x, p.z - last.z)
      if (moved > 3 || (depth === 0 && last.depth === 0)) {
        dents.delete(e)
        return
      }
      if (moved < 0.004 && Math.abs(depth - last.depth) < 0.004) return
      if (last.depth > 0) water.touch.press(last.x, last.z, radius, -last.depth)
      // Faster than a stroll, the water breaks into foam.
      if (depth > 0) water.touch.press(p.x, p.z, radius, depth, clamp(moved * 1.6 - 0.04, 0, 0.35))
      last.x = p.x
      last.z = p.z
      last.depth = depth
    }
    world.each([Body, Transform], (e, b, t) => {
      if (b.type === 'fixed') return
      const [radius, half] = girth(b.shape)
      seen(e, t.position, radius, half, half)
    })
    // Players without a body, such as in a free camera.
    world.each([Player, Transform], (e, _p, t) => {
      if (!world.has(e, Body)) seen(e, t.position, 0.35, 0, 1.8)
    })
    for (const [e, d] of dents) if (d.seen !== this.frame) dents.delete(e)
  }

  dispose() {
    for (const f of this.off) f()
  }
}

/** Rough width and half height of a body, in meters. */
function girth(s: Shape): [number, number] {
  if (s.kind === 'sphere') return [s.radius, s.radius]
  if (s.kind === 'box') return [Math.min(3, (s.half[0] + s.half[2]) * 0.6), s.half[1]]
  if (s.kind === 'capsule') return [s.radius, s.halfHeight + s.radius]
  if (s.kind === 'cylinder') return [s.radius, s.halfHeight]
  return [0.8, 0.6]
}
