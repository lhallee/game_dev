/**
 * What a designer wants to see while tuning a fight, laid out like a fighting
 * game's training mode: every frame of both fighters side by side, when each
 * button was pressed, when the next move may start, and what the combo did.
 */
import { type AttackRun, type Combat, Combatant, Fighter, framesOf, Reaction } from '@gf/combat'
import { type Entity, type Game, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import type { RenderService } from '@gf/render'
import * as THREE from 'three/webgpu'

type State = 'free' | 'windup' | 'active' | 'recovery' | 'charge' | 'stun' | 'fall' | 'dodge' | 'guard' | 'parry' | 'dead'

export const COLORS: Record<State, string> = {
  free: 'rgba(255,255,255,.13)',
  windup: '#f0b43c',
  charge: '#ffe08a',
  active: '#ff4f3e',
  recovery: '#4d8dff',
  stun: '#b37bff',
  fall: '#7f56c9',
  dodge: '#36d3b8',
  guard: '#8fa6bd',
  parry: '#f4fffb',
  dead: 'rgba(255,255,255,.05)',
}
const LEGEND: [State | 'held', string][] = [
  ['windup', 'windup'],
  ['active', 'active'],
  ['recovery', 'recovery'],
  ['stun', 'stunned'],
  ['fall', 'in the air or down'],
  ['dodge', 'dodge'],
  ['parry', 'parry'],
  ['held', 'hit stop'],
]

interface Cell {
  a: State
  b: State
  /** Held still by hit stop. */
  aHeld: boolean
  bHeld: boolean
  /** Hero cannot be hit. */
  safe: boolean
  /** The hero could start another attack, or dodge, right now. */
  chain: boolean
  dodge: boolean
  /** A blow landed. */
  hit: string
  label: string
  press: string
}

const PRESSES: Record<string, string> = { attack: 'L', heavy: 'H', dodge: 'D', jump: 'J', guard: 'G', slide: 'S' }

/** What one fighter is doing this frame. */
export function stateOf(game: Game, e: Entity): { state: State; held: boolean } {
  const { world } = game
  if (!world.exists(e)) return { state: 'dead', held: false }
  const f = world.get(e, Fighter)
  const r = world.get(e, Reaction)
  const c = world.get(e, Combatant)
  const m = world.get(e, Motor)
  const held = r?.still === true || game.time.dt < game.time.realDt * game.time.baseScale * 0.05
  let state: State = 'free'
  if (c?.dead) state = r?.kind === 'airborne' ? 'fall' : 'dead'
  else if (r && (r.kind === 'airborne' || r.kind === 'down' || r.kind === 'rising')) state = 'fall'
  else if (r && (r.kind === 'flinch' || r.kind === 'stagger' || r.blockstun > 0)) state = 'stun'
  else if (f?.attack) state = f.attack.charging ? 'charge' : f.attack.phase
  else if (m?.mode === 'dash') state = 'dodge'
  else if (c?.guarding && r) state = c.guardTime < r.parryWindow ? 'parry' : 'guard'
  return { state, held }
}

const v = new THREE.Vector3()

export interface FightHudOptions {
  hero: () => Entity
  foes: () => { entity: Entity; name: string }[]
  /** Who the second row follows. */
  focus: () => Entity | null
}

export class FightHud {
  readonly root: HTMLElement
  private readonly panel = document.createElement('div')
  private scale = 1
  private readonly game: Game
  private readonly render: RenderService
  private readonly o: FightHudOptions
  private readonly canvas = document.createElement('canvas')
  private readonly cells: Cell[] = []
  private clock = 0
  private readonly bars = new Map<Entity, { el: HTMLElement; hp: HTMLElement; ghost: HTMLElement; poise: HTMLElement; shown: number }>()
  private readonly combo: HTMLElement
  private readonly caption: HTMLElement
  private readonly side: HTMLElement
  private hits = 0
  private damage = 0
  private readonly moves: string[] = []
  private quiet = 9
  private hit = ''
  private last: AttackRun | null = null
  private advantage = ''
  private waiting: { foe: Entity; hero: number; them: number } | null = null

  constructor(game: Game, render: RenderService, ui: HTMLElement, o: FightHudOptions) {
    this.game = game
    this.render = render
    this.o = o
    this.root = document.createElement('div')
    this.root.style.cssText =
      'position:absolute;inset:0;pointer-events:none;color:#fff;overflow:hidden;text-shadow:0 1px 3px #000b,0 0 12px #0007;font-variant-numeric:tabular-nums'
    // Laid out for a 1280 by 720 window, then scaled to the one it's in.
    this.panel.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0'
    this.root.append(this.panel)
    this.panel.innerHTML = `
      <div data-k="caption" style="position:absolute;left:0;right:0;top:4.5%;text-align:center;font-size:19px;font-weight:600"></div>
      <div data-k="strip" style="position:absolute;left:50%;bottom:3.2%;transform:translateX(-50%);width:min(980px,92vw)"></div>
      <div data-k="combo" style="position:absolute;left:4%;top:34%;transition:opacity .25s"></div>
      <div data-k="side" style="position:absolute;right:3%;top:4.5%;font-size:13.5px;line-height:1.75;text-align:right"></div>`
    const pick = (k: string) => this.root.querySelector(`[data-k=${k}]`) as HTMLElement
    this.combo = pick('combo')
    this.caption = pick('caption')
    this.side = pick('side')
    const strip = pick('strip')
    this.canvas.style.cssText = 'display:block;width:100%;height:104px'
    const legend = document.createElement('div')
    legend.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px 16px;font-size:12px;margin-top:5px;opacity:.88'
    legend.innerHTML = LEGEND.map(
      ([k, name]) =>
        `<span><i style="display:inline-block;width:9px;height:9px;margin-right:6px;background:${k === 'held' ? 'linear-gradient(#fff 62%,#ff4f3e 62%)' : COLORS[k]}"></i>${name}</span>`,
    ).join('')
    strip.append(this.canvas, legend)
    ui.append(this.root)

    const { events } = game
    events.on('combat:hit', (h) => {
      const hero = o.hero()
      if (h.attacker === hero && (h.result === 'hit' || h.result === 'killed')) {
        this.hits++
        this.damage += h.damage
        this.quiet = 0
        this.hit = Math.round(h.damage).toString()
        this.waiting = { foe: h.target, hero: 0, them: 0 }
      } else if (h.target === hero || h.attacker === hero)
        this.hit = {
          blocked: 'block',
          parried: 'parry',
          dodged: 'dodge',
          immune: '',
          hit: Math.round(h.damage).toString(),
          killed: 'down',
        }[h.result]
      if (h.target === hero && h.result === 'hit') this.quiet = 9
    })
    events.on('combat:attack', (a) => {
      if (a.entity !== o.hero()) return
      if (this.quiet > 1.6) this.clear()
      this.moves.push(a.move)
      this.waiting = null
      if (this.moves.length > 9) this.moves.shift()
    })
  }

  private clear() {
    this.hits = this.damage = this.moves.length = 0
    this.advantage = ''
  }

  say(text: string) {
    if (this.caption.textContent !== text) this.caption.textContent = text
  }
  help(html: string) {
    this.side.innerHTML = html
  }

  /** Call once per drawn frame, after the characters have moved. */
  update(realDt: number) {
    // One column for every sixtieth of a second that passed for the person watching.
    this.clock = Math.min(this.clock + realDt, 0.25)
    while (this.clock >= 1 / 60 - 1e-6) {
      this.clock -= 1 / 60
      this.sample()
    }
    this.quiet += realDt
    this.fit()
    this.draw()
    this.showCombo()
    this.showBars(realDt)
  }

  private fit() {
    const [w, h] = [this.root.clientWidth, this.root.clientHeight]
    const k = Math.min(1.6, Math.max(0.5, Math.min(w / 1280, h / 720)))
    this.scale = k
    this.panel.style.transform = `scale(${k})`
    this.panel.style.width = `${w / k}px`
    this.panel.style.height = `${h / k}px`
  }

  private sample() {
    const { game, o } = this
    const { world, input } = game
    const hero = o.hero()
    const foe = o.focus()
    const a = stateOf(game, hero)
    const b = foe === null ? { state: 'dead' as State, held: false } : stateOf(game, foe)
    const f = world.exists(hero) ? world.get(hero, Fighter) : undefined
    const run = f?.attack ?? null
    let label = ''
    if (run && run !== this.last) label = `${run.move.id}  ${run.move.windup} · ${run.move.active} · ${run.move.recovery}`
    this.last = run
    const landed = run !== null && run.connected !== 'none'
    const dodge =
      run?.move.cancels.some(
        (c) =>
          c.into.includes('dodge') &&
          run.frame >= c.from &&
          run.frame <= (c.to ?? 1e9) &&
          (c.on === undefined || (c.on === 'hit') === landed),
      ) ?? true
    const press = Object.keys(PRESSES).find((k) => input.pressed(k))
    const free = a.state === 'free'
    this.cells.push({
      a: a.state,
      b: b.state,
      aHeld: a.held,
      bHeld: b.held,
      safe: (world.exists(hero) && (world.get(hero, Motor)?.invulnerable ?? 0) > 0) ?? false,
      chain: run ? run.frame >= run.move.link : free,
      dodge: dodge && (free || !!run),
      hit: this.hit,
      label,
      press: press ? PRESSES[press] : '',
    })
    this.hit = ''
    if (this.cells.length > 400) this.cells.splice(0, 100)
    // Who gets to move first, and by how much.
    const w = this.waiting
    if (w && !a.held) {
      const them = stateOf(game, w.foe).state
      if (run) w.hero++
      if (them !== 'free' && them !== 'guard') w.them++
      if (!run && (them === 'free' || them === 'guard')) this.waiting = null
      const d = w.them - w.hero
      if (!run || !this.waiting) this.advantage = `${d >= 0 ? '+' : '−'}${Math.abs(d)} frames`
    }
  }

  private draw() {
    const { canvas } = this
    const dpr = Math.min(2, window.devicePixelRatio || 1) * this.scale
    const [w, h] = [canvas.clientWidth, canvas.clientHeight]
    if (w === 0) return
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    const g = canvas.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const left = 58
    const step = 8
    const n = Math.floor((w - left) / step)
    const from = Math.max(0, this.cells.length - n)
    const [topA, tall, topB] = [38, 17, 74]
    g.textBaseline = 'middle'
    g.shadowColor = 'rgba(0,0,0,.8)'
    g.shadowBlur = 3
    g.font = '600 12.5px system-ui, sans-serif'
    g.fillStyle = '#fff'
    g.fillText('Hero', 0, topA + tall / 2)
    g.fillText('Foe', 0, topB + tall / 2)
    g.shadowBlur = 0
    let clear = -99
    for (let i = from; i < this.cells.length; i++) {
      const c = this.cells[i]
      const x = left + (i - from) * step
      const cell = (y: number, s: State, held: boolean) => {
        g.fillStyle = 'rgba(8,10,18,.55)'
        g.fillRect(x, y, step, tall)
        g.fillStyle = COLORS[s]
        g.fillRect(x, y + 0.5, step - 1.4, tall - 1)
        if (held) {
          g.fillStyle = '#fff'
          g.fillRect(x, y + 0.5, step - 1.4, tall * 0.62)
        }
      }
      cell(topA, c.a, c.aHeld)
      cell(topB, c.b, c.bHeld)
      if (c.safe) {
        g.fillStyle = '#7ff5e4'
        g.fillRect(x, topA - 4, step, 2.4)
      }
      // Below the hero: when the next attack may start, and when a dodge may.
      if (c.a !== 'free') {
        if (c.chain) {
          g.fillStyle = 'rgba(255,255,255,.95)'
          g.fillRect(x, topA + tall + 2.5, step, 2.2)
        }
        if (c.dodge) {
          g.fillStyle = '#36d3b8'
          g.fillRect(x, topA + tall + 6.5, step, 2.2)
        }
      }
      g.shadowBlur = 3
      if (c.press) {
        g.fillStyle = '#fff'
        g.font = '700 10.5px system-ui, sans-serif'
        g.fillText(c.press, x, topA - 11)
      }
      if (c.label && x > clear) {
        g.fillStyle = '#fff'
        g.font = '600 12.5px system-ui, sans-serif'
        g.fillText(c.label, x, 9)
        clear = x + g.measureText(c.label).width + 10
      }
      if (c.hit) {
        g.fillStyle = '#fff'
        g.font = '700 12px system-ui, sans-serif'
        g.fillText(c.hit, x, topB + tall + 8)
      }
      g.shadowBlur = 0
    }
  }

  private showCombo() {
    const { hits, damage, moves } = this
    this.combo.style.opacity = this.quiet < 1.6 && hits > 0 ? '1' : '0'
    if (hits === 0) return
    const html = `<div style="display:flex;align-items:baseline;gap:9px;line-height:1"><b style="font-size:52px;font-weight:680;letter-spacing:-2px">${hits}</b><span style="font-size:18px;font-weight:600">${hits === 1 ? 'hit' : 'hits'}</span></div>
      <div style="font-size:16px;margin-top:8px"><b>${Math.round(damage)}</b> damage</div>
      <div style="font-size:14px;margin-top:3px;min-height:1.5em">${this.advantage}</div>
      <div style="font-size:14px;line-height:1.5;margin-top:8px;opacity:.95">${moves.map((m) => `<div>${m}</div>`).join('')}</div>`
    if (this.combo.innerHTML !== html) this.combo.innerHTML = html
  }

  /** Health, with poise under it, over every head. */
  private showBars(dt: number) {
    const { world } = this.game
    const list = [...this.o.foes(), { entity: this.o.hero(), name: '' }]
    for (const [e, b] of this.bars)
      if (!list.some((f) => f.entity === e)) {
        b.el.remove()
        this.bars.delete(e)
      }
    const [w, h] = [this.root.clientWidth, this.root.clientHeight]
    for (const { entity: e } of list) {
      const c = world.exists(e) ? world.get(e, Combatant) : undefined
      const t = world.exists(e) ? world.get(e, Transform) : undefined
      let b = this.bars.get(e)
      if (!b) {
        const el = document.createElement('div')
        const mine = e === this.o.hero()
        el.style.cssText =
          'position:absolute;left:0;top:0;width:74px;margin-left:-37px;will-change:transform;transition:opacity .3s;transform-origin:50% 100%'
        el.innerHTML = `<div style="height:5px;background:#0009;position:relative"><div style="position:absolute;inset:0;background:#fff;transform-origin:0 0"></div><div style="position:absolute;inset:0;background:${mine ? '#69d58a' : '#e8503f'};transform-origin:0 0"></div></div><div style="height:2.5px;margin-top:1.5px;background:#0009"><div style="height:100%;background:#f3d9a0;transform-origin:0 0"></div></div>`
        const [ghost, hp] = [...(el.firstElementChild as HTMLElement).children] as HTMLElement[]
        b = { el, hp, ghost, poise: el.lastElementChild?.firstElementChild as HTMLElement, shown: 1 }
        this.root.append(el)
        this.bars.set(e, b)
      }
      v.set(0, 0, 9)
      if (c && t)
        v.copy(t.viewPosition)
          .setY(t.viewPosition.y + 2.05)
          .sub(this.game.origin)
          .project(this.render.camera)
      const seen = c !== undefined && !c.dead && v.z > 0 && v.z < 1
      b.el.style.opacity = seen ? '1' : '0'
      if (!c || !seen) continue
      const k = c.hp / c.maxHp
      b.shown = b.shown > k ? Math.max(k, b.shown - dt * 0.55) : k
      b.hp.style.transform = `scaleX(${k})`
      b.ghost.style.transform = `scaleX(${b.shown})`
      b.poise.style.transform = `scaleX(${Math.max(0, c.poise / c.maxPoise)})`
      b.el.style.transform = `translate(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px,${((0.5 - v.y * 0.5) * h).toFixed(1)}px) scale(${this.scale.toFixed(3)})`
    }
  }
}

/** Everything about a move on one line. */
export function describe(combat: Combat, e: Entity, id: string): string {
  const m = combat.movesOf(e).moves[id]
  if (!m) return id
  const f = framesOf(m)
  return `${id}: ${m.windup} / ${m.active} / ${m.recovery}, ${f.total} frames`
}
