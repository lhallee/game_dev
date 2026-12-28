import { type Game, Order } from '@gf/core'
import type { DialogueView, SpokenLine } from '@gf/story'
import type { DialogueLine } from '@gf/ui'
import { batch } from '@preact/signals'

/** Conversations, scenes, fades, and title cards: everything the story says on screen. */
export function bindTalk(game: Game): { curtain: Curtain; dispose(): void } {
  const curtain = new Curtain(game)
  const story = game.maybe('story')
  if (!story) return { curtain, dispose: () => curtain.dispose() }
  const { events } = game
  const ui = game.service('ui')
  const { hud } = ui
  const model = ui.menus.dialogue
  const offs: (() => void)[] = []

  const lineOf = (l: SpokenLine): DialogueLine => ({
    speaker: l.who === 'narrator' ? '' : l.name,
    title: l.title || undefined,
    text: l.text,
    tone: l.who === 'you' ? 'player' : l.who === 'narrator' ? 'narrator' : 'normal',
  })

  // --- conversations ---

  let open = false
  const show = (view: DialogueView | null) => {
    if (!view) {
      if (open) ui.screens.close('dialogue')
      open = false
      return
    }
    batch(() => {
      // While the player decides, the line they're answering stays in sight.
      if (view.line) model.line.value = lineOf(view.line)
      model.choices.value = view.choices.map((c) => ({
        id: String(c.index),
        text: c.text,
        tag: c.tone ?? undefined,
        check: c.check ? { label: c.check.stat, value: c.check.have, need: c.check.need } : undefined,
        locked: c.available ? undefined : (c.because ?? ui.t('dialogue.locked')),
        seen: c.seen,
      }))
      model.log.value = story.dialogue.history.map((h) => ({ speaker: h.name, text: h.text, tone: h.who === 'you' ? 'player' : 'normal' }))
      model.auto.value = story.dialogue.auto
    })
    if (open) return
    open = true
    void ui.screens.open('dialogue').then(() => {
      // Closed by the player rather than by the story.
      open = false
      if (story.dialogue.active) story.dialogue.leave()
    })
  }
  offs.push(events.on('story:dialogue', ({ view }) => show(view)))
  Object.assign(model.actions, {
    advance: () => story.dialogue.next(),
    choose: (id: string) => story.dialogue.choose(Number(id)),
    /** Run through the rest of what's being said, up to the next decision. */
    skip() {
      for (let i = 0; i < 200 && story.dialogue.active && !story.dialogue.view?.choices.length; i++) story.dialogue.next()
    },
  })
  offs.push(model.auto.subscribe((on) => void (story.dialogue.auto = on)))

  // --- scenes ---

  let filming = false
  // One scene can begin in the moment another ends, before anyone has heard that its screen is closed.
  let film = 0
  const choosing = () => (story.scenes.view?.choices.length ?? 0) > 0
  offs.push(
    events.on('story:scene', ({ change }) => {
      if (change === 'start' && !filming) {
        filming = true
        const mine = ++film
        void ui.screens
          .open('cutscene', { skippable: story.scenes.view?.skippable ?? true, onSkip: () => story.scenes.skip() })
          .then(() => {
            if (mine === film) filming = false
          })
      } else if ((change === 'end' || change === 'skip') && filming) {
        filming = false
        ui.screens.close('cutscene')
        hud.subtitle.value = null
        // After the last scene comes the ending's own screen, and nothing of the game shows in between.
        if (story.campaign.ending) hud.shown.value = false
        // Whatever the scene left dark, playing begins in the light.
        else curtain.to(0, 0.6)
      }
    }),
    events.on('story:line', ({ line, how }) => {
      if (how === 'scene') hud.subtitle.value = { speaker: line.who === 'narrator' ? undefined : line.name, text: line.text }
    }),
    events.on('story:cue', ({ cue }) => {
      if (cue.type === 'fade') curtain.to(cue.to === 'out' ? 1 : 0, cue.seconds)
      else if (cue.type === 'title')
        void ui.screens.open('chapter', { title: cue.title, detail: cue.subtitle || undefined, seconds: cue.seconds })
    }),
  )

  // --- the title of a new act, chapter, or beat ---

  // It often begins in the middle of a conversation or right before a scene, so its card waits for a quiet moment.
  let card: { title: string; detail?: string } | null = null
  let quiet = 0
  offs.push(
    events.on('story:beat', ({ change, card: next }) => {
      if (change === 'start' && next) card = { title: next.title, detail: next.subtitle || undefined }
    }),
    // Loading a save, or going back to the title, drops what was about to be shown.
    events.on('game:load', () => void (card = null)),
  )
  const showCard = (dt: number) => {
    if (!card) return
    quiet = story.scenes.playing || story.dialogue.active || filming || ui.screens.top.value ? 0 : quiet + dt
    if (quiet < 0.7) return
    void ui.screens.open('chapter', card)
    card = null
    quiet = 0
  }

  // A choice inside a scene uses the conversation screen, then hands the picture back.
  let asking = false
  offs.push(
    game.system('update', Order.update.ui - 5, 'kit:talk', (_dt) => {
      curtain.update(game.time.realDt)
      showCard(game.time.realDt)
      const s = story.scenes.view
      if (s && choosing() && !asking) {
        asking = true
        batch(() => {
          model.line.value = s.line ? lineOf(s.line) : model.line.value
          model.choices.value = s.choices.map((c) => ({
            id: String(c.index),
            text: c.text,
            seen: c.seen,
            locked: c.available ? undefined : (c.because ?? undefined),
          }))
        })
        const was = model.actions.choose
        model.actions.choose = (id) => {
          model.actions.choose = was
          story.scenes.choose(Number(id))
          ui.screens.close('dialogue')
        }
        void ui.screens.open('dialogue')
      } else if (asking && !choosing()) asking = false
      if (s && !s.line && hud.subtitle.value) hud.subtitle.value = null
    }),
  )

  return {
    curtain,
    dispose() {
      for (const off of offs) off()
      curtain.dispose()
    },
  }
}

/** A black sheet over the picture and under the interface, for fades. */
export class Curtain {
  private readonly el: HTMLElement | null = null
  private value = 0
  private goal = 0
  private rate = 1
  constructor(game: Game) {
    const canvas = game.maybe('render')?.canvas
    if (!canvas?.parentElement) return
    this.el = document.createElement('div')
    this.el.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none'
    canvas.after(this.el)
  }
  /** 1 is black, 0 is clear. */
  to(goal: number, seconds: number) {
    this.goal = goal
    this.rate = 1 / Math.max(0.001, seconds)
    if (seconds <= 0) {
      this.value = goal
      this.draw()
    }
  }
  get dark() {
    return this.value
  }
  update(dt: number) {
    if (this.value === this.goal) return
    const step = this.rate * dt
    this.value = Math.abs(this.goal - this.value) <= step ? this.goal : this.value + Math.sign(this.goal - this.value) * step
    this.draw()
  }
  private draw() {
    if (this.el) this.el.style.opacity = String(this.value * this.value * (3 - 2 * this.value))
  }
  dispose() {
    this.el?.remove()
  }
}
