import { Player, Transform } from '@gf/core'
import { collectContent, defineCampaign, defineNpc, definePlace, defineQuest, talk } from '@gf/story'
import { noiseSource, type Towns } from '@gf/world'
import { Vector3 } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { housedPlaces, withHouses } from '../src/houses.ts'
import { defineGame, type GameDef, headless, type Kit } from '../src/index.ts'

// A town and everyone in it. Quick alone, slow when the machine is busy.
vi.setConfig({ testTimeout: 180_000 })

const town = definePlace({
  id: 'brook',
  name: 'Brook',
  kind: 'settlement',
  at: [0, 0],
  radius: 80,
  look: 'cottage',
  people: 30,
  known: true,
})
const inn = definePlace({ id: 'heron', name: 'The Heron', kind: 'building', within: town, at: [26, -14], radius: 8, look: 'inn' })
const cot = definePlace({ id: 'cot', name: 'The Cot', kind: 'building', within: town, at: [-24, 16], radius: 7, facing: 90 })
const mill = definePlace({ id: 'mill', name: 'The Mill', kind: 'landmark', at: [300, 40], radius: 14, look: 'watchtower' })
const field = definePlace({ id: 'field', name: 'The Field', kind: 'landmark', at: [120, -60], radius: 12 })
const ada = defineNpc({
  id: 'ada',
  name: 'Ada',
  role: 'villager',
  home: cot,
  schedule: [
    [6, 'work', cot],
    [18, 'socialize', inn],
    [22, 'sleep', cot],
  ],
})
const errand = defineQuest({
  id: 'errand',
  name: 'An Errand',
  summary: 'Ada wanted a word.',
  start: 'find',
  stages: { find: { journal: 'She’ll be at home.', objectives: { ada: talk(ada, 'Find Ada') }, next: 'done' } },
  outcomes: { done: {} },
})

const content = () =>
  collectContent({
    town,
    inn,
    cot,
    mill,
    field,
    ada,
    errand,
    tale: defineCampaign({
      id: 'tale',
      name: 'A Short Tale',
      begin: { place: town },
      acts: [{ id: 'one', name: 'One', chapters: [{ id: 'first', name: 'First', beats: [{ id: 'wait' }] }] }],
      endings: [],
    }),
  } as never)

const land = noiseSource({ seed: 3, preset: 'plains' })
const def = (more: Partial<GameDef> = {}): GameDef =>
  defineGame({
    id: 'kit-houses',
    title: 'Brook',
    world: { land, hour: 9 },
    content: content(),
    without: ['plants', 'destruction'],
    ...more,
  })
const plan = async (d: GameDef) => {
  const { towns } = withHouses(d, land) as { towns: Towns }
  return { towns, brook: await towns.town('brook') }
}

let kit: Kit | undefined
afterEach(() => {
  kit?.game.dispose()
  kit = undefined
})
const settle = async (k: Kit, seconds: number) => {
  for (let t = 0; t < seconds; t += 0.25) {
    k.game.advance(0.25)
    await new Promise((r) => setTimeout(r))
  }
}

describe('houses for the story’s places', () => {
  it('stand where the story put them, in a town of its size', async () => {
    const { brook } = await plan(def())
    if (!brook) throw new Error('no town')
    const heron = brook.lots.find((l) => l.id === 'heron')
    const cottage = brook.lots.find((l) => l.id === 'cot')
    expect(heron).toMatchObject({ x: 26, z: -14, role: 'inn', fixed: true })
    // Bearing 90 is east. Yaw turns left from north, so east is a quarter turn to the right.
    expect(cottage?.yaw).toBeCloseTo(-Math.PI / 2)
    const homes = brook.lots.filter((l) => !l.fixed)
    expect(homes.length).toBeGreaterThan(3)
    expect(homes.length).toBeLessThan(20)
    // None of the others took the inn's ground.
    for (const l of homes) expect(Math.hypot(l.x - 26, l.z + 14)).toBeGreaterThan(8)
  })

  it('can stand alone in the country', async () => {
    const { towns } = await plan(def())
    const alone = await towns.town('place:mill')
    expect(alone?.lots.map((l) => l.id)).toEqual(['mill'])
    expect(alone?.lots[0]).toMatchObject({ x: 300, z: 40, model: { style: 'watchtower' } })
  })

  it('come only where the story asks for them', async () => {
    const d = def()
    expect(housedPlaces(d, land)).toEqual(new Set(['brook', 'heron', 'cot', 'place:mill', 'mill']))
    const none = def({ world: { land, towns: false } })
    expect(housedPlaces(none, land).size).toBe(0)
    expect('towns' in withHouses(none, land)).toBe(false)
  })
})

describe('people at home', () => {
  it('wait at the door, walk to the inn at night, and are not seen while they sleep', async () => {
    kit = await headless(def())
    const { game } = kit
    const story = game.service('story')
    await settle(kit, 1.5)

    const door = await game.service('towns').standAt('cot')
    const inside = story.places.positionOf('cot')
    const step = story.places.standAt('cot')
    expect([step.x, step.z]).toEqual([door?.position.x, door?.position.z])
    expect(Math.hypot(step.x - inside.x, step.z - inside.z)).toBeGreaterThan(2)

    // Ada looks out into the street, not at her own front door.
    const ada = kit.cast.entity('ada') as number
    const out = new Vector3(0, 0, -1).applyQuaternion(game.world.need(ada, Transform).quaternion)
    expect(out.x * (step.x - inside.x) + out.z * (step.z - inside.z)).toBeGreaterThan(0)

    const away = (id: string, place: string) => {
      const e = kit?.cast.entity(id)
      if (e === undefined) return null
      const [p, at] = [game.world.need(e, Transform).position, story.places.standAt(place)]
      return Math.hypot(p.x - at.x, p.z - at.z)
    }
    expect(away('ada', 'cot')).toBeLessThan(4.5)

    story.clock.set(1, 18.02)
    await settle(kit, 45)
    expect(away('ada', 'heron')).toBeLessThan(4.5)

    story.clock.set(1, 22.02)
    await settle(kit, 45)
    expect(away('ada', 'cot')).toBe(null)

    // Someone the player was sent to find gets up again.
    story.quests.start('errand')
    await settle(kit, 1)
    expect(away('ada', 'cot')).toBeLessThan(4.5)
  })

  it('leave room for the player to begin in', async () => {
    kit = await headless(def())
    const { game } = kit
    await settle(kit, 0.5)
    const p = game.world.need(game.world.first(Player) as number, Transform).position
    const { brook } = await plan(def())
    for (const q of brook?.props ?? []) expect(Math.hypot(q.x - p.x, q.z - p.z)).toBeGreaterThan(0.8)
    expect(Math.abs(p.y - game.service('land').heightAt(p.x, p.z))).toBeLessThan(0.5)
  })
})
