import type { Entity } from '@gf/core'
import { DEG } from '@gf/core'
import type { Rig } from '@gf/movement'
import type { DemoContext } from '../../demo.ts'

/** A fight that plays itself until someone wants to. */
export interface Performance {
  readonly mode: 'watch' | 'play'
  /** Who to lock on to, if there's one foe that matters. */
  readonly rival: Entity | null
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
    cam.face(0, -4 * DEG)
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
