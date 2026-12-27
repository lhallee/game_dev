import { type Game, Order, Player, type SaveMeta } from '@gf/core'
import { Motor } from '@gf/movement'
import type { SaveSlotView } from '@gf/ui'

/** Seconds spent in this adventure, kept in the save. */
export class PlayClock {
  seconds = 0
  constructor(game: Game) {
    game.saves.register({
      key: 'played',
      version: 1,
      save: () => Math.round(this.seconds),
      load: (d: number) => {
        this.seconds = d
      },
      reset: () => {
        this.seconds = 0
      },
    })
    game.system('update', Order.update.ui, 'kit:clock', () => {
      if (!game.time.paused) this.seconds += game.time.realDt
    })
  }
}

export interface SaveControls {
  /** Write a save. Without a slot, a new one is made. */
  save(slot?: string): SaveMeta | null
  autosave(): void
  refresh(): void
}

/** Save slots, autosaves, and the menus that show them. `load` is the game's own way to begin from a slot. */
export function bindSaves(game: Game, clock: PlayClock, load: (slot: string) => void): SaveControls {
  const ui = game.service('ui')
  const story = game.maybe('story')
  const rpg = game.maybe('rpg')
  const { saves } = ui.menus

  const view = (m: SaveMeta): SaveSlotView => ({
    slot: m.slot,
    kind: m.slot.startsWith('auto') ? 'auto' : m.slot.startsWith('quick') ? 'quick' : 'manual',
    chapter: String(m.summary.chapter ?? ''),
    place: String(m.summary.place ?? ''),
    level: m.summary.level === undefined ? undefined : Number(m.summary.level),
    played: Number(m.summary.played ?? 0),
    savedAt: m.savedAt,
  })
  const refresh = () => {
    saves.slots.value = game.saves.list().map(view)
    const newest = saves.slots.value[0]
    ui.menus.title.resume.value = newest ? { chapter: newest.chapter, place: newest.place } : null
  }
  const save = (slot?: string): SaveMeta | null => {
    if (ui.menus.pause.canSave.value === false) return null
    try {
      const summary: Record<string, string | number> = { played: Math.round(clock.seconds) }
      const chapter = story?.campaign.now().find((p) => p.kind === 'chapter')
      if (chapter) summary.chapter = chapter.name
      const here = story?.places.at()
      if (story && here) summary.place = story.nameOf(here.id, 'place')
      if (rpg) summary.level = rpg.hero.level
      const meta = game.saves.save(slot ?? `save-${Date.now().toString(36)}`, summary)
      refresh()
      return meta
    } catch (e) {
      // Usually the browser's storage is full. Losing progress silently is worse than an ugly message.
      console.error(e)
      ui.hud.toast.emit({ icon: 'warning', title: ui.t('save.failed'), tone: 'bad', seconds: 6 })
      return null
    }
  }
  let last = Number.NEGATIVE_INFINITY
  const autosave = () => {
    if (game.time.realElapsed - last < 20) return
    last = game.time.realElapsed
    // Two turns, so a save made at a bad moment never replaces the only good one.
    const old = saves.slots.value.filter((s) => s.kind === 'auto')
    save(old.length < 2 ? `auto-${old.length + 1}` : old[old.length - 1].slot)
  }

  Object.assign(saves.actions, {
    load: (slot: string) => load(slot),
    save(slot: string | null) {
      if (save(slot ?? undefined)) ui.hud.toast.emit({ icon: 'save', title: ui.t('toast.saved'), seconds: 2 })
    },
    remove(slot: string) {
      game.saves.delete(slot)
      refresh()
    },
  })
  game.events.on('story:checkpoint', autosave)
  game.events.on('story:beat', autosave)
  // Between those moments, every few minutes, once the player has both feet on the ground.
  game.system('update', Order.update.ui + 5, 'kit:autosave', () => {
    const minutes = ui.settings.num('gameplay.autosave')
    if (minutes <= 0 || game.time.paused || game.time.realElapsed - last < minutes * 60) return
    const me = game.world.first(Player, Motor)
    if (me !== undefined && game.world.need(me, Motor).grounded) autosave()
  })
  refresh()
  return { save, autosave, refresh }
}
