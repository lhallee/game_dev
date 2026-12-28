import { assist } from '@gf/combat'
import type { Game } from '@gf/core'
import { castAssist } from '@gf/magic'
import { comfort } from '@gf/movement'
import { type Quality, type QualityName, qualityPresets } from '@gf/render'
import type { SettingDef } from '@gf/ui'

/** The settings menu's names for difficulty, and the rules' own. */
const LEVELS: Record<string, string> = { story: 'story', standard: 'normal', hard: 'hard', legend: 'brutal' }

/** Settings for games with magic in them. */
export const castSettings: readonly SettingDef[] = [
  {
    id: 'gameplay.spellKeys',
    kind: 'choice',
    default: 'cast',
    options: [{ value: 'cast' }, { value: 'aim' }, { value: 'choose' }],
    group: 'magic',
  },
  { id: 'accessibility.toggleCast', kind: 'choice', default: 'hold', options: [{ value: 'hold' }, { value: 'toggle' }], group: 'effort' },
]

/** Puts what the player chose in the settings menu into effect. Sound and controls look after themselves. */
export function bindSettings(game: Game, o: { quality?: QualityName } = {}): () => void {
  const { settings } = game.service('ui')
  const render = game.maybe('render')
  const offs: (() => void)[] = []

  if (render) {
    const level = (id: string) => qualityPresets[settings.text(id) as QualityName] ?? qualityPresets.high
    /** The chosen preset, then each choice the player made apart from it. */
    const quality = (): Quality => {
      const chosen = o.quality ?? (settings.text('graphics.quality') as QualityName)
      const base = qualityPresets[chosen] ?? qualityPresets.high
      if (o.quality) return base
      const on = (id: string, was: boolean) => (chosen in qualityPresets ? was && settings.on(id) : settings.on(id))
      return {
        ...base,
        renderScale: base.renderScale * settings.num('graphics.renderScale'),
        aa: settings.text('graphics.antialiasing') as Quality['aa'],
        shadows: level('graphics.shadows').shadows,
        density: level('graphics.vegetation').density,
        viewDistance: level('graphics.viewDistance').viewDistance,
        ambientOcclusion: on('graphics.ambientOcclusion', base.ambientOcclusion),
        reflections: on('graphics.reflections', base.reflections),
        volumetrics: on('graphics.volumetrics', base.volumetrics),
        motionBlur: on('graphics.motionBlur', base.motionBlur) && !settings.on('accessibility.reduceMotion'),
      }
    }
    const { grade } = render.style
    const plain = { bloom: grade.bloom.strength, grain: grade.grain, exposure: grade.exposure }
    const look = () => {
      const g = render.style.grade
      g.bloom.strength = settings.on('graphics.bloom') ? plain.bloom : 0
      g.grain = settings.on('graphics.filmGrain') ? plain.grain : 0
      g.exposure = plain.exposure * 2 ** settings.num('graphics.brightness')
      render.setStyle(render.style)
    }
    // Several settings change at once when a preset is picked, and rebuilding the pipeline for each would stutter.
    let waiting = false
    let was = JSON.stringify(render.quality)
    const later = () => {
      if (waiting) return
      waiting = true
      queueMicrotask(() => {
        waiting = false
        const q = quality()
        const now = JSON.stringify(q)
        if (now !== was) render.setQuality(q)
        was = now
        look()
      })
    }
    offs.push(
      game.events.on('settings:change', ({ id }) => {
        if (id.startsWith('graphics.') || id === 'accessibility.reduceMotion') later()
      }),
    )
    later()
  }

  const watch = (id: string, fn: () => void) => offs.push(settings.watch(id, fn))
  watch('camera.fov', () => void (comfort.fov = settings.num('camera.fov')))
  watch('camera.distance', () => void (comfort.distance = settings.num('camera.distance')))
  watch('camera.shake', () => void (comfort.shake = settings.num('camera.shake')))
  watch('camera.follow', () => void (comfort.follow = settings.num('camera.follow')))
  watch('camera.shoulder', () => void (comfort.shoulder = settings.text('camera.shoulder')))
  watch('accessibility.reduceMotion', () => void (comfort.motion = settings.on('accessibility.reduceMotion') ? 0 : 1))

  watch('gameplay.aimAssist', () => {
    assist.strength = settings.num('gameplay.aimAssist') * 2
    castAssist.snap = 7 * settings.num('gameplay.aimAssist')
  })
  watch('gameplay.autoLockOn', () => void (assist.autoLock = settings.on('gameplay.autoLockOn')))
  watch('accessibility.toggleGuard', () => void (assist.toggleGuard = settings.text('accessibility.toggleGuard') === 'toggle'))
  if (game.maybe('magic')) {
    watch('gameplay.spellKeys', () => {
      const keys = settings.text('gameplay.spellKeys')
      castAssist.numbersCast = keys !== 'choose'
      castAssist.aimFirst = keys === 'aim'
    })
    watch('accessibility.toggleCast', () => void (castAssist.toggleHold = settings.text('accessibility.toggleCast') === 'toggle'))
  }
  if (render) watch('accessibility.reduceFlashes', () => void (render.fx.flashes = !settings.on('accessibility.reduceFlashes')))

  const rpg = game.maybe('rpg')
  if (rpg) {
    watch('gameplay.difficulty', () => rpg.difficulty.set(LEVELS[settings.text('gameplay.difficulty')] ?? 'normal'))
    const ai = game.maybe('ai')
    // One word for how hard the game is, spread over everything that makes a fight hard.
    const press = () => {
      if (!ai) return
      const { aggression } = rpg.difficulty.now
      Object.assign(ai.difficulty, {
        aggression,
        reaction: 1 / Math.sqrt(aggression),
        accuracy: Math.min(1.15, aggression ** 0.35),
        skill: Math.sqrt(aggression),
        // Compared to the usual number who attack at once, which combat.crowd sets.
        attackers: aggression > 1.35 ? 1.5 : aggression < 0.75 ? 0.5 : 1,
      })
    }
    offs.push(game.events.on('rpg:difficulty', press))
    press()
  }
  return () => {
    for (const off of offs) off()
  }
}
