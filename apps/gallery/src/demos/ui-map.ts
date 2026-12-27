import { demo } from '../demo.ts'
import { show, uiStage } from './lib/ui-stage.ts'

export default demo({
  title: 'World map',
  about:
    'A map drawn from terrain heights while you watch, by a different hand in each theme: ink, stencil, woodcut, or survey. Drag to move, scroll to zoom.',
  techniques: ['ui'],
  shotAt: 1,
  // The map covers the whole view, so the world behind it can stay plain.
  render: { bare: true },
  async setup(ctx) {
    show(await uiStage(ctx), 'map')
  },
})
