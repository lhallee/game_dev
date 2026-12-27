import { effect } from '@preact/signals'
import { demo } from '../demo.ts'
import { coast, uiStage } from './lib/ui-stage.ts'

export default demo({
  title: 'Title screen',
  about:
    'A game’s front door over a live scene. The same screen in four themes, each with its own type, ornament, and motion. Keys, mouse, touch, and a controller all work.',
  techniques: ['ui', 'parallax-layers', 'color-script'],
  shotAt: 2,
  async setup(ctx) {
    const ui = await uiStage(ctx)
    effect(coast(ctx.render, ui))
    ui.screens.open('title')
  },
})
