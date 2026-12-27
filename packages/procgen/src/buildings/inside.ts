import type { Builder, PartOptions } from '../geo/builder.ts'
import type { V3 } from '../geo/shapes.ts'
import { nest } from '../props/civic.ts'
import { embers } from '../props/parts.ts'
import type { BuildContext, BuildingStyle } from './define.ts'
import { materialOf } from './walls.ts'

/** A fireplace against a wall, facing +Z into the room. `back` is how far the wall is behind its front. */
export function hearth(b: Builder, surface: string, tint: string, back: number) {
  const [w, h] = [1.5, 1.15]
  const z = back + 0.12
  const look: PartOptions = { surface, tint, bevel: 0.02, even: true }
  for (const s of [-1, 1])
    b.piece(materialOf(surface), () => b.box([0.3, h, 0.55], { at: [s * (w / 2 - 0.15), 0, z], from: 'base', ...look }), { anchored: true })
  b.piece('wood', () => b.box([w + 0.2, 0.18, 0.62], { at: [0, h + 0.09, z], surface: 'wood-dark', bevel: 0.02 }))
  b.piece(materialOf(surface), () => b.box([w - 0.1, 1.2, 0.42], { at: [0, h + 0.18, z - 0.04], from: 'base', top: [0.6, 0.8], ...look }))
  b.piece(materialOf(surface), () => b.box([w - 0.62, h, 0.05], { at: [0, h / 2, z - 0.24], surface: 'basalt', tint: '#4a4240', bevel: 0 }))
  b.piece(materialOf(surface), () => b.box([w + 0.1, 0.07, 1], { at: [0, 0.015, z + 0.1], surface: 'fieldstone', bevel: 0.015 }), {
    anchored: true,
  })
  b.piece('wood', () => {
    for (let i = 0; i < 4; i++)
      b.log(
        [
          [-0.26 + (i % 2) * 0.04, 0.1 + i * 0.05, z - 0.02 + (i % 2) * 0.1],
          [0.26, 0.12 + i * 0.045, z + 0.06 - (i % 2) * 0.12],
        ],
        0.045,
        { surface: 'bark-dead', tint: '#8a7a6a' },
      )
    embers(b, 0.2, [0, 0.08, z], 2)
  })
}

/** Loose furniture along the walls and a table in the middle. Only drawn up close. */
export function furnish(b: Builder, c: BuildContext, style: BuildingStyle, room: { w: number; d: number; h: number; t: number }) {
  const { rng } = c
  const seed = rng.int(0, 1e6)
  if (!c.furnished) return
  const [x, z] = [room.w / 2 - room.t, room.d / 2 - room.t]
  const low = style.tags.includes('low-furniture')
  const put = (name: string, at: V3, turn: number, o: { variant?: string; scale?: number; color?: string } = {}) =>
    b.piece('wood', () => {
      if (b.level) return void b.box([0.5, 0.3, 0.5], { at, from: 'base', surface: 'wood', bevel: 0 })
      nest(b, name, { at, turn, ...o })
    })
  const s = seed % 2 ? 1 : -1
  if (style.tags.includes('hall')) {
    // Fires down the middle, long tables on both sides, and a high seat at the far end.
    const n = Math.max(2, Math.round((z * 2 - 3) / 3.6))
    for (let i = 0; i < n; i++) {
      const at = -z + 2.2 + ((z * 2 - 5) * i) / (n - 1)
      put('campfire', [0, 0.02, at], i * 1.3, { scale: 0.85 })
      for (const q of [-1, 1]) {
        put('table', [q * (x - 1.25), 0, at], Math.PI / 2)
        put('bench', [q * (x - 0.55), 0, at], Math.PI / 2)
        put('bench', [q * (x - 1.95), 0, at], Math.PI / 2)
      }
    }
    put('chair', [0, 0, z - 0.7], Math.PI, { scale: 1.25 })
    put('chest', [s * 1.4, 0, z - 0.45], Math.PI)
    return
  }
  if (low) {
    put('rug', [0, 0.004, 0.1], 0, { scale: 0.8 })
    put('table', [0, 0, 0.1], 0, { scale: 0.45 })
    put('chest', [s * (x - 0.5), 0, z - 0.4], Math.PI)
    put('paper-lantern', [-s * (x - 0.5), 0.35, z - 0.5], 0)
    return
  }
  put('table', [s * 0.35, 0, 0.1], 0, { scale: 0.9 })
  put('stool', [s * 0.35 - 0.2, 0, -0.72], 0.3)
  put('bench', [s * 0.35, 0, 0.78], Math.PI)
  put('bed', [-s * (x - 0.62), 0, z - 1.05], Math.PI)
  put('shelf', [s * (x - 1.2), 0, z - 0.22], Math.PI)
  put('chest', [-s * (x - 0.6), 0, -z + 0.5], 0)
  put('candles', [s * 0.35 + 0.3, 0.7, 0.1], 0, { scale: 0.8 })
}
