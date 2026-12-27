import { describe, expect, it } from 'vitest'
import { aliasSound, allSounds, findSound, groundSounds, matchSounds, registerSounds, similarSounds } from '../src/sounds/index.ts'
import { loudness, punch, report } from '../src/synth/analyze.ts'
import { keyRatio, levels, renderSound, setLevel, shiftToKey, skipSilence } from '../src/synth/render.ts'
import { defineSound } from '../src/synth/types.ts'

/** A spread of the library that renders quickly. `tools/lib/audio-report.ts` checks every sound. */
const sample = [
  'step/snow-walk',
  'step/dirt-run',
  'step/stone-sneak',
  'land/wood-heavy',
  'cloth/rustle',
  'move/dash',
  'move/jump',
  'move/airjump',
  'sword/draw',
  'swing/light',
  'swing/heavy',
  'hit/flesh',
  'hit/metal-heavy',
  'hit/ice',
  'block/metal',
  'parry/ring',
  'bow/release',
  'arrow/fly',
  'fire/cast',
  'fire/release',
  'fire/impact',
  'frost/impact',
  'lightning/release',
  'wind/cast',
  'water/impact',
  'earth/impact',
  'nature/cast',
  'light/impact',
  'void/impact',
  'magic/rune',
  'magic/charged',
  'ward/hit',
  'break/glass',
  'break/pot',
  'ui/focus',
  'ui/confirm',
  'ui/error',
  'ui/level-up',
  'pickup/coin',
  'blip/mid',
  'creature/bark',
  'creature/hiss',
  'bird/robin',
  'bird/owl',
  'heart/beat',
  'voice/hurt-low',
  'door/close',
  'anvil/hit',
  'branch/snap',
  'drum/taiko',
  'drum/doum',
  'drum/bell-high',
  'warn/parry',
  'status/burn',
]

describe('the library', () => {
  it('has plenty of sounds, with well-formed, unique names', () => {
    const names = allSounds().map((s) => s.name)
    expect(names.length).toBeGreaterThan(400)
    expect(new Set(names).size).toBe(names.length)
    for (const s of allSounds()) expect(() => defineSound(s)).not.toThrow()
  })

  it('covers every element, material, and surface', () => {
    for (const e of ['fire', 'frost', 'lightning', 'wind', 'water', 'earth', 'nature', 'light', 'void', 'arcane'])
      for (const stage of ['cast', 'loop', 'release', 'impact', 'impact-big'])
        expect(findSound(`${e}/${stage}`)?.name, `${e}/${stage}`).toBe(`${e}/${stage}`)
    for (const m of ['stone', 'brick', 'wood', 'thatch', 'plaster', 'tile', 'metal', 'glass', 'ice', 'earth', 'cloth'])
      for (const group of ['break', 'hit']) expect(findSound(`${group}/${m}`), `${group}/${m}`).toBeDefined()
    for (const ground of Object.keys(groundSounds))
      for (const gait of ['sneak', 'walk', 'run', 'sprint'])
        expect(findSound(`step/${ground}-${gait}`)?.name, `step/${ground}-${gait}`).toMatch(/^step\//)
  })

  it('falls back to less detail, and suggests names for mistakes', () => {
    expect(findSound('hit/stone-enormous')?.name).toBe('hit/stone')
    expect(findSound('ui-confirm')?.name).toBe('ui/confirm')
    expect(findSound('holy/impact')?.name).toBe('light/impact')
    expect(findSound('nothing/like-this')).toBeUndefined()
    expect(similarSounds('fire/boom')).toContain('fire/cast')
    expect(matchSounds('fire/*').length).toBeGreaterThan(4)
  })

  it('lets a game replace a sound or give it another name', () => {
    registerSounds({ name: 'test/tick', loudness: 'soft', layers: [{ kind: 'tone', freq: 900, env: [0.001, 0.01, 0.05] }] })
    aliasSound('my/tick', 'test/tick')
    expect(findSound('my/tick')?.name).toBe('test/tick')
    expect(() => registerSounds({ name: 'Bad Name', loudness: 'soft', layers: [] })).toThrow(/group\/thing-detail/)
  })
})

describe('rendered sounds', () => {
  it('has no broken, offset, clipped, or clicking samples, and sits at the level of its class', () => {
    for (const name of sample) {
      const def = findSound(name)
      expect(def?.name, name).toBe(name)
      if (!def) continue
      const r = renderSound(def)
      const q = report(r.channels, r.rate)
      expect(q.broken, `${name} has NaN or infinite samples`).toBe(false)
      expect(q.peak, `${name} peak`).toBeLessThan(-0.8)
      expect(Math.abs(q.dc), `${name} DC offset`).toBeLessThan(0.004)
      expect(q.edges, `${name} edges`).toBeLessThan(0.03)
      expect(q.seconds, `${name} length`).toBeGreaterThan(0.02)
      const level = punch(r.channels, r.rate)
      const target = levels[def.loudness] + (def.level ?? 0)
      // The limiter may hold very sharp sounds below their target, never above it.
      expect(level, `${name} is too loud`).toBeLessThan(target + 0.7)
      expect(level, `${name} is too quiet`).toBeGreaterThan(target - 5)
    }
  }, 60_000)

  it('is the same every time, and different between takes', () => {
    const def = findSound('hit/wood')!
    const [a, b, c] = [renderSound(def, 0), renderSound(def, 0), renderSound(def, 1)]
    expect(Array.from(a.channels[0].slice(0, 4000))).toEqual(Array.from(b.channels[0].slice(0, 4000)))
    expect(Array.from(a.channels[0].slice(0, 4000))).not.toEqual(Array.from(c.channels[0].slice(0, 4000)))
  })

  it('loops without a seam', () => {
    for (const name of ['fire/loop', 'magic/gather', 'move/glide', 'slide/dirt']) {
      const def = findSound(name)!
      const { channels, rate, loop } = renderSound(def)
      expect(loop, name).toBe(true)
      expect(channels[0].length / rate, name).toBeCloseTo(def.loop!, 2)
      for (const x of channels) {
        let step = 0
        for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]))
        expect(Math.abs(x[0] - x[x.length - 1]), `${name} jumps where it repeats`).toBeLessThanOrEqual(step)
      }
      expect(loudness(channels, rate), name).toBeCloseTo(levels[def.loudness] + (def.level ?? 0), 0)
    }
  }, 30_000)

  it('gives heavier things lower voices', () => {
    const bright = (name: string) => {
      const r = renderSound(findSound(name)!)
      return report(r.channels, r.rate).centroid
    }
    expect(bright('swing/heavy')).toBeLessThan(bright('swing/light'))
    expect(bright('hit/flesh')).toBeLessThan(bright('hit/metal'))
    expect(bright('earth/impact')).toBeLessThan(bright('frost/impact'))
    expect(bright('explosion/large')).toBeLessThan(bright('break/glass'))
  }, 30_000)

  it('fits recordings into the mix', () => {
    const rate = 24000
    const loud = Float32Array.from({ length: rate }, (_, i) => (i < 9600 ? 0 : Math.sin(i * 0.12) * Math.exp((9600 - i) / 6000)))
    const [x] = skipSilence([loud], rate)
    expect(x.length).toBeLessThan(rate - 9500)
    setLevel([x], { loudness: 'soft' }, rate)
    expect(punch([x], rate)).toBeCloseTo(levels.soft, 1)
    const quiet = new Float32Array(rate)
    setLevel([quiet], { loudness: 'huge' }, rate)
    expect(quiet.every((v) => v === 0)).toBe(true)
  })

  it('moves tuned sounds to a key by the shortest way', () => {
    expect(shiftToKey(2)).toBe(0)
    expect(shiftToKey(0)).toBe(-2)
    expect(Math.abs(shiftToKey(8))).toBe(6)
    expect(keyRatio(2)).toBeCloseTo(1)
    for (let k = 0; k < 12; k++) expect(Math.abs(shiftToKey(k))).toBeLessThanOrEqual(6)
  })
})
