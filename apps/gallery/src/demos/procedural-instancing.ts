import { landModule, type NoisePreset, noiseSource, plantsModule, type Season } from '@gf/world'
import { demo } from '../demo.ts'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number) => Number(q.get(k) ?? d)

export default demo({
  title: 'Forests from rules',
  about:
    'No plant here was placed by hand. A biome is a short table of species with the light, water, slope, and company each one likes; every tree follows from that, the land, and a seed.',
  techniques: ['procedural-instancing', 'vegetation', 'procedural-noise'],
  async setup({ game, render, look }) {
    const { environment: env } = render
    const season = (q.get('season') ?? 'summer') as Season
    const source = noiseSource({ preset: (q.get('land') ?? 'temperate') as NoisePreset, seed: num('seed', 3) })
    await game.use(landModule({ source, palette: season }))
    const land = game.service('land')
    env.setTimeOfDay(num('hour', 9.5))
    env.clouds.cover = num('cover', 0.4)
    env.setWeather({ snow: num('snow', 0) })
    env.rebuildSky()

    /** Stand somewhere, looking along a compass bearing, and wait for everything there to load. */
    const stand = async (x: number, z: number, bearing: number, up: number, pitch: number, fov = 55) => {
      await land.load(x, z, 20)
      const y = Math.max(land.heightAt(x, z), land.waterAt(x, z) ?? -1e9) + up
      const yaw = (bearing * Math.PI) / 180
      look([x, y, z], [x + Math.sin(yaw) * 60, y + pitch * 60, z - Math.cos(yaw) * 60], fov)
      await land.settled()
    }
    // A meadow above a wooded valley, with mountains behind it.
    const [x, z] = (q.get('at') ?? '3312,1344').split(',').map(Number)
    await stand(x, z, num('yaw', 247.5), num('up', 9), num('pitch', -0.05), num('fov', 60))
    await game.use(plantsModule({ biome: q.get('biome') ?? 'temperate deciduous', season, seed: 7 }))
    const plants = game.service('plants')
    await plants.settled()
    Object.assign(window, { plants, stand })

    const text = document.createElement('div')
    text.style.cssText =
      'position:absolute;left:28px;bottom:26px;color:#fff;font:500 14px/1.5 Inter,system-ui,sans-serif;text-shadow:0 1px 8px #0009'
    document.getElementById('ui')?.append(text)
    const count = (n: number) => `<b style="font-size:24px;letter-spacing:-.01em">${n.toLocaleString('en-US')}</b>`
    game.system('update', 0, 'gallery:count', () => {
      if (game.time.frame % 30 === 1)
        text.innerHTML = `${count(plants.stats.trees)} trees and ${count(plants.stats.low)} small plants<br>none placed by hand`
    })
  },
})
