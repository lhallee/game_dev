import { aiModule } from '@gf/ai'
import { aiViewModule } from '@gf/ai/view'
import { animModule } from '@gf/anim'
import { audioModule } from '@gf/audio'
import { combatModule } from '@gf/combat'
import type { Game } from '@gf/core'
import { magicModule } from '@gf/magic'
import { cameraModule, footprintsModule, movementModule, playerModule } from '@gf/movement'
import { mechanicsModule, physicsModule } from '@gf/physics'
import { destructionModule } from '@gf/physics/destruction'
import { procgenModule } from '@gf/procgen'
import { type QualityName, renderModule } from '@gf/render'
import { rpgModule } from '@gf/rpg'
import { storyModule } from '@gf/story'
import { defaultSettings, folio, uiModule } from '@gf/ui'
import { destructionViewModule, vfxModule } from '@gf/vfx'
import {
  type BiomeChoice,
  biomeMap,
  Climate,
  type Era,
  type LandSource,
  landModule,
  plantsModule,
  type Roads,
  townsModule,
  withClearings,
} from '@gf/world'
import { castSettings } from './bind/settings.ts'
import { clearingsOf } from './clearings.ts'
import { type GameDef, noContent, type Part } from './define.ts'
import { withHouses } from './houses.ts'
import { kitStrings } from './strings.ts'
import { withWays } from './ways.ts'

export interface Screen {
  canvas: HTMLCanvasElement
  /** Where the interface goes, over the canvas. */
  root: HTMLElement
  quality?: QualityName
  /** Finish interface animations at once, for screenshots. */
  instant?: boolean
  /** Tuning panel, console, and inspector, on the backquote key. */
  dev?: boolean
}

/** The menus. They depend on nothing else, so a loading screen can cover everything that follows. */
export async function installUi(game: Game, def: GameDef, screen: Screen | null): Promise<void> {
  game.strings.add('en', kitStrings)
  for (const [language, table] of Object.entries(def.strings ?? {})) game.strings.add(language, table)
  await game.use(
    uiModule({
      theme: def.look?.theme ?? folio,
      root: screen?.root ?? null,
      settings: [...defaultSettings, ...(def.without?.includes('magic') ? [] : castSettings), ...(def.settings ?? [])],
      instant: screen?.instant,
      devTools: screen?.dev,
    }),
  )
  game.service('ui').screens.remove(...emptyPages(def))
}

/** Menu pages this game has nothing to show on. If its own modules or `setup` define one of them later, that one stays. */
function emptyPages(def: GameDef): string[] {
  const { content } = def
  const without = (p: Part) => def.without?.includes(p) === true
  const none = (kind: 'quest' | 'codex' | 'skillTree') => !content?.all(kind).length
  const out: string[] = []
  if (!content || without('rpg')) out.push('inventory', 'character', 'skills', 'shop', 'craft')
  else if (none('skillTree')) out.push('skills')
  if (without('magic')) out.push('spellbook')
  if (none('quest')) out.push('journal')
  if (none('codex')) out.push('codex')
  return out
}

/**
 * Install every other part of the engine, in the order they need. With a
 * screen it's a game to play. Without one it's the same game running in Node,
 * for tests, simulations, and bots.
 */
export async function installModules(
  game: Game,
  def: GameDef,
  land: LandSource,
  screen: Screen | null,
  progress: (share: number) => void = () => {},
): Promise<void> {
  const has = (p: Part) => !def.without?.includes(p)

  await game.use(physicsModule())
  if (screen) {
    const { canvas, quality } = screen
    await game.use(renderModule({ canvas, quality, style: def.look?.style ?? 'painterly' }))
    await game.use(procgenModule())
  }
  progress(0.3)
  if (has('destruction')) await game.use(destructionModule(), mechanicsModule())
  if (screen) await game.use(vfxModule())
  if (screen && has('destruction')) await game.use(destructionViewModule())
  const source = withHouses(def, withWays(def, withClearings(land, clearingsOf(def, land))))
  await game.use(landModule({ source, palette: def.world.season, water: def.world.water }))
  if (source.towns || (source as { roads?: Roads }).roads) await game.use(townsModule())
  if (has('plants') && def.world.plants !== false)
    await game.use(plantsModule({ biome: def.world.plants ?? (await biomeOf(land)), season: def.world.season, seed: def.world.seed }))
  progress(0.55)

  await game.use(movementModule())
  if (screen) await game.use(cameraModule())
  await game.use(playerModule())
  if (screen && has('footprints')) await game.use(footprintsModule())
  await game.use(combatModule())
  if (has('magic')) await game.use(magicModule(def.magic))
  if (has('ai')) await game.use(aiModule({ seed: def.world.seed ?? def.id }))
  if (screen && has('ai')) {
    // The models of the ready-made bosses. They cost nothing until one of them appears.
    await import('@gf/ai/view/samples')
    await game.use(aiViewModule())
  }
  await game.use(animModule({ looks: [...(def.looks ?? [])] }))
  progress(0.75)

  const { frame } = land
  await game.use(
    storyModule({
      seed: def.world.seed,
      ...(frame ? { project: (lat: number, lon: number) => frame.toWorld(lat, lon) } : {}),
      ...def.story,
      content: def.content ?? noContent(),
      begin: false,
    }),
  )
  if (has('rpg')) await game.use(rpgModule(def.rpg))
  if (screen && has('audio')) await game.use(audioModule(def.audio))
  progress(0.95)

  const more = typeof def.modules === 'function' ? def.modules(game) : (def.modules ?? [])
  if (more.length) await game.use(...more)
  progress(1)
}

/** What grows on this land: for a real place, whatever its climate allowed in that year. */
async function biomeOf(land: LandSource): Promise<BiomeChoice> {
  const { era } = land as LandSource & { era?: Era }
  return land.frame && era ? biomeMap(await Climate.load(), land.frame, era) : 'temperate deciduous'
}
