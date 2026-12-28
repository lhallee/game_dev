import type { Conditions } from '@gf/ai'
import { clamp, DEG, type Game, Order, smoothstep } from '@gf/core'
import { Layer } from '@gf/physics'
import { sunAndMoonAt } from '@gf/render'
import { type GroundKind, skyView } from '@gf/world'
import { Vector3 } from 'three'
import { Every } from './bind/live.ts'
import type { Nearby } from './nearby.ts'
import type { Sky } from './sky.ts'

/** Meters that a street lamp or a campfire lights well enough to be seen in. */
const LAMP = 9
/** What little one can see by on a moonless night. */
const DARK = 0.07

/**
 * Tells the AI about the weather, the light, and what grows where. Fog, night,
 * and tall grass hide the player, rain and wind drown out footsteps, scent
 * drifts with the wind, and people go inside when a storm comes.
 */
export function bindSenses(game: Game, sky: Sky, nearby: Nearby): void {
  const c: Conditions = game.service('ai').conditions
  const often = new Every(0.5)
  let daylight = 1
  const look = new Vector3()
  const eye = new Vector3()

  const sense = () => {
    const w = sky.now
    c.clarity = (1 - 0.8 * w.fog) * (1 - 0.4 * clamp(w.snowfall / 6, 0, 1)) * (1 - 0.25 * clamp(w.rain / 12, 0, 1))
    c.din = 1 - (1 - 0.5 * clamp(w.rain / 12, 0, 1)) * (1 - 0.4 * clamp(w.wind.speed / 18, 0, 1))
    c.storm = clamp(0.5 * w.thunder + w.rain / 15 + w.snowfall / 8 + w.wind.speed / 25 - 0.12, 0, 1)
    const frame = game.maybe('land')?.source.frame
    const { x, z } = sky.place
    const bearing = w.wind.toward * DEG - (frame?.northAt(x, z) ?? 0)
    c.wind.set(Math.sin(bearing), 0, -Math.cos(bearing)).multiplyScalar(w.wind.speed)
    daylight = brightness(sky, frame?.toGeo(x, z) ?? null)
  }
  sense()
  game.system('update', Order.update.world + 6, 'kit:senses', (dt) => {
    if (often.due(dt)) sense()
  })

  c.light = (at) => {
    if (daylight > 0.7) return daylight
    let lit = 0
    for (const l of nearby.lamps) lit = Math.max(lit, 1 - Math.hypot(l.x - at.x, l.z - at.z) / LAMP)
    return Math.max(daylight, 0.75 * lit)
  }

  // Asked for everyone who might be seen, several times a second, and plants don't move.
  const known = new Map<number, number>()
  c.cover = (at) => {
    const plants = game.maybe('plants')
    if (!plants) return 0
    const key = Math.round(at.x) * 131_071 + Math.round(at.z)
    let cover = known.get(key)
    if (cover === undefined) {
      if (known.size > 4000) known.clear()
      known.set(key, (cover = coverAt(game, at)))
    }
    return cover
  }
  game.events.on('game:load', () => known.clear())

  const render = game.maybe('render')
  if (render) {
    c.seen = (at) => {
      const p = render.toScreen(at)
      const { canvas, camera } = render
      const [w, h] = [canvas.clientWidth, canvas.clientHeight]
      // A little beyond the edges, for whoever is half in the picture and for a camera that's turning.
      if (!p || p.x < -0.08 * w || p.x > 1.08 * w || p.y < -0.15 * h || p.y > 1.15 * h) return false
      eye.copy(camera.position).add(game.origin)
      look.copy(at)
      return game.maybe('physics')?.clear(eye, look, { layers: Layer.terrain | Layer.static }) ?? true
    }
  }
  const story = game.maybe('story')
  if (story) c.fact = (id) => story.check({ fact: id })
}

/** Light outdoors at this hour: 1 is day, and a full moon in a clear sky is about a quarter of it. */
function brightness(sky: Sky, at: { lat: number; lon: number } | null): number {
  const { date, now } = sky
  let [sun, moon, phase] = [0, 0, 0.7]
  if (at && date) {
    const view = skyView(at.lat, at.lon, date)
    sun = view.sun.altitude
    moon = view.moon.altitude
    phase = view.moon.phase
  } else {
    const view = sunAndMoonAt(sky.hour)
    sun = Math.asin(view.sun.y) / DEG
    moon = Math.asin(view.moon.y) / DEG
  }
  const day = smoothstep(-9, 8, sun) * (1 - 0.25 * now.cloud)
  const night = 0.26 * phase * smoothstep(-2, 25, moon) * (1 - 0.85 * now.cloud)
  return Math.max(DARK, day, night)
}

/** Ground that hides people by itself, whatever the biome. */
const TALL: Partial<Record<GroundKind, number>> = { reed: 0.75, crops: 0.6 }

/** How much the grass, bushes, and trunks around a spot hide someone: 0 in the open, 1 deep in the reeds. */
function coverAt(game: Game, at: Vector3): number {
  const plants = game.service('plants')
  const { grass } = plants.biomeAt(at.x, at.z)
  const kind = game.maybe('land')?.sampleAt(at.x, at.z).kind ?? 'grass'
  // Grass thins out in the shade, and nothing hides anyone on a road or on bare rock.
  const thick = kind === 'grass' || kind === 'meadow' || kind === 'marsh' ? 1 : kind === 'forest' || kind === 'tundra' ? 0.45 : 0
  let open = 1 - (TALL[kind] ?? thick * grass.amount * smoothstep(0.55, 1.7, grass.tall) * 0.85)
  for (const p of plants.near(at.x, at.z, 1.7)) {
    const near = 1 - Math.hypot(p.position.x - at.x, p.position.z - at.z) / 2.6
    open *= 1 - clamp(near * (p.height < 3 ? 0.7 : 0.35), 0, 0.8)
  }
  return 1 - open
}
