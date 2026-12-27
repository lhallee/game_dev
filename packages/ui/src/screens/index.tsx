import type { ComponentType } from 'preact'
import { ConfirmScreen } from '../components/overlays.tsx'
import type { UiService } from '../service.ts'
import { CharacterScreen, InventoryScreen } from './field.tsx'
import { CodexScreen, JournalScreen } from './journal.tsx'
import { MapScreen } from './map.tsx'
import { BossCard, ChapterCard, DeathScreen, LessonScreen, LoadingScreen, PhotoScreen, VictoryScreen } from './moments.tsx'
import { SettingsScreen } from './settings.tsx'
import { SkillsScreen } from './skills.tsx'
import { SpellbookScreen } from './spellbook.tsx'
import { CutsceneScreen, DialogueScreen } from './talk.tsx'
import { CreditsScreen, LoadScreen, NewGameScreen, PauseScreen, SaveScreen, TitleScreen } from './title.tsx'
import { CraftScreen, ShopScreen } from './trade.tsx'

/** The view for each built-in screen. A game replaces one with `ui.screens.define({ id, view })`. */
export const views: Record<string, ComponentType<any>> = {
  title: TitleScreen,
  'new-game': NewGameScreen,
  load: LoadScreen,
  save: SaveScreen,
  settings: SettingsScreen,
  pause: PauseScreen,
  credits: CreditsScreen,
  inventory: InventoryScreen,
  character: CharacterScreen,
  skills: SkillsScreen,
  spellbook: SpellbookScreen,
  journal: JournalScreen,
  codex: CodexScreen,
  map: MapScreen,
  shop: ShopScreen,
  craft: CraftScreen,
  dialogue: DialogueScreen,
  cutscene: CutsceneScreen,
  lesson: LessonScreen,
  photo: PhotoScreen,
  loading: LoadingScreen,
  death: DeathScreen,
  victory: VictoryScreen,
  chapter: ChapterCard,
  'boss-intro': BossCard,
  confirm: ConfirmScreen,
}

/** Give every built-in screen its view, unless the game brought its own. */
export function attachScreens(ui: UiService) {
  for (const [id, view] of Object.entries(views)) {
    const def = ui.screens.definition(id)
    if (def && !def.view) ui.screens.define({ ...def, view })
  }
}
