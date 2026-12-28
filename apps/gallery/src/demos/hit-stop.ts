import { audioModule } from '@gf/audio'
import { type Combat, Combatant, combatModule, Fighter, feel, movesets, Reaction } from '@gf/combat'
import { at, type Entity, Order, Player } from '@gf/core'
import { cameraModule, lookFrom, Motor, movementModule, type Pose, type Rig } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { combatFx } from './lib/combat-fx.ts'
import { courtyard } from './lib/courtyard.ts'
import { duelists } from './lib/duelist.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

const BLOWS = [
  { name: 'Light cut', weapon: 'longsword', move: 'rise' },
  { name: 'Heavy cut', weapon: 'longsword', move: 'cleave' },
  { name: 'Launcher', weapon: 'longsword', move: 'uplift' },
  { name: 'Hammer', weapon: 'hammer', move: 'battering' },
]
const STRENGTHS = [3, 6, 9, 14]
/** Pictures in a strip, and how many of them come before contact. A still has less time, so it shows fewer. */
const SHOTS = still ? 11 : 16
const BEFORE = 2

export default demo({
  title: 'Hit stop',
  about:
    'The same blow twice, first without hit stop and then with it. For a few frames at contact both bodies hold still, so the eye has time to read the hit. Nothing else changes. Short stops hold only the two fighters while the sparks fly on; long ones stop everything.',
  techniques: ['hit-stop'],
  shotAt: 0,
  async setup(ctx) {
    const { game, render } = ctx
    await game.use(procgenModule(), physicsModule(), movementModule(), cameraModule(), combatModule({ control: false }), vfxModule())
    if (!still) await game.use(audioModule())
    courtyard(ctx)
    const canvas = render.renderer.domElement as HTMLCanvasElement
    const cast = duelists(ctx)
    const stage = new Stage(game.service('combat') as Combat, (e, hero) =>
      cast.add(e, hero ? 'swordsman' : 'guard', hero ? 'plain' : 'heavy'),
    )
    combatFx(ctx, { palette: (e) => (e === stage.hero ? 'hero-steel' : 'threat'), bodies: () => cast.list, fade: 0 })

    const cam = game.service('camera')
    cam.use(new SideRig(), { seconds: 0 })
    const film = new Film(document.getElementById('ui') as HTMLElement, canvas, stage)
    game.system('render', Order.render.after + 50, 'film', () => film.expose(game.time.realDt))
    stage.play(Number(params.get('blow') ?? 1), Number(params.get('stop') ?? (still ? 6 : 9)))
    cam.snap()

    if (!still) {
      // The gallery turns the view by dragging, but here it stays put.
      for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
      return film.controls()
    }
    // Fill both strips, then stop on the blow, before the picture is taken.
    const { device } = render.renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }
    const play = async (done: () => boolean) => {
      for (let i = 0; i < 600 && !done(); i++) {
        const draw = film.close
        game.tick(1 / 60, { draw })
        if (draw) await device?.queue.onSubmittedWorkDone()
      }
    }
    // The strips are small, so film them small. A screenshot only has so long to finish.
    canvas.style.width = '320px'
    canvas.style.height = `${Math.round((320 * innerHeight) / innerWidth)}px`
    await play(() => film.full)
    canvas.style.width = canvas.style.height = ''
    film.done = true
    stage.pass(true)
    await play(() => stage.landed)
  },
})

/** One attacker, one target, and the same blow over and over. */
class Stage {
  readonly combat: Combat
  hero: Entity = -1
  foe: Entity = -1
  blow = 1
  /** Frames of hit stop when it's on. */
  frames = 9
  /** The pass going on now has hit stop. */
  on = false
  landed = false
  /** Keep to one of the two instead of taking turns. */
  only: boolean | null = null
  onPass: (() => void) | null = null
  private time = 0
  private struck = false
  private held = ''
  private readonly enter: (e: Entity, hero: boolean) => void

  constructor(combat: Combat, enter: (e: Entity, hero: boolean) => void) {
    this.combat = combat
    this.enter = enter
    const { game } = combat
    game.system('fixed', Order.fixed.intent, 'stage', (dt) => this.step(dt))
    game.events.on('combat:hit', (h) => {
      if (h.attacker === this.hero) this.landed = true
    })
  }

  play(blow: number, frames: number) {
    const { world } = this.combat.game
    const { weapon } = BLOWS[blow]
    this.blow = blow
    this.frames = frames
    if (weapon !== this.held) {
      this.held = weapon
      if (world.exists(this.hero)) world.destroy(this.hero)
      this.hero = world.spawn(at(0, 0, 0), Motor(), Combatant({ team: 'a', hp: 900, maxHp: 900 }), Fighter({ weapons: [weapon] }), Player())
      this.enter(this.hero, true)
    }
    if (!world.exists(this.foe)) {
      const body = Combatant({ team: 'b', hp: 900, maxHp: 900, poise: 45, maxPoise: 45 })
      this.foe = world.spawn(at(0, 0, 0), Motor(), body, Fighter({ weapons: ['longsword'] }))
      this.enter(this.foe, false)
    }
    this.pass(false)
  }

  /** Both back on their marks. */
  pass(on: boolean) {
    const { game } = this.combat
    const movement = game.service('movement')
    this.on = this.only ?? on
    this.time = 0
    this.landed = this.struck = false
    movement.place(this.hero, 0.3, 0, 1.25, 0)
    movement.place(this.foe, 0.3, 0, -1.05, Math.PI)
    this.combat.restore(this.hero)
    this.combat.restore(this.foe)
    // The one thing that differs between the two.
    const { weapon, move } = BLOWS[this.blow]
    const own = movesets.get(weapon)?.moves[move].hit.hitStop ?? 0.1
    feel.hitStop = this.on ? this.frames / 60 / own / feel.intensity : 0
    this.onPass?.()
  }

  /** Frames until contact is possible, or null when no blow is on its way. */
  get due(): number | null {
    const run = this.combat.game.world.get(this.hero, Fighter)?.attack
    return run && !this.landed ? run.move.windup - run.frame : null
  }

  private step(dt: number) {
    this.time += dt
    if (!this.struck && this.time > 0.45) this.struck = this.combat.attack(this.hero, BLOWS[this.blow].move, this.foe)
    if (this.time > 2.5) this.pass(!this.on)
  }
}

const target = new THREE.Vector3(0.3, 0.66, 0.05)

/** Close, low, and still, looking into the moonlight. Only the kick of the hit moves it. */
class SideRig implements Rig {
  update(_dt: number, out: Pose) {
    out.position.set(5.05, 1.2, 0.45)
    lookFrom(out.position, target, 0, out.quaternion)
    out.fov = 39
  }
}

interface Strip {
  canvas: HTMLCanvasElement
  g: CanvasRenderingContext2D
  taken: number
}

/** Two strips of film, one picture for every sixtieth of a second, lined up on the moment of contact. */
class Film {
  /** Stop taking pictures. */
  done = false
  private readonly view: HTMLCanvasElement
  private readonly stage: Stage
  private readonly root = document.createElement('div')
  private readonly strips: [Strip, Strip]
  /** The last few pictures before a blow that hasn't landed yet. */
  private lead: HTMLCanvasElement[] = []
  private clock = 0

  constructor(ui: HTMLElement, view: HTMLCanvasElement, stage: Stage) {
    this.view = view
    this.stage = stage
    // Laid out for a 1280 by 720 window, then scaled to the one it's in.
    this.root.style.cssText =
      'position:absolute;left:0;top:0;width:1280px;transform-origin:0 0;pointer-events:none;color:#fff;text-shadow:0 1px 3px #000b,0 0 12px #0008;font-variant-numeric:tabular-nums'
    this.root.innerHTML = `
      <div data-k="title" style="position:absolute;left:40px;top:30px;font-size:30px;font-weight:650;line-height:1.3"></div>
      <div data-k="side" style="position:absolute;right:40px;top:30px;display:grid;grid-template-columns:auto auto;gap:7px 14px;align-items:center;font-size:14px;pointer-events:auto"></div>
      <div data-k="strips" style="position:absolute;left:40px;right:40px;bottom:26px;display:grid;grid-template-columns:auto 1fr;gap:9px 18px;align-items:center;font-size:16px;font-weight:600"></div>`
    const film = this.pick('strips')
    const strip = (name: string): Strip => {
      const label = document.createElement('div')
      label.textContent = name
      const canvas = document.createElement('canvas')
      canvas.width = SHOTS * 140
      canvas.height = 154
      canvas.style.cssText = `display:block;width:${(SHOTS / 16) * 100}%`
      film.append(label, canvas)
      return { canvas, g: canvas.getContext('2d') as CanvasRenderingContext2D, taken: 0 }
    }
    this.strips = [strip('Without'), strip('With')]
    const key = document.createElement('div')
    key.style.cssText = 'grid-column:2;font-size:14px;font-weight:500'
    const mark = (color: string) => `<i style="display:inline-block;width:26px;height:6px;margin:0 8px 2px 0;background:${color}"></i>`
    key.innerHTML = `One picture every 1/60 s <span style="margin-left:26px">${mark(HIT)}contact</span><span style="margin-left:26px">${mark(HELD)}held still</span>`
    film.append(key)
    ui.append(this.root)
    const fit = () => {
      const k = Math.min(innerWidth / 1280, innerHeight / 640)
      this.root.style.transform = `scale(${k})`
      this.root.style.width = `${innerWidth / k}px`
      this.root.style.height = `${innerHeight / k}px`
    }
    addEventListener('resize', fit)
    fit()
    stage.onPass = () => this.begin()
  }

  private pick(k: string) {
    return this.root.querySelector(`[data-k=${k}]`) as HTMLElement
  }
  private get strip() {
    return this.strips[this.stage.on ? 1 : 0]
  }
  get full() {
    return this.strips.every((s) => s.taken >= SHOTS)
  }
  /** Contact is near, so frames matter. One extra lets the picture settle. */
  get close() {
    const { due, landed } = this.stage
    return !this.done && (landed ? this.strip.taken < SHOTS : due !== null && due < BEFORE + 1)
  }

  private begin() {
    const { on, frames } = this.stage
    this.lead = []
    this.clock = 0
    if (!this.done) this.strip.taken = 0
    this.pick('title').innerHTML = on
      ? `With hit stop<div style="font-size:18px;font-weight:550">${frames} frames, ${Math.round((frames / 60) * 1000)} ms</div>`
      : 'Without hit stop'
  }

  /** Called right after a frame has been drawn, while the canvas still holds it. */
  expose(realDt: number) {
    const { stage, strip: s } = this
    if (!this.close) return
    this.clock += realDt
    if (this.clock < 1 / 60 - 1e-4) return
    this.clock = Math.min(this.clock - 1 / 60, 1 / 60)
    if (!stage.landed) {
      this.lead.push(this.take())
      if (this.lead.length > BEFORE) this.lead.shift()
      return
    }
    if (s.taken === 0) {
      s.g.clearRect(0, 0, s.canvas.width, s.canvas.height)
      s.taken = BEFORE - this.lead.length
      for (const picture of this.lead) this.lay(s, picture, REST)
      this.lay(s, this.take(), HIT)
      return
    }
    const { time, world } = stage.combat.game
    const stopped = time.dt < time.realDt * time.baseScale * 0.5
    const held = stopped || world.get(stage.foe, Reaction)?.still === true
    this.lay(s, this.take(), held ? HELD : REST)
  }

  /** The part of the view where the blow lands. */
  private take() {
    const { view } = this
    const c = document.createElement('canvas')
    c.width = 270
    c.height = 280
    const h = view.height * 0.56
    const w = (h * c.width) / c.height
    c.getContext('2d')?.drawImage(view, view.width * 0.545 - w / 2, view.height * 0.14, w, h, 0, 0, c.width, c.height)
    return c
  }

  private lay(s: Strip, picture: HTMLCanvasElement, mark: string) {
    const x = s.taken++ * 140
    s.g.drawImage(picture, x, 0, 135, 140)
    s.g.fillStyle = mark
    s.g.fillRect(x, 145, 135, 9)
  }

  controls() {
    const { stage } = this
    const { time } = stage.combat.game
    const rows: (() => void)[] = []
    const row = <T>(name: string, options: [string, T][], now: () => T, set: (v: T) => void) => {
      const label = document.createElement('div')
      label.textContent = name
      label.style.textAlign = 'right'
      const box = document.createElement('div')
      box.style.cssText = 'display:flex;gap:5px'
      const buttons = options.map(([text, value]) => {
        const b = document.createElement('button')
        b.textContent = text
        b.style.cssText =
          'font:600 13.5px system-ui,sans-serif;color:#fff;border:0;border-radius:4px;padding:6px 11px;cursor:pointer;white-space:nowrap'
        b.onclick = () => {
          set(value)
          for (const show of rows) show()
        }
        return b
      })
      box.append(...buttons)
      this.pick('side').append(label, box)
      const show = () => {
        for (const [i, [, value]] of options.entries()) buttons[i].style.background = value === now() ? '#d9482f' : 'rgba(10,14,26,.66)'
      }
      rows.push(show)
      show()
    }
    row(
      'Blow',
      BLOWS.map((b, i): [string, number] => [b.name, i]),
      () => stage.blow,
      (i) => stage.play(i, stage.frames),
    )
    row(
      'Hit stop',
      STRENGTHS.map((n): [string, number] => [`${n} frames`, n]),
      () => stage.frames,
      (n) => stage.play(stage.blow, n),
    )
    row<boolean | null>(
      'Show',
      [
        ['In turn', null],
        ['Without', false],
        ['With', true],
      ],
      () => stage.only,
      (v) => (stage.only = v),
    )
    row(
      'Speed',
      [
        ['Full', 1],
        ['Half', 0.5],
        ['Fifth', 0.2],
      ],
      () => time.baseScale,
      (v) => (time.baseScale = v),
    )
  }
}

const HIT = '#ff4f3e'
const HELD = '#ffffff'
const REST = 'rgba(255,255,255,.22)'
