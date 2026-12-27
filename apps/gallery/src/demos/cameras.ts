import { type Entity, type Game, Order, Transform } from '@gf/core'
import { cameraModule, Motor, MoveState, movementModule, playerModule } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { procgenModule } from '@gf/procgen'
import { demo } from '../demo.ts'
import { CameraTour, GIANT, VIEWS, type View } from './lib/camera-tour.ts'
import { buildPlayground } from './lib/playground.ts'
import { dressPlayground } from './lib/playground-look.ts'
import { type RunnerColors, RunnerFigure } from './lib/runner.ts'

const params = new URLSearchParams(location.search)

export default demo({
  title: 'Cameras',
  about: 'Every camera in the box, blending from one to the next. Keys 1 to 9 pick one, and clicking takes control of the character.',
  techniques: ['movement'],
  shotAt: 11.5,
  async setup({ game, render }) {
    await game.use(procgenModule({ resolution: 512 }))
    await game.use(physicsModule(), movementModule(), cameraModule(), playerModule())
    const ground = buildPlayground(game)
    dressPlayground(game, render, game.service('surfaces'), ground)
    const env = render.environment
    env.setTimeOfDay(9.4)
    env.sunDirection.set(-0.58, 0.56, 0.6).normalize()
    env.clouds.cover = 0.34
    env.rebuildSky()

    const tour = new CameraTour(game, ground.player)
    const dress = (who: Entity, colors: Partial<RunnerColors>, scale = 1) => {
      const figure = new RunnerFigure(colors)
      figure.object.scale.setScalar(scale)
      render.add(figure.object)
      animate(game, who, figure)
      return figure
    }
    const hero = dress(ground.player, {})
    dress(tour.cast.rival, { cloth: '#3c3440', tunic: '#7d2f3a', scarf: '#e6b04a', hair: '#1f1b22' })
    dress(tour.cast.giant, { cloth: '#3a4148', tunic: '#66707a', scarf: '#5d8f86', hair: '#d9dde0' }, GIANT / 1.75)
    // Seen through their own eyes, or from right behind, the player's body would only block the view.
    const cam = game.service('camera')
    game.system('update', Order.update.vfx, 'tour:eyes', () => {
      hero.object.visible = VIEWS[tour.index]?.name !== 'First person' && (cam.rig !== cam.follow || cam.follow.visibility > 0.3)
    })

    tour.onChange = caption(document.getElementById('ui') as HTMLElement)
    if (params.has('view')) {
      tour.hold = true
      tour.show(Number(params.get('view')) - 1)
    }
    if (params.has('shot')) return

    const canvas = render.renderer.domElement as HTMLCanvasElement
    const input = game.attachInput(canvas)
    for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
    canvas.addEventListener('mousedown', () => {
      tour.auto = false
      game.input.setMove(null)
      input.lockPointer()
    })
    window.addEventListener('keydown', (e) => {
      const n = /^Digit([1-9])$/.exec(e.code)
      if (n) tour.show(Number(n[1]) - 1)
    })
  },
})

function animate(game: Game, who: Entity, figure: RunnerFigure) {
  const m = game.world.need(who, Motor)
  const s = game.world.need(who, MoveState)
  const t = game.world.need(who, Transform)
  game.events.on('move', (e) => void (e.entity === who && figure.on(e)))
  game.system('update', Order.update.anim, `figure:${who}`, (dt) => figure.update(dt, m, s, t.viewPosition, m.anchor))
}

function caption(ui: HTMLElement) {
  const root = document.createElement('div')
  root.style.cssText = 'position:absolute;inset:0;pointer-events:none;color:#fff;text-shadow:0 1px 3px #0009,0 0 14px #0006'
  root.innerHTML = `<div style="position:absolute;left:4%;bottom:6%;max-width:min(60%,calc(92% - 190px))"></div>
    <div style="position:absolute;right:4%;bottom:6%;font-size:14px;line-height:1.65;text-align:right"></div>`
  ui.append(root)
  const [now, list] = root.children
  return (view: View, index: number) => {
    now.innerHTML = `<b style="font-size:30px;font-weight:650">${view.name}</b><div style="font-size:16px;opacity:.9">${view.note}</div>`
    list.innerHTML = VIEWS.map(
      (v, i) =>
        `<div style="opacity:${i === index ? 1 : 0.6};font-weight:${i === index ? 700 : 400}">${v.name} <b style="display:inline-block;width:14px">${i + 1}</b></div>`,
    ).join('')
  }
}
