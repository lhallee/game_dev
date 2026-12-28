import { type Game, Order, Player, Transform, tune, yawOf } from '@gf/core'
import type { MapLine, MapMarker, MapPatch } from '@gf/ui'
import { Vector3 } from 'three'
import { iconForPlace } from './hud.ts'
import { bearing, compass, Every } from './live.ts'

export const mapTuning = tune('kit.map', {
  /** Meters around the player that count as explored. */
  sight: 180,
  /** Side of one remembered square, in meters. */
  square: 64,
  /** Meters shown on the minimap, center to edge. */
  minimap: 90,
})

/** The map, the minimap, and which parts of the world have been seen. */
export function bindMap(game: Game, travel?: (place: string) => void): () => void {
  const ui = game.service('ui')
  const { map, hud } = ui
  const story = game.maybe('story')
  const land = game.maybe('land')
  const camera = game.maybe('camera')
  const offs: (() => void)[] = []

  if (land) {
    // Drawn from the source itself, so far places appear without being loaded into the world.
    map.terrain.value = async (x, z, size, cells): Promise<MapPatch> => {
      const t = await land.source.tile(x, z, size, cells)
      return {
        cells,
        heights: t.heights,
        water: t.water.map((w, i) => Math.max(0, w - t.heights[i])),
        trees: Float32Array.from(t.trees, (v) => v / 255),
      }
    }
    const { frame } = land.source
    if (frame) map.toGeo.value = (x, z) => frame.toGeo(x, z)
  }
  /** Wide enough for everywhere the story goes, with room around it. */
  const measure = () => {
    const spots = story ? story.content.all('place').map((p) => story.places.positionOf(p.id)) : []
    const me = game.world.first(Player, Transform)
    if (me !== undefined) spots.push(game.world.need(me, Transform).position)
    const real = spots.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z))
    if (!real.length) return
    const xs = real.map((p) => p.x)
    const zs = real.map((p) => p.z)
    const room = Math.max(2500, (Math.max(...xs) - Math.min(...xs)) * 0.2, (Math.max(...zs) - Math.min(...zs)) * 0.2)
    const x = Math.min(...xs) - room
    const z = Math.min(...zs) - room
    map.bounds.value = { x, z, w: Math.max(...xs) + room - x, h: Math.max(...zs) + room - z }
  }

  // --- what has been seen ---

  const seen = new Set<string>()
  const keyAt = (x: number, z: number) => `${Math.floor(x / mapTuning.square)},${Math.floor(z / mapTuning.square)}`
  map.explored.value = (x, z) => seen.has(keyAt(x, z))
  game.saves.register({
    key: 'map',
    version: 1,
    save: () => [...seen].join(';'),
    load(d: string) {
      seen.clear()
      for (const k of d.split(';')) if (k) seen.add(k)
      map.exploredVersion.value++
      draw()
    },
    reset() {
      seen.clear()
      map.exploredVersion.value++
      draw()
    },
  })
  const look = (x: number, z: number) => {
    const { sight, square } = mapTuning
    const n = Math.ceil(sight / square)
    const before = seen.size
    for (let i = -n; i <= n; i++) {
      for (let j = -n; j <= n; j++) if (Math.hypot(i, j) * square <= sight) seen.add(keyAt(x + i * square, z + j * square))
    }
    if (seen.size === before) return
    map.exploredVersion.value++
    draw()
  }

  // --- roads ---

  const roads = new Map<string, readonly { x: number; z: number }[]>()
  const asked = new Set<string>()
  /** Find out about the roads nearby, a square of land at a time. */
  const learn = (x: number, z: number) => {
    if (!land) return
    const [i, j] = [Math.floor(x / 1024), Math.floor(z / 1024)]
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = j - 1; b <= j + 1; b++) {
        const key = `${a},${b}`
        if (asked.has(key)) continue
        asked.add(key)
        land.source.features(a * 1024, b * 1024, (a + 1) * 1024, (b + 1) * 1024).then(
          (found) => {
            for (const f of found) if (f.kind === 'road') roads.set(f.id, f.points)
            draw()
          },
          () => asked.delete(key),
        )
      }
  }
  /** Show the parts of them that have been seen. */
  const draw = () => {
    const lines: MapLine[] = []
    for (const [id, points] of roads) {
      let run: { x: number; z: number }[] = []
      for (const [i, p] of points.entries()) {
        const known = seen.has(keyAt(p.x, p.z))
        if (known) run.push(p)
        if (known && i < points.length - 1) continue
        if (run.length > 1) lines.push({ id: `road:${id}:${i}`, kind: 'road', points: run })
        run = []
      }
    }
    map.lines.value = [...map.lines.peek().filter((l) => !l.id.startsWith('road:')), ...lines]
  }

  // --- markers ---

  const markers = () => {
    const out: MapMarker[] = []
    if (story) {
      for (const p of story.content.all('place')) {
        if (!story.places.found.has(p.id)) continue
        const at = story.places.positionOf(p.id)
        if (Number.isNaN(at.x)) continue
        out.push({
          id: p.id,
          x: at.x,
          z: at.z,
          icon: iconForPlace(p.kind),
          name: story.nameOf(p.id, 'place'),
          text: p.about ? story.say(`place.${p.id}.about`, p.about) : undefined,
          kind: 'place',
          travel: !!travel && p.safe === true,
          rank: p.radius > 1500 ? 3 : p.radius > 400 ? 2 : p.radius > 100 ? 1 : 0,
        })
      }
      for (const m of story.quests.markers('all'))
        out.push({
          id: `quest:${m.quest}:${m.objective}`,
          x: m.x,
          z: m.z,
          icon: 'quest',
          name: story.quests.view(m.quest).name,
          text: m.text,
          kind: 'quest',
        })
    }
    if (waypoint) out.push({ id: 'waypoint', ...waypoint, icon: 'pin', name: ui.t('map.waypoint'), kind: 'waypoint' })
    map.markers.value = out
  }
  let waypoint: { x: number; z: number } | null = null
  Object.assign(map.actions, {
    setWaypoint(at: { x: number; z: number } | null) {
      waypoint = at
      markers()
    },
    travel(id: string) {
      ui.screens.close('map')
      travel?.(id)
    },
  })
  for (const name of ['story:quest', 'story:place', 'game:load'] as const) offs.push(game.events.on(name, markers))
  offs.push(
    game.events.on('ui:open', ({ screen }) => {
      if (screen !== 'map') return
      measure()
      markers()
    }),
  )

  // --- where the player is ---

  const slow = new Every(0.25)
  const ahead = new Vector3()
  offs.push(
    game.system('update', Order.update.ui - 8, 'kit:map', () => {
      const me = game.world.first(Player, Transform)
      if (me === undefined) return
      const p = game.world.need(me, Transform)
      ahead.set(0, 0, -1).applyQuaternion(p.viewQuaternion)
      if (slow.due(game.time.realDt)) {
        learn(p.position.x, p.position.z)
        look(p.position.x, p.position.z)
        map.player.value = { x: p.position.x, z: p.position.z, heading: compass(bearing(ahead.x, ahead.z)) }
        const here = story?.places.at()
        if (story && here) map.region.value = story.nameOf(here.id, 'place')
      }
      if (!ui.settings.on('gameplay.minimap')) {
        if (hud.minimap.value) hud.minimap.value = null
        return
      }
      const f = camera?.forward()
      const heading = compass(f ? bearing(f.x, f.z) : (-yawOf(ahead.x, ahead.z) * 180) / Math.PI)
      const m = hud.minimap.value
      if (!m || Math.hypot(m.x - p.viewPosition.x, m.z - p.viewPosition.z) > 0.2 || Math.abs(m.heading - heading) > 0.5)
        hud.minimap.value = { x: p.viewPosition.x, z: p.viewPosition.z, heading, radius: mapTuning.minimap }
    }),
  )
  return () => {
    for (const off of offs) off()
  }
}
