import type { ScreenDef } from './screen-stack.ts'

/** Every screen the package ships, without its view. The views attach themselves in the browser. */
export const builtInScreens: ScreenDef[] = [
  // The scene behind the title is part of it, so it stays alive.
  { id: 'title', input: 'ui', layer: 'page', closable: false, sound: 'title' },
  { id: 'new-game', pause: true, layer: 'page', title: 'newGame.title' },
  { id: 'load', pause: true, layer: 'page', title: 'saves.load' },
  { id: 'save', pause: true, layer: 'page', title: 'saves.save' },
  { id: 'settings', pause: true, layer: 'page', title: 'settings.title' },
  { id: 'pause', pause: true, layer: 'page', title: 'pause.title' },
  { id: 'inventory', pause: true, layer: 'page', group: 'field', title: 'field.inventory', sound: 'page' },
  { id: 'character', pause: true, layer: 'page', group: 'field', title: 'field.character', sound: 'page' },
  { id: 'skills', pause: true, layer: 'page', group: 'field', title: 'field.skills', sound: 'page' },
  { id: 'spellbook', pause: true, layer: 'page', group: 'field', title: 'field.spellbook', sound: 'page' },
  { id: 'journal', pause: true, layer: 'page', group: 'field', title: 'field.journal', sound: 'page' },
  { id: 'codex', pause: true, layer: 'page', group: 'field', title: 'field.codex', sound: 'page' },
  { id: 'map', pause: true, layer: 'page', group: 'field', title: 'field.map', sound: 'page' },
  { id: 'shop', pause: true, layer: 'page', title: 'shop.title' },
  { id: 'craft', pause: true, layer: 'page', title: 'craft.title' },
  // Conversations and cutscenes happen in the world, so it keeps moving behind them.
  { id: 'dialogue', layer: 'page', closable: false },
  { id: 'cutscene', layer: 'page', closable: false },
  { id: 'lesson', pause: true, layer: 'overlay' },
  { id: 'photo', pause: true, layer: 'page', title: 'photo.title' },
  { id: 'loading', input: 'none', layer: 'page', closable: false, sound: undefined },
  { id: 'death', input: 'ui', layer: 'page', closable: false },
  { id: 'victory', pause: true, layer: 'page', closable: false },
  { id: 'credits', pause: true, layer: 'page' },
  { id: 'confirm', pause: true, layer: 'overlay' },
  { id: 'chapter', input: 'none', layer: 'card', seconds: 5 },
  { id: 'boss-intro', input: 'none', layer: 'card', seconds: 4 },
]

/** Share of the screen's height that the black bar at the top covers during a cutscene, and the one at the bottom again. */
export const FILM_BAR = 0.115

/** The tabs of the field menu, left to right. */
export const fieldTabs = [
  { id: 'inventory', icon: 'bag' },
  { id: 'character', icon: 'person' },
  { id: 'skills', icon: 'star' },
  { id: 'spellbook', icon: 'spark' },
  { id: 'journal', icon: 'feather' },
  { id: 'codex', icon: 'book' },
  { id: 'map', icon: 'map' },
]
