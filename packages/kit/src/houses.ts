import type { Game } from '@gf/core'
import { hypot } from '@gf/core'
import { buildings } from '@gf/procgen'
import { type Content, idOf, type PlaceDef, Places } from '@gf/story'
import {
  type FixedLot,
  type LandSource,
  type TownKind,
  type TownPlan,
  type TownSiteOptions,
  type Towns,
  townCustoms,
  withTowns,
} from '@gf/world'
import { bearingToYaw } from './bearing.ts'
import type { GameDef, TownsDef } from './define.ts'

const KINDS: ReadonlySet<string> = new Set<TownKind>(['city', 'town', 'village', 'farm', 'castle', 'temple', 'port', 'camp', 'ruin'])

/** How homes in a settlement are built, most common first, or null if nobody said. */
const styleOf = (p: PlaceDef, o: TownsDef): string | readonly string[] | null => p.look ?? o.style ?? null
const first = (s: string | readonly string[]) => (typeof s === 'string' ? s : s[0])

/**
 * Turns the story's settlements into towns with streets and houses, and its
 * buildings into real ones that stand exactly where the story put them. The
 * land's own villages keep theirs. The same story on the same land always
 * gives the same town, so nothing has to be saved.
 */
export function withHouses(def: GameDef, land: LandSource): LandSource & { towns?: Towns } {
  if (def.world.towns === false) return land
  const o = def.world.towns ?? {}
  const sites = def.content ? sitesOf(def.content, o, land) : []
  return withTowns(land, { style: o.style, seed: o.seed, sites: [...sites, ...(o.sites ?? [])] })
}

/** The story's places that something is built on. */
export function housedPlaces(def: GameDef, land: LandSource): Set<string> {
  const sites = def.content && def.world.towns !== false ? sitesOf(def.content, def.world.towns ?? {}, land) : []
  return new Set(sites.flatMap((s) => [s.id, ...(s.fixed ?? []).map((f) => f.id)]))
}

function sitesOf(content: Content, o: TownsDef, land: LandSource): TownSiteOptions[] {
  const { frame } = land
  const places = new Places(content, frame ? (lat, lon) => frame.toWorld(lat, lon) : undefined)
  const all = content.all('place')
  const settlements = all.filter((p) => p.kind === 'settlement' && styleOf(p, o))
  const homes = new Map<string, FixedLot[]>(settlements.map((p) => [p.id, []]))
  const sites: TownSiteOptions[] = []

  for (const p of all) {
    if (p.kind === 'settlement' || (p.kind !== 'building' && !p.look)) continue
    // It belongs to the settlement it's written inside of, or the one it happens to be in.
    const town =
      settlements.find((t) => t.id === inside(content, p, homes)) ?? settlements.find((t) => places.contains(t.id, places.positionOf(p.id)))
    const { x, z } = places.positionOf(p.id)
    const lot = (style: string): FixedLot => ({
      id: p.id,
      x,
      z,
      ...(p.facing === undefined ? {} : { yaw: bearingToYaw(p.facing) }),
      // The customs of the place know what an inn looks like here. Anything they don't know is a style.
      ...(p.look ? (roleHere(style, p.look) || !buildings.styles.includes(p.look) ? { role: p.look } : { style: p.look }) : {}),
    })
    if (town) homes.get(town.id)?.push(lot(first(styleOf(town, o) as string)))
    else if (p.look) {
      // Alone in the country: a mill by a stream, a tower on a hill.
      const style = buildings.styles.includes(p.look) ? p.look : o.style ? first(o.style) : 'cottage'
      sites.push({ id: `place:${p.id}`, x, z, radius: 6, people: 0, fields: 0, kind: 'farm', style, wall: null, fixed: [lot(style)] })
    }
  }
  for (const p of settlements) {
    const { x, z } = places.positionOf(p.id)
    sites.push({
      id: p.id,
      name: p.name,
      x,
      z,
      radius: p.radius,
      style: styleOf(p, o) as string,
      kind: (p.tags?.find((t) => KINDS.has(t)) as TownKind | undefined) ?? 'village',
      fixed: homes.get(p.id),
      ...(p.people === undefined ? {} : { people: p.people }),
    })
  }
  return sites
}

/** The settlement a place is written inside of, however deeply. */
function inside(content: Content, p: PlaceDef, towns: ReadonlyMap<string, unknown>): string | null {
  for (let at = p.within; at !== undefined; at = content.get('place', at).within) if (towns.has(idOf(at))) return idOf(at)
  return null
}
const roleHere = (style: string, role: string) => role in (townCustoms.of(style).roles ?? {})

/** Every word a place's `look` can be: building styles, and what the customs of some style have a building for. */
export function looksOfPlaces(): Set<string> {
  const out = new Set(buildings.styles)
  for (const s of townCustoms.styles) for (const role of Object.keys(townCustoms.of(s).roles ?? {})) out.add(role)
  return out
}

/** A town takes up its middle with a well or a statue. This is the closest place to that where someone can stand. */
export function openSpot(plan: TownPlan, x: number, z: number): { x: number; z: number } {
  const free = (px: number, pz: number) =>
    plan.props.every((p) => hypot(p.x - px, p.z - pz) > 1.6 + (p.length ?? 0) / 2) &&
    plan.lots.every((l) => hypot(l.x - px, l.z - pz) > hypot(l.width, l.depth) / 2 + 0.6)
  for (let i = 0; i < 400; i++) {
    // A spiral that covers the ground evenly.
    const [a, r] = [i * 2.39996, 0.7 * Math.sqrt(i)]
    const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r]
    if (free(px, pz)) return { x: px, z: pz }
  }
  return { x, z }
}

/**
 * A direction to look at a point from, with no house in the camera or right in
 * front of it. The closest to the one asked for, in radians of yaw.
 */
export function openView(plans: readonly TownPlan[], x: number, z: number, distance: number, yaw: number): number {
  const lots = plans.flatMap((p) => p.lots)
  const clear = (turn: number) => {
    const [dx, dz] = [-Math.sin(turn), -Math.cos(turn)]
    const [ex, ez] = [x - dx * distance, z - dz * distance]
    return lots.every((l) => {
      const size = hypot(l.width, l.depth) / 2
      // How far along the view the house comes closest, up to where it's part of the picture instead of in its way.
      const along = Math.min(distance * 0.5, Math.max(0, (l.x - ex) * dx + (l.z - ez) * dz))
      return hypot(l.x - ex - dx * along, l.z - ez - dz * along) > size + 3
    })
  }
  for (let turn = 0; turn < Math.PI; turn += 0.12) for (const side of [1, -1]) if (clear(yaw + turn * side)) return yaw + turn * side
  return yaw
}

/**
 * Finds out where the doors are, and tells the story, so that people wait in
 * front of the inn and not inside its wall. It asks about what's near, since a
 * country can have more houses than anyone will ever visit.
 */
export class Doorsteps {
  private readonly game: Game
  private readonly asked = new Map<string, Promise<void>>()
  private readonly known = new Set<string>()
  /** Which way each front door faces. */
  private readonly fronts = new Map<string, number>()

  constructor(game: Game) {
    this.game = game
  }

  /** Learn about every place within reach of a point. */
  async learn(x: number, z: number, reach = 420): Promise<void> {
    const towns = this.game.maybe('towns')
    const story = this.game.maybe('story')
    if (!towns || !story) return
    const { towns: plans } = this.game.service('land').source as { towns?: Towns }
    const wait: Promise<void>[] = []
    for (const p of story.content.all('place')) {
      const at = story.places.positionOf(p.id)
      if (hypot(at.x - x, at.z - z) > reach) continue
      let answer = this.asked.get(p.id)
      if (!answer) {
        answer = (async () => {
          if (p.kind === 'settlement') {
            const plan = await plans?.town(p.id)
            if (plan) story.places.doorstep(p.id, openSpot(plan, at.x, at.z))
            if (plan && plan.housed < 0.5)
              console.warn(
                `Only ${Math.round(plan.housed * 100)}% of the people of "${p.name}" have room for a house, because the land there is steep, wet, or taken. Move the place, or give it a larger radius or fewer people.`,
              )
          } else {
            const door = await towns.standAt(p.id)
            if (door) story.places.doorstep(p.id, door.position)
            if (door) this.fronts.set(p.id, door.yaw)
          }
          this.known.add(p.id)
        })()
        this.asked.set(p.id, answer)
      }
      if (!this.known.has(p.id)) wait.push(answer)
    }
    await Promise.all(wait)
  }

  /** Whether it's certain where someone at this place would stand. */
  knows(place: string): boolean {
    return this.known.has(place) || !this.game.maybe('towns')
  }
  /** Whether this place is a house that someone can be inside of. */
  isHouse(place: string): boolean {
    return this.fronts.has(place)
  }
  /** Which way someone looks who has just come out of this house. */
  facing(place: string): number | undefined {
    return this.fronts.get(place)
  }
}
