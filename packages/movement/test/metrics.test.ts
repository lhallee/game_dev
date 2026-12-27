import { describe, expect, it } from 'vitest'
import { measureMovement, metricsTable } from '../src/index.ts'

/** What level design relies on. Changing one of these on purpose means updating docs/MOVEMENT.md too. */
describe('measured movement', () => {
  it('gives the hero the numbers levels are built around', async () => {
    const m = await measureMovement('hero')
    const near = (value: number | null, low: number, high: number) => {
      expect(value).not.toBeNull()
      expect(value).toBeGreaterThanOrEqual(low)
      expect(value).toBeLessThanOrEqual(high)
    }
    near(m.sprint, 8, 8.4)
    near(m.timeToSprint, 0.05, 0.25)
    near(m.jumpHeight, 1.7, 1.9)
    near(m.jumpGap, 6.6, 7.6)
    near(m.doubleJumpGap, 12, 14)
    near(m.dashJumpGap, 17, 20)
    near(m.vaultHeight, 1.1, 1.3)
    near(m.grabHeight, 2.2, 2.3)
    near(m.ledgeHeight, 7, 8.2)
    near(m.wallRunLength, 13, 18)
    near(m.slideLength, 10, 14)
    near(m.slideHopSpeed, 11.5, 13.5)
    near(m.dashLength, 3.4, 4.4)
    near(m.glideRatio, 7, 9.5)
    near(m.diveSpeed, 30, 38)
    near(m.flareHeight, 28, 44)
    near(m.updraftClimb, 2.5, 6)
    // A dive never pays for itself in full, or gliders would climb for free.
    expect(m.flareHeight as number).toBeLessThan(60)
  })

  it('leaves out what a character cannot do, and measures the same twice', async () => {
    const [a, b] = await Promise.all([measureMovement('human'), measureMovement('human')])
    expect(b).toEqual(a)
    expect(a.glideRatio).toBeNull()
    expect(a.doubleJumpHeight).toBeNull()
    expect(a.sprint).toBeLessThan(6.5)
    const table = metricsTable([a])
    expect(table).toContain('| Sprint | 6.0 | m/s |')
    expect(table).not.toContain('Glide')
  })
})
