import { hypot } from '@gf/core'
import { procgenModule } from '@gf/procgen'
import { vfxModule } from '@gf/vfx'
import {
  landModule,
  type NoisePreset,
  noiseSource,
  plantsModule,
  type Season,
  type TownKind,
  type TownPlan,
  townCustoms,
  townsModule,
  withTowns,
} from '@gf/world'
import { demo } from '../demo.ts'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(q.get(k) ?? d)

export default demo({
  title: 'Towns',
  about:
    'One line of data becomes a place to walk through. Streets follow the lie of the land, houses face them, and every people keeps its own yards. Try &houses=longhall, bark-longhouse, or paper-house, and &seed=2.',
  techniques: ['procedural-instancing', 'modular-facades'],
  async setup({ game, render, look }) {
    const { environment: env } = render
    const style = q.get('houses') ?? 'cottage'
    const [x, z] = (q.get('at') ?? '-512,-640').split(',').map(Number)
    const source = withTowns(noiseSource({ preset: (q.get('land') ?? 'temperate') as NoisePreset, seed: num('ground', 5) }), {
      sites: [
        {
          id: 'elmford',
          x,
          z,
          radius: num('radius', 110),
          kind: (q.get('kind') ?? 'village') as TownKind,
          style,
          people: q.has('people') ? num('people', 0) : undefined,
          seed: num('seed', 1),
        },
      ],
    })
    const season = (q.get('season') ?? 'summer') as Season
    // The effects are for smoke over the chimneys.
    await game.use(procgenModule(), landModule({ source, palette: season }), vfxModule(), townsModule())
    env.setTimeOfDay(num('hour', 8))
    env.clouds.cover = num('cover', 0.35)
    env.rebuildSky()

    const plan = await source.towns.town('elmford')
    if (!plan) throw new Error('The village could not be planned.')
    const land = game.service('land')
    const { from, to } = viewOf(plan, env.sunDirection)
    await land.load(from.x, from.z, 20)
    const y = Math.max(land.heightAt(from.x, from.z), land.waterAt(from.x, from.z) ?? -1e9)
    look([from.x, y + num('up', 24), from.z], [to.x, to.y + 1, to.z], num('fov', 42))
    await land.settled()
    if (q.get('plants') !== '0') await game.use(plantsModule({ biome: q.get('biome') ?? 'temperate deciduous', season, seed: 5 }))
    const towns = game.service('towns')
    await Promise.all([towns.settled(), game.maybe('plants')?.settled()])
    Object.assign(window, { plan, styles: townCustoms.styles })
  },
})

/** Above one end of the main street, looking down it to the middle, with the sun ahead and to one side to give the houses shape. */
function viewOf(plan: TownPlan, sun: { x: number; z: number }) {
  const main = plan.streets.find((s) => s.rank === 0) ?? plan.streets[0]
  const middle = plan.square ?? main.points[main.points.length >> 1]
  const ends = [main.points[0], main.points[main.points.length - 1]].map((p) => {
    const d = hypot(p.x - middle.x, p.z - middle.z) || 1
    const [dx, dz] = [(p.x - middle.x) / d, (p.z - middle.z) / d]
    const back = num('back', 10)
    // 60 degrees between the view and the sun is best.
    const flat = Math.abs((dx * sun.x + dz * sun.z) / (hypot(sun.x, sun.z) || 1) + 0.5)
    return { from: { x: p.x + dx * back, z: p.z + dz * back }, flat }
  })
  const [first, second] = ends.sort((a, b) => a.flat - b.flat)
  return { from: (q.has('behind') ? second : first).from, to: middle }
}
