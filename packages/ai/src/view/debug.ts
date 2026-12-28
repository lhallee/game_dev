import { DEG, type Entity, type Game, Order } from '@gf/core'
import type { RenderService } from '@gf/render'
import * as THREE from 'three/webgpu'
import type { Mind } from '../brain/mind.ts'
import { heightOf } from '../crowd.ts'
import type { Mood } from '../types.ts'

/** What to draw. Everything is on unless switched off. */
export interface DebugLayers {
  /** Sight cones, touch and hearing distance, and the last place each foe was seen. */
  senses: boolean
  /** Planned routes and the way each one is heading right now. */
  paths: boolean
  /** Where a squad wants each member to stand, and whose turn it is to attack. */
  slots: boolean
  /** Name, mood, and current action over each head. */
  actions: boolean
}

const MOODS: Record<Mood, string> = { calm: '#8fd694', suspicious: '#ffd166', alert: '#ff5a4a', searching: '#ff9f43' }
const MAX_POINTS = 24_000

/** What floats over one head: who they are, and what they're doing. In pixels, from the middle of the bottom edge. */
interface Label {
  box: HTMLElement
  who: HTMLElement
  what: HTMLElement
  text: string
  x: number
  y: number
  w: number
  h: number
}

const color = new THREE.Color()
const at = new THREE.Vector3()
const slot = new THREE.Vector3()

/**
 * Draws what's going on in everyone's head, for whoever is tuning a fight.
 *
 *   game.service('ai:view').debug.show()                  everything
 *   game.service('ai:view').debug.show({ senses: false }) without the cones
 *   game.service('ai:view').debug.watch(entity)           and a full account of one
 */
export class AiDebug {
  readonly layers: DebugLayers = { senses: true, paths: true, slots: true, actions: true }
  /** Characters farther than this from the camera are left out. */
  range = 70
  private on = false
  private watched: Entity | null = null
  private readonly game: Game
  private readonly render: RenderService
  private lines: THREE.LineSegments | null = null
  private readonly points = new Float32Array(MAX_POINTS * 3)
  private readonly colors = new Float32Array(MAX_POINTS * 3)
  private count = 0
  private root: HTMLElement | null = null
  private panel: HTMLElement | null = null
  private readonly labels: Label[] = []

  constructor(game: Game, render: RenderService) {
    this.game = game
    this.render = render
    game.system('update', Order.update.ui - 1, 'ai:debug', () => {
      if (this.on) this.draw()
    })
  }

  get shown() {
    return this.on
  }
  show(layers: Partial<DebugLayers> = {}) {
    Object.assign(this.layers, layers)
    this.on = true
  }
  hide() {
    this.on = false
    if (this.lines) this.lines.visible = false
    if (this.root) this.root.style.display = 'none'
  }
  toggle() {
    if (this.on) this.hide()
    else this.show()
  }
  /** Follow one character and print everything it considers. Null stops. */
  watch(e: Entity | null) {
    this.watched = e
    if (e !== null) this.show()
  }

  private draw() {
    const ai = this.game.service('ai')
    const eye = this.render.view.position
    this.count = 0
    let label = 0
    this.build()
    for (const m of ai.minds) {
      if (m.dead || m.at.distanceTo(eye) > this.range) continue
      if (this.layers.senses) this.senses(m)
      if (this.layers.paths) this.paths(m)
      if (this.layers.slots) this.slots(m)
      if (this.layers.actions && this.label(label, m)) label++
    }
    for (let i = label; i < this.labels.length; i++) this.labels[i].box.style.display = 'none'
    this.stack(label)
    if (this.panel) {
      const m = this.watched === null ? null : ai.mind(this.watched)
      this.panel.style.display = m ? 'block' : 'none'
      if (m) this.panel.textContent = m.explain()
    }
    const g = (this.lines as THREE.LineSegments).geometry
    g.setDrawRange(0, this.count)
    for (const name of ['position', 'color']) {
      const a = g.getAttribute(name) as THREE.BufferAttribute
      a.clearUpdateRanges()
      a.addUpdateRange(0, this.count * 3)
      a.needsUpdate = true
    }
    ;(this.lines as THREE.LineSegments).visible = this.count > 0
  }

  // --- layers ---

  private senses(m: Mind) {
    const s = m.senses
    const y = m.at.y + 0.12
    color.set(MOODS[m.mood])
    // In a fight they look all around, so only the lines to those they see say anything.
    if (m.mood !== 'alert') {
      const strength = m.mood === 'calm' ? 0.35 : 0.7
      const half = Math.min(180, m.mood === 'searching' ? Math.max(s.fov / 2, 100) : s.fov / 2) * DEG
      const reach = Math.min(s.sight, 22)
      const n = Math.max(6, Math.round(half * 10))
      const p = (a: number, r: number) => at.set(m.at.x - Math.sin(m.yaw + a) * r, y, m.at.z - Math.cos(m.yaw + a) * r)
      for (let i = 0; i < n; i++) {
        const a = -half + (i / n) * half * 2
        this.line(p(a, reach), p(a + (half * 2) / n, reach), strength)
      }
      if (half < Math.PI) for (const side of [-half, half]) this.line(p(side, 0.4), p(side, reach), strength)
      if (s.touch > 0) this.ring(m.at, s.touch, y, strength * 0.6)
    }
    for (const o of m.aware.others.values()) {
      if (o.suspicion <= 0) continue
      color.set(o.visible ? '#ff5a4a' : '#ff9f43')
      this.line(at.set(m.at.x, m.at.y + m.eyes, m.at.z), slot.set(o.at.x, o.at.y + 1, o.at.z), 0.25 + o.suspicion * 0.5)
      if (!o.visible) this.cross(o.at, 0.5, 1)
    }
  }

  private paths(m: Mind) {
    const { legs } = m
    color.set('#5ad1ff')
    if (legs.heading.lengthSq() > 0.01)
      this.line(
        at.copy(m.at).setY(m.at.y + 0.2),
        slot
          .copy(m.at)
          .addScaledVector(legs.heading, 1.6)
          .setY(m.at.y + 0.2),
        1,
      )
    const path = legs.path
    if (path?.state !== 'done') return
    let x = m.at.x
    let y = m.at.y
    let z = m.at.z
    for (let i = legs.step; i < path.points.length; i++) {
      const { at: q, kind } = path.points[i]
      color.set(kind === 'walk' ? '#5ad1ff' : '#d58cff')
      this.line(at.set(x, y + 0.15, z), slot.set(q.x, q.y + 0.15, q.z), 0.9)
      this.cross(q, 0.12, 0.9)
      x = q.x
      y = q.y
      z = q.z
    }
  }

  private slots(m: Mind) {
    const target = m.target
    if (!m.squad || !target || m.mood !== 'alert') return
    if (!m.squad.placeFor(m, slot)) return
    slot.y += 0.1
    const holds = this.game.maybe('combat')?.crowd.holds(m.entity) === true
    color.set(holds ? '#ffffff' : '#c792ff')
    this.ring(slot, holds ? 0.55 : 0.35, slot.y, 1)
    this.line(at.copy(m.at).setY(slot.y), slot, 0.45)
  }

  private label(i: number, m: Mind): boolean {
    const root = this.root
    if (!root) return false
    const { camera } = this.render
    const o = this.game.origin
    at.set(m.t.viewPosition.x - o.x, m.t.viewPosition.y - o.y + heightOf(m.being) + 0.35, m.t.viewPosition.z - o.z).project(camera)
    if (Math.abs(at.x) > 1.05 || Math.abs(at.y) > 1.05 || at.z < 0 || at.z > 1) return false
    let l = this.labels[i]
    if (!l) {
      const [box, who, what] = [0, 1, 2].map(() => document.createElement('div'))
      box.style.cssText =
        'position:absolute;left:0;top:0;white-space:pre;text-align:center;padding:2px 7px 3px;border-radius:4px;background:#0b0f16c0'
      who.style.cssText = 'font-size:10px;color:#b9c4d6'
      what.style.fontWeight = '600'
      box.append(who, what)
      root.append(box)
      l = { box, who, what, text: '', x: 0, y: 0, w: 0, h: 0 }
      this.labels.push(l)
    }
    const who = `${m.kind}${m.role ? ` · ${m.role}` : ''}`
    const c = m.body
    const what =
      c && c.staggered > 0 ? 'staggered' : c && c.hitstun > 0 ? 'reeling' : m.attacking ? `${m.doing}: ${m.attacking.id}` : m.doing
    l.box.style.display = 'block'
    l.what.style.color = MOODS[m.mood]
    if (l.text !== who + what) {
      l.text = who + what
      l.who.textContent = who
      l.what.textContent = what
      l.w = l.box.offsetWidth
      l.h = l.box.offsetHeight
    }
    l.x = (at.x * 0.5 + 0.5) * root.clientWidth
    l.y = (0.5 - at.y * 0.5) * root.clientHeight
    return true
  }

  /** Nobody's label covers another. The lowest stays over its owner, and the rest move up. */
  private stack(n: number) {
    const placed: Label[] = []
    for (const l of this.labels.slice(0, n).sort((a, b) => b.y - a.y)) {
      for (let i = 0; i < placed.length; i++) {
        const p = placed[i]
        if (Math.abs(p.x - l.x) >= (p.w + l.w) / 2 + 3 || l.y <= p.y - p.h - 2 || l.y - l.h >= p.y + 2) continue
        l.y = p.y - p.h - 3
        // Up here it may cover someone else's.
        i = -1
      }
      placed.push(l)
      l.box.style.transform = `translate(${Math.round(l.x - l.w / 2)}px, ${Math.round(l.y - l.h)}px)`
    }
  }

  // --- drawing ---

  private line(a: THREE.Vector3, b: THREE.Vector3, strength: number) {
    if (this.count + 2 > MAX_POINTS) return
    const o = this.game.origin
    for (const p of [a, b]) {
      const i = this.count++ * 3
      this.points[i] = p.x - o.x
      this.points[i + 1] = p.y - o.y
      this.points[i + 2] = p.z - o.z
      this.colors[i] = color.r * strength
      this.colors[i + 1] = color.g * strength
      this.colors[i + 2] = color.b * strength
    }
  }
  private readonly a = new THREE.Vector3()
  private readonly b = new THREE.Vector3()
  private ring(c: { x: number; z: number }, r: number, y: number, strength: number) {
    const n = 20
    for (let i = 0; i < n; i++) {
      const [s, e] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2]
      this.line(
        this.a.set(c.x + Math.sin(s) * r, y, c.z + Math.cos(s) * r),
        this.b.set(c.x + Math.sin(e) * r, y, c.z + Math.cos(e) * r),
        strength,
      )
    }
  }
  private cross(c: THREE.Vector3, r: number, strength: number) {
    this.line(this.a.set(c.x - r, c.y + 0.15, c.z - r), this.b.set(c.x + r, c.y + 0.15, c.z + r), strength)
    this.line(this.a.set(c.x - r, c.y + 0.15, c.z + r), this.b.set(c.x + r, c.y + 0.15, c.z - r), strength)
  }

  private build() {
    if (!this.lines) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(this.points, 3).setUsage(THREE.DynamicDrawUsage))
      g.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage))
      const m = new THREE.LineBasicNodeMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false })
      m.fog = false
      this.lines = new THREE.LineSegments(g, m)
      this.lines.frustumCulled = false
      this.lines.renderOrder = 900
      this.render.scene.add(this.lines)
    }
    if (!this.root) {
      this.root = document.createElement('div')
      this.root.style.cssText =
        'position:absolute;inset:0;pointer-events:none;overflow:hidden;font:11px/1.25 ui-monospace,monospace;text-shadow:0 1px 2px #000'
      this.panel = document.createElement('pre')
      this.panel.style.cssText =
        'position:absolute;left:12px;top:12px;margin:0;padding:10px 12px;max-width:46ch;background:#0b0f16d0;color:#dfe8f5;border-radius:6px;display:none'
      this.root.append(this.panel)
      this.render.canvas.parentElement?.append(this.root)
    }
    this.root.style.display = 'block'
  }
}
