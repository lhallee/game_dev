import { Look, type Performer } from '@gf/anim'
import { at, clamp, DEG, type Entity, hypot, Order, Transform } from '@gf/core'
import { props } from '@gf/procgen'
import * as THREE from 'three/webgpu'
import { type DemoContext, demo } from '../demo.ts'
import { drift, HALF, rubble, solid, stair, Walkers } from './lib/anim-course.ts'
import { Overlay } from './lib/anim-overlay.ts'
import { panel } from './lib/anim-panel.ts'
import { meadowStage, still } from './lib/anim-scene.ts'

const query = new URLSearchParams(location.search)
type Shot = 'walk' | 'feet' | 'reach'

export default demo({
  title: 'Inverse kinematics',
  about: 'One walk for flat ground, bent to fit steps, a slope, and rubble; and a hand that finds a light wherever it drifts.',
  techniques: ['inverse-kinematics'],
  shotAt: 9.6,
  async setup(ctx) {
    const { game, render } = ctx
    const { put, anim } = await meadowStage(ctx, {
      sun: [-0.62, 0.5, 0.55],
      hour: 16.6,
      cover: (x, z) => {
        // Trodden earth along the way, and a bare patch where the child stands.
        const path = Math.abs(z) - HALF - 0.25 + Math.sin(x * 1.7) * 0.12
        const patch = hypot(x - CHILD.x, z - CHILD.z) - 0.55
        return clamp(Math.min(path, patch) * 2.2, 0, 1)
      },
      trees: [
        [-7.5, -9, 9, 2],
        [7, -13, 10.5, 5],
        [15, -9, 8, 3],
        [-17, -15, 11, 7],
      ],
    })
    for (const model of [stair(), rubble()]) {
      put(model, 0, 0)
      solid(game, model)
    }
    // What is left of the wall these stones came from.
    put(props.make('column', { variant: 'broken', seed: 3 }), 4.9, -3.4)
    put(props.make('broken-wall', { seed: 5 }), -1.2, -4.4, { yaw: 0.06 })
    put(props.make('rubble', { seed: 2 }), 2.4, -3.9, { yaw: 0.5 })

    const walkers = new Walkers(game, (e, who) => void game.world.add(e, Look({ id: who === 'dog' ? 'hound' : 'hunter' })))
    const child = game.world.spawn(at(CHILD.x, 0, CHILD.z), Look({ id: 'child' }))
    const wisp = new Wisp(ctx)
    const reacher = new Reacher(ctx, child, wisp)
    const camera = new Camera(ctx, walkers.walker)

    // --- controls ---
    let planted = !query.has('off')
    const says = () =>
      planted
        ? 'The walk was made for flat ground. Each foot looks for the ground beneath it, tilts to match, and stays put while it carries weight. The hips sink so the lower foot can reach.'
        : 'Without it, the same walk plays on level air: feet hang over the steps or sink into the stone, and slide.'
    const page = panel('Inverse kinematics', says())
    const overlay = new Overlay(ctx, (o) => {
      for (const e of [walkers.walker, walkers.dog]) draw(o, anim.of(e))
      reacher.draw(o)
    })
    overlay.shown = query.has('targets')
    page.toggle('Feet find the ground', planted, (on) => {
      planted = on
      page.caption(says())
    })
    page.toggle('Show targets', overlay.shown, (on) => {
      overlay.shown = on
    })
    page.choice({ walk: 'Follow', feet: 'Feet', reach: 'Reach' }, camera.shot, (id) => {
      camera.shot = id as Shot
    })
    game.system('update', Order.update.anim - 1, 'page', (dt) => {
      for (const e of [walkers.walker, walkers.dog]) {
        const p = anim.of(e)
        if (p) p.planted = planted
      }
      wisp.update()
      reacher.update(dt)
      camera.update(still ? 1 : dt)
    })
    render.view.fov = 30
  },
})

const CHILD = { x: 3.15, z: 2.05 }
const UP = new THREE.Vector3(0, 1, 0)
const TEAL = '#6ff0e0'
const GOLD = '#ffd166'

/** Rings where feet meet the ground, tilted the way it slopes. */
function draw(o: Overlay, p: Performer | undefined) {
  if (!p) return
  const top = new THREE.Vector3()
  const size = p.footing.length > 2 ? 0.055 : 0.12
  p.footing.forEach((f, i) => {
    o.ring(f.at, f.normal, size, f.down ? TEAL : 'rgba(111,240,224,.35)', f.down ? 2.4 : 1.4, f.down ? 'rgba(111,240,224,.18)' : undefined)
    if (!f.down) return
    o.line(f.at, top.copy(f.at).addScaledVector(f.normal, size * 2.2), TEAL, 2)
    if (p.footing.length > 2) return
    const tilt = Math.round(f.normal.angleTo(UP) / DEG)
    const other = p.footing[1 - i]
    const higher = Math.round((f.at.y - other.at.y) * 100)
    const text = [higher > 2 && other.down ? `${higher} cm higher` : '', tilt > 2 ? `tilted ${tilt}°` : ''].filter(Boolean).join(', ')
    if (text) o.label(f.at, text, TEAL, i === 0 ? 34 : -120, 22)
  })
}

/** A small light that wanders around the child. */
class Wisp {
  readonly at = new THREE.Vector3()
  private readonly orb: THREE.Mesh
  private readonly light: THREE.PointLight
  private readonly ctx: DemoContext

  constructor(ctx: DemoContext) {
    this.ctx = ctx
    const glow = new THREE.MeshBasicNodeMaterial()
    glow.color = new THREE.Color('#bff6ff').multiplyScalar(9)
    this.orb = new THREE.Mesh(new THREE.SphereGeometry(0.022, 20, 14), glow)
    this.light = new THREE.PointLight('#8fe6ff', 2.2, 3.2, 1.8)
    ctx.render.add(this.orb)
    ctx.render.add(this.light)
    ctx.render.addGlow(this.light, { strength: 0.05, radius: 1.1 })
  }
  update() {
    drift(this.ctx.game.time.elapsed, this.at)
    this.at.x += CHILD.x - 0.28
    this.at.z += CHILD.z
    this.orb.position.copy(this.at)
    this.light.position.copy(this.at)
  }
}

/** Reaches for the light with whichever hand is nearer, and turns after it. */
class Reacher {
  private readonly ctx: DemoContext
  private readonly e: Entity
  private readonly wisp: Wisp
  private yaw = Math.PI * 0.9
  private side: 'left' | 'right' = 'right'
  private readonly goal: { at: THREE.Vector3; weight: number }

  constructor(ctx: DemoContext, e: Entity, wisp: Wisp) {
    this.ctx = ctx
    this.e = e
    this.wisp = wisp
    this.goal = { at: wisp.at, weight: 1 }
  }
  update(dt: number) {
    const { game } = this.ctx
    const body = game.service('anim').of(this.e)
    if (!body) return
    const to = this.wisp.at
    let off = Math.atan2(CHILD.x - to.x, CHILD.z - to.z) - this.yaw
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2
    // The nearer hand, with a little slack so it doesn't keep changing its mind.
    if (off > 0.22) this.side = 'left'
    else if (off < -0.22) this.side = 'right'
    this.yaw += Math.sign(off) * Math.max(0, Math.abs(off) - 0.45) * Math.min(1, dt * 2.6)
    game.world.need(this.e, Transform).quaternion.setFromAxisAngle(UP, this.yaw)
    body.lookAt(to)
    body.express('wonder')
    body.reach(this.side, this.goal)
    body.reach(this.side === 'left' ? 'right' : 'left', null)
  }
  draw(o: Overlay) {
    const body = this.ctx.game.service('anim').of(this.e)
    if (!body) return
    const { at: to } = this.wisp
    const head = body.socket('head', new THREE.Vector3())
    const hand = body.socket(this.side === 'left' ? 'handL' : 'handR', new THREE.Vector3())
    o.line(head, to, 'rgba(255,209,102,.75)', 1.6, [6, 6])
    o.line(hand, to, GOLD, 2.2)
    o.ring(to, o.facing(to), 0.05, GOLD, 2.4)
    o.label(to, `${Math.max(0, Math.round((hand.distanceTo(to) - 0.1 * (body.height / 1.7)) * 100))} cm to go`, GOLD, 14, -12)
  }
}

/** Glides along with the walker. Dragging takes over. */
class Camera {
  shot: Shot = (query.get('look') as Shot | null) ?? 'walk'
  private readonly ctx: DemoContext
  private readonly who: Entity
  private mine = true
  private readonly from = new THREE.Vector3()
  private readonly to = new THREE.Vector3()
  private fresh = true

  constructor(ctx: DemoContext, who: Entity) {
    this.ctx = ctx
    this.who = who
    const canvas = document.getElementById('view')
    canvas?.addEventListener('pointermove', (e) => {
      if (e.buttons === 1) this.mine = false
    })
    canvas?.addEventListener('wheel', () => {
      this.mine = false
    })
  }
  update(dt: number) {
    if (!this.mine) return
    const p = this.ctx.game.world.need(this.who, Transform).viewPosition
    const from = new THREE.Vector3()
    const to = new THREE.Vector3()
    let fov = 30
    if (this.shot === 'feet') {
      to.set(p.x, p.y + 0.36, p.z)
      from.set(p.x + 0.5, p.y + 0.85, p.z + 3.3)
      fov = 24
    } else if (this.shot === 'reach') {
      to.set(CHILD.x - 0.14, 0.98, CHILD.z)
      from.set(CHILD.x - 0.5, 1.15, CHILD.z + 3.6)
    } else {
      const x = clamp(p.x * 0.8 + 1.15, -1.6, 1.75)
      to.set(x, 0.92 + p.y * 0.3, 0.2)
      from.set(x + 0.35, 1.55 + p.y * 0.25, 6.7)
    }
    const k = this.fresh ? 1 : 1 - 0.5 ** (dt / 0.28)
    this.fresh = false
    this.from.lerp(from, k)
    this.to.lerp(to, k)
    this.ctx.look(this.from.toArray(), this.to.toArray(), this.ctx.render.view.fov + (fov - this.ctx.render.view.fov) * k)
  }
}
