import { findSound } from '@gf/audio'
import { Effect } from '@gf/vfx'
import { distort } from '@gf/vfx/distortion'
import { shapeKinds } from '@gf/vfx/shapes/index'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { spellbook } from '../src/book/index.ts'
import { Caster, castTime, type Magic, type SpellDef, schools } from '../src/index.ts'
import { wildfire } from '../src/stage/ground.ts'
import { type RealWorld, realWorld, until } from './world.ts'

/** Cast a spell the way a player would: press, hold as long as it wants, and let go. */
function perform(w: RealWorld, s: SpellDef, point = new Vector3(0, 0, -14)) {
  const from = w.pos(w.hero)
  const direction = point.clone().sub(from).setY(0).normalize()
  expect(w.magic.why(w.hero, s.id), s.id).toBeNull()
  expect(w.magic.cast(w.hero, s.id, { point, direction }), s.id).toBe(true)
  w.game.advance(castTime(s) - (s.timing.recover ?? 0.25) + (s.style.kind === 'ritual' ? 0.1 : 0))
  w.magic.release(w.hero)
}

const casting = spellbook.map((s) => [s.id, s] as const)

/** Listens in place of the audio package, which only runs in a browser. */
function listen(w: RealWorld): Set<string> {
  const heard = new Set<string>()
  const play = (name: string) => {
    heard.add(name)
    return { stop() {}, setVolume() {}, move() {} }
  }
  w.game.provide('audio' as never, { play, duck() {} } as never)
  w.game.events.on('sound', (s) => void heard.add(s.name))
  return heard
}

/** Shapes whose shaders are ready once the game has loaded with only this spell in its book. */
function prepared(s: SpellDef): Set<unknown> {
  const ready = new Set<unknown>([...shapeKinds, distort, wildfire])
  s.prepare?.({ game: { maybe: () => undefined }, vfx: { gpu: { batch: (k: unknown) => ready.add(k) } } } as unknown as Magic)
  return ready
}

afterEach(() => void vi.restoreAllMocks())

// Real physics on a busy machine can take a while.
describe('the spellbook', { timeout: 60_000 }, () => {
  it('has at least eighteen spells in three tiers, and every one belongs to a school', () => {
    expect(spellbook.length).toBeGreaterThanOrEqual(18)
    for (const tier of [1, 2, 3]) expect(spellbook.filter((s) => s.tier === tier).length).toBeGreaterThanOrEqual(4)
    expect(new Set(spellbook.map((s) => s.id)).size).toBe(spellbook.length)
    for (const s of spellbook) {
      expect([...schools.keys()], s.id).toContain(s.school)
      expect(s.hints, `${s.id} needs hints, or AI can't use it`).toBeDefined()
    }
  })

  it.each(casting)('%s casts, pays, finishes, and cleans up after itself', async (_id, s) => {
    const w = await realWorld()
    const heard = listen(w)
    const drawn = vi.spyOn(Effect.prototype, 'add')
    const foes = [w.spawn(0, -14, 'foe'), w.spawn(2.5, -15, 'foe'), w.spawn(-3, -13, 'foe')]
    w.game.advance(0.2)
    const purse = w.game.world.need(w.hero, Caster)
    const mana = purse.mana
    const seen: string[] = []
    let [paid, left] = [0, 1]
    w.game.events.on('magic:cast', (m) => {
      seen.push(m.phase)
      if (m.phase !== 'release') return
      paid = mana - purse.mana
      left = w.magic.chargesLeft(w.hero, s) / (s.cost.charges ?? 1)
    })
    const ends: boolean[] = []
    w.game.events.on('magic:end', (m) => ends.push(m.interrupted))
    perform(w, s)
    w.game.advance(1.5)
    expect(seen, s.id).toContain('release')
    expect(ends, s.id).toEqual([false])
    if (s.cost.mana) expect(paid, `${s.id} should cost mana`).toBeGreaterThan(0)
    if (s.cost.cooldown) expect(left, `${s.id} should need to recover`).toBeLessThan(1)
    if (s.hints?.use === 'attack' || s.hints?.use === 'area') {
      const hurt = () => foes.some((f) => !w.game.world.exists(f) || w.c(f).hp < 5000)
      expect(until(w.game, 9, hurt), `${s.id} should hurt whoever it's aimed at`).toBe(true)
    }
    until(w.game, 23, () => w.magic.constructs.length === 0)
    expect(
      w.magic.constructs.map((c) => c.kind),
      s.id,
    ).toEqual([])
    expect(w.magic.casts.size).toBe(0)
    const p = w.pos(w.hero)
    expect(Number.isFinite(p.x + p.y + p.z)).toBe(true)

    expect(
      [...heard].filter((name) => !findSound(name)),
      `${s.id} asks for sounds that don't exist`,
    ).toEqual([])
    const ready = prepared(s)
    // Lightning, trails, and lights are drawn into meshes that every game has, so there is nothing to prepare.
    const late = new Set(drawn.mock.calls.map(([kind]) => kind).filter((kind) => !('draw' in kind) && !ready.has(kind)))
    expect(
      [...late].map((kind) => kind.name),
      `${s.id} should name these in prepare: shapesReady(...), or the first cast stutters`,
    ).toEqual([])
    w.game.dispose()
  })
})
