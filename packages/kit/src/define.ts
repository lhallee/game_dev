import type { LookDef as Body } from '@gf/anim'
import type { AudioModuleOptions } from '@gf/audio'
import type { Game, GameModule, TuneGroup } from '@gf/core'
import type { MagicOptions } from '@gf/magic'
import type { ColorScript, QualityName, StyleName, StyleProfile } from '@gf/render'
import type { RpgModuleOptions } from '@gf/rpg'
import { type Content, collectContent, type StoryModuleOptions } from '@gf/story'
import type { SettingDef, Theme } from '@gf/ui'
import type {
  BiomeChoice,
  BridgeKind,
  GameDate,
  GroundKind,
  LandSource,
  LatLon,
  Season,
  TownSiteOptions,
  WaterLook,
  WaterName,
  WeatherKind,
} from '@gf/world'
import type { Role } from './cast.ts'
import type { HeroDef } from './hero.ts'
import type { Kit } from './kit.ts'

/** Where the game happens, and when. */
export interface WorldDef {
  /**
   * The land: `earthSource(...)` for a real place in any year, or
   * `noiseSource(...)` for an invented one. A function delays the work until
   * the game starts.
   */
  land: LandSource | (() => LandSource | Promise<LandSource>)
  /**
   * Where a new game begins: meters, latitude and longitude, or the id of one
   * of the story's places. Leave it out to start where the campaign begins.
   */
  start?: readonly [x: number, z: number] | LatLon | string
  /** Which way the player faces at the start, as a compass bearing. 90 is east. */
  facing?: number
  /** The story's first day. Gives a real place its sun, stars, season, and climate. */
  date?: GameDate
  /** Hour the game begins at. */
  hour?: number
  /** 'climate' is the weather this place really has. A name holds that weather until the story changes it. */
  weather?: 'climate' | WeatherKind
  /**
   * Meters of snow that lie on the ground whatever the weather, for winter in
   * an invented place. A climate brings its own. Change `kit.sky.snow` while
   * playing to let it melt, or to freeze the world.
   */
  snow?: number
  season?: Season
  /**
   * Color and clarity of the sea, and of lakes and rivers: 'sea' (cold, clear,
   * and deep), 'coastal' (gray-green bays off low land), 'tropical', 'glacial',
   * 'lake', 'bog', 'muddy', or a look of your own.
   */
  water?: { sea?: WaterName | WaterLook; inland?: WaterName | WaterLook }
  /** What grows here. Worked out from climate and history for real land. False for none. */
  plants?: BiomeChoice | false
  /**
   * How people build here. The story's settlements become towns with streets,
   * yards, and fields, and its buildings stand where the story put them. Real
   * land brings villages of its own. False for a world without houses.
   */
  towns?: TownsDef | false
  /**
   * Roads between the places of the story. Each takes the easiest walk from
   * one point to the next, a main street follows it into town, and the map
   * shows it once it's been seen. Real land brings roads of its own.
   */
  roads?: readonly RoadDef[]
  /** Whether the map can take the player to `safe` places they have found. On unless you turn it off, as a journey might. */
  fastTravel?: boolean
  seed?: number
}

export interface RoadDef {
  /** Two roads need different ones. Made up if you leave it out. */
  id?: string
  name?: string
  /** What it passes, in order: ids of the story's places, meters, or latitudes and longitudes. */
  through: readonly (string | readonly [x: number, z: number] | LatLon)[]
  /** Meters from edge to edge. Default 4: two carts can just pass each other. */
  width?: number
  /** What it's made of: 'road' (packed earth, the default), 'cobble', 'dirt', 'gravel', and so on. */
  ground?: GroundKind
  /** What carries it over streams: 'cart' (planks, the default), 'wood' for a footpath, 'stone', 'rope', or false to leave a ford. */
  bridges?: BridgeKind | false
}

export interface TownsDef {
  /**
   * How homes are built, or several styles with the most common first:
   * 'cottage', 'log-cabin', 'paper-house'. A settlement can have its own with
   * `look`. Without either, a settlement of the story stays an open place.
   */
  style?: string | readonly string[]
  /** Towns the story doesn't know about, for scenery along the way. */
  sites?: readonly TownSiteOptions[]
  /** Other houses in the same places. */
  seed?: number
  /**
   * The ordinary people who live there: how they look and dress, by the id of
   * something made with `defineFolk` in @gf/anim. Default 'plain'. Where
   * different people live, say who lives where, by the id of the settlement or
   * the style of its homes: `{ default: 'farmers', harbor: 'sailors' }`. False
   * leaves the streets to the story's own characters.
   */
  folk?: string | false | Readonly<Record<string, string | false>>
}

export interface PictureDef {
  /** How it's drawn: 'painterly', 'cel', 'realistic', and so on, or a style of your own. */
  style?: StyleName | StyleProfile
  /** How menus look: `folio`, `meridian`, `strike`, `broadside`, or a theme of your own. */
  theme?: Theme
  /** The colors of each part of the story. A beat is chosen with `color` on acts, chapters, beats, and scene cues. */
  colors?: ColorScript
  /** The view behind the title screen. It circles slowly around where the game begins. */
  opening?: {
    /** Meters from the middle, and height of the camera above the ground there. */
    distance?: number
    height?: number
    /** Which way the camera looks at first, as a compass bearing. */
    facing?: number
    /** Hour of the day. Defaults to the hour the game begins at. */
    hour?: number
    /** Somewhere else than the start. */
    at?: readonly [x: number, z: number] | LatLon | string
  }
}

export interface GameDef {
  /** Names the save files, so don't change it after release. Lowercase letters, digits, and dashes. */
  id: string
  title: string
  tagline?: string
  version?: string
  world: WorldDef
  look?: PictureDef
  /** The player. */
  hero?: HeroDef
  /** Everything written for the game: the modules that hold its quests, people, places, items, and so on. */
  content?: Content
  /** Characters and creatures of this game's own, made with `defineCharacter` and `defineCreature`. */
  looks?: readonly Body[]
  /** Bodies and manners for the story's people, by id, where the defaults don't fit. */
  roles?: Readonly<Record<string, Role>>
  story?: Omit<StoryModuleOptions, 'content' | 'begin'>
  rpg?: RpgModuleOptions
  magic?: MagicOptions
  audio?: AudioModuleOptions
  /** Lines shown while loading: text, or ids from `strings`. */
  tips?: readonly string[]
  /** Text by language and id, for translations and for changing the engine's own words: `{ fr: { 'pause.quit': 'Quitter' } }`. */
  strings?: Readonly<Record<string, Readonly<Record<string, string>>>>
  /** Settings of its own, on top of the usual ones. One with the id of a usual one replaces it. */
  settings?: readonly SettingDef[]
  /** How this game feels: values for tunables, by group. The tuning panel (backquote key) can copy a session in this form. */
  tuning?: Readonly<Record<string, TuneGroup>>
  credits?: readonly { heading: string; names: readonly { name: string; role?: string }[] }[]
  /** More modules, installed after the usual ones. */
  modules?: readonly GameModule[] | ((game: Game) => readonly GameModule[])
  /** Leave out parts of the engine the game doesn't use. */
  without?: readonly Part[]
  /** Build what's special about this game: put up houses, release animals, add systems. Runs once, before the title screen. */
  setup?: (kit: Kit) => void | Promise<void>
  /** Called whenever a new game begins, after the world is ready and before the story does. */
  begin?: (kit: Kit) => void | Promise<void>
}
export type Part = 'magic' | 'rpg' | 'ai' | 'audio' | 'plants' | 'destruction' | 'footprints'

/**
 * Describe a whole game in one place.
 *
 *   export default defineGame({
 *     id: 'low-water',
 *     title: 'Low Water',
 *     world: { land: noiseSource({ preset: 'temperate' }), start: 'reedwater', hour: 8 },
 *     content: collectContent(people, places, quests),
 *   })
 */
export function defineGame(def: GameDef): GameDef {
  if (!/^[a-z][a-z0-9-]*$/.test(def.id))
    throw new Error(`"${def.id}" can't be a game's id. Use lowercase letters, digits, and dashes, starting with a letter.`)
  const { start } = def.world
  if (typeof start === 'string' && !def.content?.find('place', start))
    throw new Error(`The game starts at "${start}", but its content has no place with that id.`)
  if (start === undefined && !def.content?.all('campaign')[0]?.begin?.place)
    throw new Error('Say where the game begins: set `world.start`, or `begin.place` on the campaign.')
  return def
}

/** A story with nothing in it, for games that begin as an empty world. */
export const noContent = (): Content => collectContent()

export interface StartOptions {
  /** Force a quality level, for screenshots and tests. */
  quality?: QualityName
  /** Skip the title screen and begin a new game. */
  play?: boolean
  /** Skip saved games on disk. */
  forget?: boolean
}
