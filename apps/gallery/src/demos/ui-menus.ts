import { effect } from '@preact/signals'
import { demo } from '../demo.ts'
import { coast, show, uiStage } from './lib/ui-stage.ts'

/** Pass `&screen=` to open any screen: inventory, skills, spellbook, settings, shop, victory, and the rest. */
export default demo({
  title: 'Menus',
  about:
    'Every screen a game needs, from inventory to credits, filled with sample data. Choose a screen and a theme above, then use whatever you play with.',
  techniques: ['ui'],
  shotAt: 1,
  async setup(ctx) {
    const ui = await uiStage(ctx, { screens: true })
    effect(coast(ctx.render, ui))
    show(ui, new URLSearchParams(location.search).get('screen') ?? 'inventory')
  },
})
