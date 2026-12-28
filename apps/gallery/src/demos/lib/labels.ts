/** Words that stay on a place in the scene. */
import type { DemoContext } from '../../demo.ts'

export function labels({ game, render }: DemoContext) {
  const list: { el: HTMLElement; at: import('three').Vector3 }[] = []
  // After the camera has moved.
  game.system('update', 990, 'gallery:labels', () => {
    for (const { el, at } of list) {
      const p = render.toScreen(at)
      el.style.visibility = p ? '' : 'hidden'
      if (p) el.style.transform = `translate(${p.x}px, ${p.y}px) translate(-50%, -50%)`
    }
  })
  return (text: string, at: import('three').Vector3) => {
    const el = document.createElement('div')
    el.textContent = text
    el.style.cssText =
      'position:absolute;left:0;top:0;font:600 13px/1.2 system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000c,0 0 10px #0007;white-space:nowrap;pointer-events:none'
    document.getElementById('ui')?.append(el)
    list.push({ el, at: at.clone() })
  }
}
