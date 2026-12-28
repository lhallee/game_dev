import { defineProp } from '@gf/procgen/props/index'

/** Thickness of a town wall at the foot, and height of its walkway, in meters. */
const [THICK, WALK] = [2.1, 4.3]

/** No other prop is this big, but a wall around a town repeats just like a fence does. */
defineProp({
  name: 'rampart',
  about: 'A section of town wall with a walkway behind battlements. Repeats every `length` meters.',
  tags: ['wall', 'military', 'stone'],
  variants: ['stone', 'brick'],
  build(b, { length, variant }) {
    const l = length ?? 4
    b.use({ surface: variant === 'brick' ? 'brick' : 'fieldstone', bevel: 0.03, wear: 0.7, keep: true })
    // Whole blocks, so that what's knocked out of it leaves a breach rather than a hole.
    const rows = 3
    for (let r = 0; r < rows; r++)
      for (const s of [-1, 1]) {
        const [low, tall] = [r === 0 ? -1.2 : (WALK * r) / rows, r === 0 ? WALK / rows + 1.2 : WALK / rows]
        const deep = THICK - r * 0.16
        b.piece(
          'stone',
          () => b.box([l / 2, tall, deep], { at: [(s * l) / 4, low, 0], from: 'base', top: [1, (deep - 0.12) / deep], bevel: 0 }),
          r === 0 ? { anchored: true } : {},
        )
      }
    const deep = THICK - 0.5
    b.piece('stone', () => b.box([l, 0.22, deep + 0.34], { at: [0, WALK, 0], from: 'base', surface: 'cut-stone' }))
    b.piece('stone', () => b.box([l, 0.5, 0.42], { at: [0, WALK + 0.2, deep / 2 - 0.12], from: 'base' }))
    const n = Math.max(1, Math.round(l / 2))
    for (let i = 0; i < n; i++)
      b.piece('stone', () => {
        const x = ((i + 0.5) / n - 0.5) * l
        b.box([1.12, 0.86, 0.42], { at: [x, WALK + 0.68, deep / 2 - 0.12], from: 'base' })
        b.box([1.24, 0.12, 0.54], { at: [x, WALK + 1.52, deep / 2 - 0.12], from: 'base', surface: 'cut-stone' })
      })
  },
})
