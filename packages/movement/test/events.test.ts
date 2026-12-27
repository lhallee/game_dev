import { describe, expect, it } from 'vitest'
import { footprintsModule, MovementLab, requestMove } from '../src/index.ts'

async function on(surface: string) {
  const lab = await MovementLab.create()
  lab.box([0, -1, 0], [400, 2, 400], [0, 0, 0], surface)
  lab.spawn(0, 0.03, 0)
  lab.run(0.3)
  lab.events.length = 0
  return lab
}

describe('move events', () => {
  it('announce footsteps at a natural pace, with the surface and the speed', async () => {
    const lab = await on('snow')
    const pace = async (sprint: boolean, amount: number) => {
      lab.m.intent.sprint = sprint
      lab.push(0, amount)
      lab.run(1)
      lab.events.length = 0
      lab.run(4)
      const steps = lab.events.filter((e) => e.kind === 'step')
      expect(steps.every((e) => e.surface === 'snow')).toBe(true)
      expect(steps[0].speed).toBeCloseTo(lab.speed, 0)
      return steps.length / 4
    }
    // People take about 1.8 steps a second walking, 3 jogging, and 4 to 5 sprinting.
    const walk = await pace(false, 0.35)
    const run = await pace(false, 1)
    const sprint = await pace(true, 1)
    expect(walk).toBeGreaterThan(1.6)
    expect(walk).toBeLessThan(2.8)
    expect(run).toBeGreaterThan(walk)
    expect(run).toBeLessThan(4.6)
    expect(sprint).toBeGreaterThan(run)
    expect(sprint).toBeLessThan(5.5)
  })

  it('tell each move once, in order', async () => {
    const lab = await on('stone')
    lab.m.intent.sprint = true
    lab.push(0)
    lab.run(0.6)
    lab.m.intent.slide = true
    lab.run(0.2)
    requestMove(lab.m, 'jump')
    lab.m.intent.jumpHeld = true
    lab.run(0.3)
    lab.m.intent.slide = false
    requestMove(lab.m, 'jump')
    lab.run(0.2)
    requestMove(lab.m, 'dodge')
    lab.until(() => lab.m.grounded)
    expect(lab.events.map((e) => e.kind).filter((k) => k !== 'step')).toEqual(['slide', 'jump', 'airjump', 'dash', 'land'])
  })
})

describe('footprints', () => {
  it('press soft ground under steps, landings, and slides, and leave hard ground alone', async () => {
    for (const surface of ['snow', 'stone']) {
      const lab = await on(surface)
      const marks: { x: number; z: number; radius: number; press: number }[] = []
      const ground = {
        paint: (x: number, z: number, radius: number, add: { press: number }) => void marks.push({ x, z, radius, press: add.press }),
      }
      ;(lab.game as unknown as { provide(n: string, v: unknown): void }).provide('render', { ground })
      await lab.game.use(footprintsModule())
      lab.m.intent.sprint = true
      lab.push(0)
      lab.run(2)
      const steps = marks.length
      if (surface === 'stone') {
        expect(steps).toBe(0)
        continue
      }
      expect(steps).toBe(lab.count('step'))
      // Left and right feet land on either side of the line.
      expect(marks.some((k) => k.x > 0.05) && marks.some((k) => k.x < -0.05)).toBe(true)
      lab.m.intent.slide = true
      lab.run(0.5)
      expect(marks.length).toBeGreaterThan(steps + 25)
    }
  })
})
