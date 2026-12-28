import { Projectile } from '@gf/combat'
import { type Entity, type Game, Order, Transform } from '@gf/core'
import type { Model } from '@gf/procgen'
import type { Pin } from '@gf/render/pin'
import type { Effect } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { thrownModels } from '../thrown.ts'

/** Meters that a point goes into whatever it strikes. */
const DEEP = 0.12
const FORWARD = new THREE.Vector3(0, 0, -1)
const way = new THREE.Vector3()
/** Models point along +Y, and flight is along -Z. */
const AHEAD = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2)

interface Thing {
  body: THREE.Group
  mesh: THREE.Object3D
  /** How high its point is in the model, in meters. */
  tip: number
  trail: Effect | null
  /** Where it is stuck in someone, once it is. */
  pin: Pin | null
  /** Where it goes back to once it's gone, to be thrown again. */
  shelf: Thing[]
}

/** Draws whatever has a model of its own while it flies, and wherever it sticks. */
export function thrownThings(game: Game): void {
  const vfx = game.service('vfx')
  const render = game.service('render')
  const surfaces = game.service('surfaces')
  const { world, events } = game
  const flying = new Map<Entity, Thing>()
  // The AI's view gives every shot it knows a trail of its own.
  const trailed = game.maybe('ai:view') !== undefined

  const pinIn = (host: Entity, at: THREE.Vector3, velocity: THREE.Vector3): Pin | null =>
    game.maybe('anim')?.of(host)?.pin(at, velocity) ?? game.maybe('ai:view')?.pin(host, at, velocity) ?? null

  const stock = new Map<() => Model, { model: Model; tip: number; shelf: Thing[] }>()
  const another = (make: () => Model): Thing => {
    let s = stock.get(make)
    if (!s) {
      const model = make()
      model.geometry.computeBoundingBox()
      stock.set(make, (s = { model, tip: model.geometry.boundingBox?.max.y ?? 0, shelf: [] }))
    }
    const body = new THREE.Group()
    const mesh = surfaces.mesh(s.model)
    body.visible = false
    render.add(body.add(mesh))
    return { body, mesh, tip: s.tip, trail: null, pin: null, shelf: s.shelf }
  }
  // One of each is ready before the first throw, hidden, so nobody waits for it in the middle of a fight.
  for (const make of new Set(thrownModels.values())) {
    const first = another(make)
    first.shelf.push(first)
  }

  events.on('combat:shot', (s) => {
    const make = thrownModels.get(world.get(s.entity, Projectile)?.def.look ?? '')
    if (!make) return
    const thing = stock.get(make)?.shelf.pop() ?? another(make)
    if (!trailed) thing.trail = vfx.play('wind-trail', { at: s.at, dir: s.velocity, attach: s.entity, scale: 0.35, quiet: true })
    flying.set(s.entity, thing)
  })
  events.on('combat:shotEnd', (s) => {
    flying.get(s.entity)?.trail?.stop(0.2)
    if (s.result === 'world') vfx.play('hit-stone', { at: s.at, normal: s.normal, scale: 0.4, quiet: true })
  })
  game.system('update', Order.update.anim + 1, 'kit:thrown', () => {
    for (const [e, f] of flying) {
      const t = world.exists(e) ? world.get(e, Transform) : undefined
      const p = t && world.get(e, Projectile)
      if (!t || !p) {
        f.trail?.stop(0.2)
        f.trail = null
        f.pin = null
        f.body.visible = false
        f.shelf.push(f)
        flying.delete(e)
        continue
      }
      f.body.visible = true
      const host = p.stuck?.in ?? null
      if (host !== null && !f.pin) f.pin = pinIn(host, t.position, p.velocity)
      if (f.pin) {
        f.pin.follow(f.body.position, way)
        f.body.quaternion.setFromUnitVectors(FORWARD, way).multiply(AHEAD)
      } else {
        f.body.position.copy(t.viewPosition)
        f.body.quaternion.copy(t.quaternion).multiply(AHEAD)
      }
      // The point leads, except that a tumbling knife turns around its own middle.
      f.mesh.position.y = p.stuck ? DEEP - f.tip : p.def.spin ? 0 : -f.tip
    }
  })
}
