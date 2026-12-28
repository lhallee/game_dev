/** A row of small pictures to choose a look from. Each is taken from the real scene, so it shows exactly what a click gives. */
import { Order } from '@gf/core'
import type { DemoContext } from '../../demo.ts'

export interface Choices {
  names: string[]
  /** The one shown first. */
  now: string
  /** Give the scene this look at once. */
  show(name: string): void
  /** Somebody picked one. Without this, the scene changes at once. */
  pick?(name: string): void
  /** The look changes light and shade, not only color. Smoothing over time then needs a few frames to forget the last look. */
  relit?: boolean
}

export function choices({ game, render }: DemoContext, o: Choices) {
  let now = o.now
  const bar = document.createElement('div')
  bar.style.cssText =
    'position:absolute;left:0;right:0;bottom:16px;display:flex;justify-content:center;gap:10px;padding:0 16px;font:500 11.5px/1 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c;letter-spacing:.03em'
  const tiles = o.names.map((name) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.style.cssText = 'all:unset;cursor:pointer;pointer-events:auto;text-align:center;flex:0 1 128px'
    const picture = document.createElement('img')
    picture.alt = ''
    picture.style.cssText =
      'display:block;width:100%;aspect-ratio:16/9;border-radius:6px;margin-bottom:7px;background:#0006;object-fit:cover;transition:box-shadow .3s'
    b.append(picture, name)
    b.onclick = () => {
      now = name
      mark()
      ;(o.pick ?? o.show)(name)
    }
    bar.append(b)
    return { name, picture }
  })
  const mark = () => {
    for (const t of tiles)
      t.picture.style.boxShadow = t.name === now ? '0 0 0 2px #fff,0 6px 18px #000a' : '0 0 0 1px #ffffff45,0 4px 12px #0007'
  }
  mark()
  document.getElementById('ui')?.append(bar)
  const off = game.system('render', Order.render.after, 'gallery:choices', () => {
    off()
    const frames = o.relit && render.quality.aa === 'traa' ? 4 : 1
    const draw = (name: string) => {
      o.show(name)
      for (let i = 0; i < frames; i++) {
        // Shared uniforms are sent once per counted frame.
        render.renderer.updateFrame()
        render._draw()
      }
    }
    for (const t of tiles) {
      draw(t.name)
      t.picture.src = render.renderer.domElement.toDataURL('image/jpeg', 0.85)
    }
    draw(now)
  })
}
