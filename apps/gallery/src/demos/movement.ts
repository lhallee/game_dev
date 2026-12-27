import { Order, Transform } from '@gf/core'
import { cameraModule, Motor, type MoveEvent, type MoveMode, MoveState, movementModule, playerModule, touchControls } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { demo } from '../demo.ts'
import { buildPlayground, LineBot, restart } from './lib/playground.ts'
import { dressPlayground } from './lib/playground-look.ts'
import { RunnerFigure } from './lib/runner.ts'
import { SpeedTrail } from './lib/trail.ts'

const params = new URLSearchParams(location.search)
const still = params.has('shot')

export default demo({
  title: 'Movement',
  about: 'A training ground where one unbroken line uses every move. Watch the run, then click to play it yourself.',
  techniques: ['movement'],
  shotAt: 5.9,
  async setup({ game, render }) {
    await game.use(procgenModule({ resolution: render.quality.name === 'high' || render.quality.name === 'ultra' ? 1024 : 512 }))
    await game.use(physicsModule(), movementModule(), cameraModule(), playerModule())
    const ground = buildPlayground(game)
    const { player } = ground
    dressPlayground(game, render, game.service('surfaces'), ground)

    const env = render.environment
    env.setTimeOfDay(9.4)
    env.sunDirection.set(-0.58, 0.56, 0.6).normalize()
    env.clouds.cover = 0.34
    env.rebuildSky()

    const cam = game.service('camera')
    const m = game.world.need(player, Motor)
    const s = game.world.need(player, MoveState)
    const t = game.world.need(player, Transform)
    const figure = new RunnerFigure()
    const trail = new SpeedTrail()
    render.add(figure.object, trail.mesh)
    const hud = new Hud(document.getElementById('ui') as HTMLElement)

    game.events.on('move', (e) => {
      if (e.entity !== player) return
      figure.on(e)
      hud.on(e)
    })
    game.system('update', Order.update.anim, 'movement:figure', (dt) => figure.update(dt, m, s, t.viewPosition, m.anchor))
    game.system('update', Order.update.vfx, 'movement:trail', (dt) => {
      trail.update(dt, figure.center, m.velocity.length(), render.view.position)
      // With the camera right against its back, the figure would only block the view.
      figure.object.visible = cam.follow.visibility > 0.3
      hud.update(dt, m.mode, Math.hypot(m.velocity.x, m.velocity.z), m.velocity.y, s.crouching)
    })

    restart(game, player)
    let bot: LineBot | null = new LineBot(game, player)
    if (still) return
    play(game, player, render.renderer.domElement as HTMLCanvasElement, hud, {
      get watching() {
        return bot !== null
      },
      get over() {
        return bot?.done ?? false
      },
      watch() {
        bot?.end()
        restart(game, player)
        bot = new LineBot(game, player)
      },
      take() {
        bot?.end()
        bot = null
      },
    })
  },
})

interface Show {
  /** Nobody has taken the controls yet. */
  readonly watching: boolean
  /** The run has reached its end. */
  readonly over: boolean
  watch(): void
  take(): void
}

/** Hand the controls to whoever is at the keyboard, and take them back on request. */
function play(game: Parameters<typeof buildPlayground>[0], player: number, canvas: HTMLCanvasElement, hud: Hud, show: Show) {
  const input = game.attachInput(canvas)
  // The gallery turns the view by dragging. Here the camera follows the player instead.
  for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
  const start = (keys: boolean) => {
    if (!show.watching) return
    show.take()
    restart(game, player)
    hud.help(keys ? 'keys' : 'none')
  }
  let touch = false
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch') {
      if (!touch) touchControls(game, canvas.parentElement as HTMLElement)
      touch = true
    } else input.lockPointer()
    start(!touch)
  })
  window.addEventListener('gamepadconnected', () => start(false))
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyR') restart(game, player)
    if (e.code === 'KeyB') {
      show.watch()
      hud.help('watch')
    }
  })
  hud.help('watch')
  let rest = 0
  game.system('update', Order.update.logic, 'movement:again', (dt) => {
    // Fell off the edge of the world.
    if (game.world.need(player, Transform).position.y < -40) restart(game, player)
    // Watched to the end: catch a breath and go around again.
    rest = show.over ? rest + dt : 0
    if (rest > 2.5) show.watch()
  })
}

const NAMES: Record<MoveMode, string> = {
  ground: 'Run',
  slide: 'Slide',
  air: 'Air',
  climb: 'Climb',
  wallrun: 'Wall run',
  mantle: 'Vault',
  dash: 'Dash',
  glide: 'Glide',
  grapple: 'Grapple',
  fly: 'Fly',
  swim: 'Swim',
  locked: '',
}
const MOMENTS: Partial<Record<MoveEvent['kind'], string>> = {
  jump: 'Jump',
  airjump: 'Double jump',
  walljump: 'Wall jump',
  slide: 'Slide',
  dash: 'Dash',
  dodge: 'Roll',
  climb: 'Climb',
  mantle: 'Vault',
  wallrun: 'Wall run',
  glide: 'Glide',
  grapple: 'Grapple',
}

const CONTROLS = [
  ['WASD', 'Move'],
  ['Space', 'Jump, again for a double jump, again to glide'],
  ['Ctrl or C', 'Slide'],
  ['Alt or X', 'Dash'],
  ['G', 'Grapple'],
  ['V', 'Open or fold the wing'],
  ['R', 'Back to the start'],
  ['B', 'Watch the run'],
]

/** Speed, mode, and the last few moves. */
class Hud {
  private readonly speed: HTMLElement
  private readonly mode: HTMLElement
  private readonly bar: HTMLElement
  private readonly chain: HTMLElement
  private readonly side: HTMLElement
  private shown = 0
  private readonly moves: { name: string; age: number; el: HTMLElement }[] = []

  constructor(ui: HTMLElement) {
    const root = document.createElement('div')
    root.style.cssText =
      'position:absolute;inset:0;pointer-events:none;color:#fff;text-shadow:0 1px 3px #0009,0 0 14px #0006;font-variant-numeric:tabular-nums'
    root.innerHTML = `
      <div style="position:absolute;left:4%;bottom:6%;width:240px">
        <div style="display:flex;align-items:baseline;gap:8px;line-height:1">
          <b data-k="speed" style="font-size:58px;font-weight:650;letter-spacing:-2px">0</b>
          <span style="font-size:17px;opacity:.85">m/s</span>
          <span data-k="mode" style="font-size:20px;font-weight:600;margin-left:10px"></span>
        </div>
        <div style="height:4px;margin-top:12px;background:#fff3;border-radius:2px;overflow:hidden">
          <div data-k="bar" style="height:100%;width:100%;transform-origin:0 0;border-radius:2px;background:linear-gradient(90deg,#6fd0ff,#ffc163 60%,#ff7a3c)"></div>
        </div>
      </div>
      <div data-k="chain" style="position:absolute;left:4%;bottom:calc(6% + 92px);display:flex;flex-direction:column-reverse;gap:3px;font-size:15px;font-weight:550"></div>
      <div data-k="side" style="position:absolute;right:4%;bottom:6%;font-size:14px;line-height:1.7;text-align:right"></div>`
    ui.append(root)
    const pick = (k: string) => root.querySelector(`[data-k=${k}]`) as HTMLElement
    this.speed = pick('speed')
    this.mode = pick('mode')
    this.bar = pick('bar')
    this.chain = pick('chain')
    this.side = pick('side')
  }

  help(kind: 'watch' | 'keys' | 'none') {
    const verb = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'
    const invite = `<div style="font-size:18px;font-weight:600">${verb} to play</div>`
    this.side.innerHTML =
      kind !== 'keys'
        ? kind === 'watch'
          ? invite
          : ''
        : CONTROLS.map(
            ([k, what]) => `<div>${what} <b style="display:inline-block;min-width:74px;margin-left:10px;text-align:left">${k}</b></div>`,
          ).join('')
  }

  on(e: MoveEvent) {
    const name = MOMENTS[e.kind]
    if (!name || (name === 'Slide' && this.moves.at(-1)?.name === 'Slide')) return
    const el = document.createElement('div')
    el.textContent = name
    this.chain.prepend(el)
    this.moves.push({ name, age: 0, el })
    if (this.moves.length > 6) this.moves.shift()?.el.remove()
  }

  update(dt: number, mode: MoveMode, flat: number, rise: number, crouching: boolean) {
    const speed = mode === 'climb' || mode === 'air' || mode === 'glide' || mode === 'grapple' ? Math.hypot(flat, rise) : flat
    this.shown += (speed - this.shown) * (1 - Math.exp(-16 * dt))
    this.speed.textContent = this.shown.toFixed(0)
    this.bar.style.transform = `scaleX(${Math.min(1, this.shown / 26)})`
    this.mode.textContent = mode === 'ground' ? (flat < 0.4 ? 'Stand' : crouching ? 'Crouch' : flat > 6.6 ? 'Sprint' : 'Run') : NAMES[mode]
    for (const move of this.moves) {
      move.age += dt
      move.el.style.opacity = String(Math.max(0, Math.min(1, 3.2 - move.age)))
    }
  }
}
