import { type Model, makeModel, weapons } from '@gf/procgen'

/** Models of what is shot or thrown, by the `look` of the projectile. */
export const thrownModels = new Map<string, () => Model>()

/**
 * Give a projectile a model, by its `look`: a harpoon, a throwing axe, a paper
 * crane. The model points along +Y, like every weapon. It sticks in point
 * first if the projectile has `stick`, and moves with whoever it struck.
 * Projectiles without a model are drawn by their effect alone.
 *
 *   defineProjectile({ id: 'harpoon', speed: 40, gravity: 6, stick: 20, hit: { damage: 30 } })
 *   defineThrown('harpoon', () => weapons.make({ type: 'spear', style: 'barbed', length: 1.9 }))
 */
export function defineThrown(look: string, make: () => Model): void {
  thrownModels.set(look, make)
}

const arrow = () =>
  makeModel(
    (b) =>
      b.group({ scale: 1.25 }, () => {
        b.cylinder(0.006, 0.74, { at: [0, -0.4, 0], surface: 'wood', segments: 6 }).lathe(
          [
            [0.013, 0.33],
            [0.009, 0.36],
            [0, 0.42],
          ],
          { surface: 'steel', segments: 5 },
        )
        for (let i = 0; i < 3; i++)
          b.group(
            { turn: (i * Math.PI * 2) / 3 },
            () => void b.box([0.002, 0.15, 0.032], { at: [0, -0.32, 0.02], surface: 'linen', tint: '#c9503a' }),
          )
      }),
    { seed: 1, collide: 'none', lods: false, ground: false },
  )
defineThrown('arrow', arrow)
defineThrown('heavy-arrow', arrow)
defineThrown('knife', () => weapons.make({ type: 'dagger', style: 'leaf', seed: 1, length: 0.32, ornament: 0 }))
defineThrown('javelin', () => weapons.make({ type: 'spear', style: 'leaf', seed: 1, length: 1.7, ornament: 0 }))
