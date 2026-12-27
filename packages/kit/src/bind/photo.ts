import type { Game } from '@gf/core'
import { PhotoRig } from '@gf/movement'
import type { GradeProfile } from '@gf/render'

const FILMS: Record<string, Partial<GradeProfile>> = {
  none: {},
  faded: { contrast: 0.86, saturation: 0.72, temperature: 0.12, vignette: 0.32, grain: 0.05 },
  silver: { contrast: 1.18, saturation: 0, grain: 0.09, vignette: 0.4 },
  dusk: { contrast: 1.08, saturation: 1.12, temperature: 0.35, vignette: 0.36 },
}
const PLAIN = { roll: 0, exposure: 0, film: 'none' }

/** Photo mode: a camera to fly around the frozen moment, a few looks, and a picture to keep. */
export function bindPhoto(game: Game): () => void {
  const camera = game.maybe('camera')
  const render = game.maybe('render')
  if (!camera || !render) return () => {}
  const ui = game.service('ui')
  const { photo } = ui.menus
  let rig: PhotoRig | null = null
  let giveBack: (() => void) | null = null
  let before: { grade: GradeProfile; exposure: number; hour: number } | null = null
  let chosen = { ...PLAIN }

  const story = () => game.maybe('story')
  const show = () => {
    if (!rig) return
    photo.settings.value = [
      { id: 'fov', label: 'photo.fov', kind: 'range', value: Math.round(rig.fov), min: 12, max: 100, step: 1 },
      { id: 'roll', label: 'photo.roll', kind: 'range', value: Math.round(chosen.roll), min: -90, max: 90, step: 1 },
      { id: 'exposure', label: 'photo.exposure', kind: 'range', value: chosen.exposure, min: -2, max: 2, step: 0.1 },
      ...(story()
        ? [
            {
              id: 'hour',
              label: 'photo.hour',
              kind: 'range' as const,
              value: Math.round(story()!.clock.hour * 4) / 4,
              min: 0,
              max: 23.75,
              step: 0.25,
            },
          ]
        : []),
      { id: 'film', label: 'photo.filter', kind: 'choice', value: chosen.film, options: Object.keys(FILMS) },
    ]
  }
  const develop = () => {
    if (!before) return
    render.setStyle({ ...render.style, grade: { ...before.grade, ...FILMS[chosen.film] } })
    render.environment.exposureBias = before.exposure + chosen.exposure
  }
  const open = () => {
    const { clock } = story() ?? {}
    before = { grade: { ...render.style.grade }, exposure: render.environment.exposureBias, hour: clock?.hour ?? 0 }
    chosen = { ...PLAIN }
    rig = new PhotoRig({ range: 40, solid: true })
    rig.fov = render.view.fov
    giveBack = camera.push(rig, { seconds: 0 })
    show()
  }
  const close = () => {
    giveBack?.()
    giveBack = null
    rig = null
    chosen = { ...PLAIN }
    develop()
    const clock = story()?.clock
    if (before && clock && clock.hour !== before.hour) clock.set(clock.day, before.hour)
    before = null
  }
  Object.assign(photo.actions, {
    set(id: string, value: number | string | boolean) {
      if (!rig) return
      if (id === 'fov') rig.fov = Number(value)
      else if (id === 'roll') rig.roll = chosen.roll = Number(value)
      else if (id === 'exposure') chosen.exposure = Number(value)
      else if (id === 'film') chosen.film = String(value)
      else if (id === 'hour') story()?.clock.set(story()!.clock.day, Number(value))
      develop()
      show()
    },
    reset() {
      if (!rig || !before) return
      chosen = { ...PLAIN }
      rig.roll = 0
      story()?.clock.set(story()!.clock.day, before.hour)
      develop()
      show()
    },
    capture() {
      // Read the picture right after it's drawn: a WebGPU canvas is empty at any other time.
      const off = game.system('render', Number.MAX_SAFE_INTEGER, 'kit:photo', () => {
        off()
        render.canvas.toBlob((blob) => blob && save(blob, `${game.id}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`))
      })
    },
  })
  const offs = [
    game.events.on('ui:open', ({ screen }) => {
      if (screen === 'photo' && !rig) open()
    }),
    game.events.on('ui:close', ({ screen }) => {
      if (screen === 'photo') close()
    }),
  ]
  return () => {
    for (const off of offs) off()
  }
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
