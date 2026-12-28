import { DEG, type Entity, type Game } from '@gf/core'
import type { Rig } from '@gf/movement'
import type { Object3D } from 'three'
import type { DemoContext } from '../../demo.ts'

/** A fight that plays itself until someone wants to. */
export interface Performance {
  readonly mode: 'watch' | 'play'
  /** Who to lock on to, if there's one foe that matters. */
  readonly rival: Entity | null
  /** Which way the hero starts out facing, in radians. */
  readonly facing?: number
  start(mode: 'watch' | 'play'): void
}

/** Click, or connect a gamepad, to take the hero over. R starts again, B hands them back, and F2 shows what everyone is thinking. */
export function takeOver({ game, render }: DemoContext, show: Performance, film: Rig) {
  const canvas = render.renderer.domElement as HTMLCanvasElement
  const cam = game.service('camera')
  const input = game.attachInput(canvas)
  // The gallery turns the view by dragging. Here the mouse aims and attacks instead.
  for (const kind of ['pointermove', 'wheel']) canvas.addEventListener(kind, (e) => e.stopImmediatePropagation())
  const play = () => {
    show.start('play')
    cam.face(show.facing ?? 0, -4 * DEG)
    cam.use(cam.follow, { seconds: 0.7 })
    if (show.rival !== null) cam.lockOn(show.rival)
  }
  canvas.addEventListener('mousedown', () => {
    if (show.mode === 'watch') play()
    input.lockPointer()
  })
  window.addEventListener('gamepadconnected', () => show.mode === 'watch' && play())
  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2') game.service('ai:view').debug.toggle()
    if (show.mode !== 'play') return
    if (e.code === 'KeyR') play()
    if (e.code === 'KeyB') {
      show.start('watch')
      cam.lockOn(null)
      cam.use(film, { seconds: 0.7 })
    }
  })
  cam.use(film, { seconds: 0 })
  cam.snap()
}

/** Gives everyone a body from `animModule`, and keeps them in the form `combatFx` asks for. */
export function dresser(game: Game) {
  const anim = game.service('anim')
  const list: { entity: Entity; person: { rig: { object: Object3D } } }[] = []
  return {
    list,
    add(e: Entity, look: string) {
      for (let i = list.length - 1; i >= 0; i--) if (!game.world.exists(list[i].entity)) list.splice(i, 1)
      const body = anim.dress(e, look)
      if (body) list.push({ entity: e, person: { rig: { object: body.object } } })
    },
  }
}
