import { describe, expect, it, vi } from 'vitest'
import '../src/bosses/samples.ts'
import '../src/enemies/samples.ts'
import { concerns, describe as inWords, runLab, skills } from '../src/lab.ts'

// Long simulations. They take seconds alone, and far longer when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

/** Wide enough that small changes to movement or combat don't trip them, narrow enough to catch a broken fight. */
describe('sample bosses', () => {
  it.each(['pale-fencer', 'the-orrery', 'the-warden'])(
    '%s beats button mashing and yields to skill',
    async (id) => {
      const masher = await runLab({ against: id, bot: skills.reckless, runs: 1 })
      expect(masher.wins, inWords(masher)).toBe(0)
      expect(masher.seconds.mean).toBeGreaterThan(12)
      expect(masher.seconds.mean).toBeLessThan(150)

      const expert = await runLab({ against: id, bot: skills.expert, runs: 1, seed: 21 })
      expect(expert.wins, inWords(expert)).toBe(1)
      expect(expert.seconds.mean).toBeGreaterThan(60)
      expect(expert.seconds.mean).toBeLessThan(420)
      // Never helpless for long, and never without a chance to hit back for long.
      expect(expert.lockdown).toBeLessThan(2)
      expect(expert.drought).toBeLessThan(25)
    },
  )
})

describe('sample enemies', () => {
  it('fall to an average player, sooner or later', async () => {
    const quick = ['gnawer', 'ridge-wolf', 'ember-beetle', 'raider', 'raider-archer', 'bristleback', 'hedge-mage']
    for (const id of quick) {
      const r = await runLab({ against: id, runs: 1 })
      expect(r.wins, inWords(r)).toBe(1)
      expect(r.seconds.mean, id).toBeLessThan(20)
    }
    const tough = ['bulwark', 'sellsword-captain', 'bog-clutcher', 'sand-maw', 'dusk-wing', 'pale-stalker']
    for (const id of tough) {
      const r = await runLab({ against: id, runs: 1 })
      expect(r.wins, inWords(r)).toBe(1)
      expect(r.seconds.mean, id).toBeLessThan(45)
    }
  })
})

describe('reports', () => {
  it('put trouble into words', async () => {
    const r = await runLab({ against: 'stone-sentinel', bot: skills.reckless, runs: 1, hero: { hp: 5 }, log: true })
    expect(r.losses).toBe(1)
    expect(r.log.some((l) => l.includes('hero dies'))).toBe(true)
    expect(inWords({ ...r, bot: 'average' })).toContain('lost 1')
    expect(concerns({ ...r, bot: 'average' }).join()).toContain('never wins')
  })
})
