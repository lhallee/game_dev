import { Game, MemoryStorage, tunablesFromQuery } from '@gf/core'
import { type QualityName, renderModule, type StyleName } from '@gf/render'
import { Matrix4, Vector3 } from 'three'
import type { Demo, DemoContext } from './demo.ts'
import { showIndex } from './index-page.ts'

const demos = import.meta.glob<{ default: Demo }>('./demos/*.ts')
const nameOf = (path: string) => path.slice('./demos/'.length, -'.ts'.length)
const params = new URLSearchParams(location.search)
const wanted = params.get('demo')

declare global {
  interface Window {
    /** Automation hook used by `pnpm shot` and playtests. */
    __gf: { ready: Promise<void>; game?: Game; error?: string; demos: string[]; shotAt?: number }
  }
}

window.__gf = { ready: Promise.resolve(), demos: Object.keys(demos).map(nameOf) }

if (!wanted) {
  window.__gf.ready = showIndex(document.getElementById('ui') as HTMLElement, demos)
} else {
  window.__gf.ready = run(wanted).catch((err) => {
    console.error(err)
    window.__gf.error = String(err?.stack ?? err)
    throw err
  })
}

/** The folder of the whole factory, from the Vite config. */
declare const __FACTORY__: string

/**
 * Loads a game's own definitions, so that any page can show them:
 * `?demo=model-sheet&of=props&only=lantern&with=games/my-game/src/props.ts`.
 */
async function bring(files: string[]) {
  const out: Record<string, unknown> = {}
  for (const file of files)
    for (const [name, value] of Object.entries(await import(/* @vite-ignore */ `/@fs${__FACTORY__}/${file}`))) {
      // Several files may each bring a list of `spells`.
      const had = out[name]
      out[name] = Array.isArray(had) && Array.isArray(value) ? [...had, ...value] : value
    }
  return out
}

async function run(name: string) {
  const load = demos[`./demos/${name}.ts`]
  if (!load) throw new Error(`No demo named "${name}"`)
  // Before the page, since some read what there is as soon as they load.
  const brought = await bring(params.get('with')?.split(',').filter(Boolean) ?? [])
  const { default: d } = await load()
  document.title = d.title
  tunablesFromQuery(location.search)
  const canvas = document.getElementById('view') as HTMLCanvasElement
  const game = new Game({ id: 'gallery', storage: new MemoryStorage() })
  await game.use(
    renderModule({
      canvas,
      quality: (params.get('quality') as QualityName) ?? 'high',
      style: (params.get('style') as StyleName) ?? 'painterly',
      ...d.render,
    }),
  )
  const render = game.service('render')
  const target = new Vector3()
  const m = new Matrix4()
  const up = new Vector3(0, 1, 0)
  const ctx: DemoContext = {
    game,
    render,
    target,
    brought,
    look(from, at, fov) {
      render.view.position.set(...from)
      target.set(...at)
      render.view.quaternion.setFromRotationMatrix(m.lookAt(render.view.position, target, up))
      if (fov) render.view.fov = fov
    },
  }
  await d.setup(ctx)
  window.__gf.game = game
  window.__gf.shotAt = d.shotAt ?? 1
  if (!params.has('shot')) {
    orbit(ctx, canvas)
    game.start()
  }
}

/** Drag to orbit and scroll to zoom, for looking around by hand. */
function orbit({ render, target, game }: DemoContext, canvas: HTMLCanvasElement) {
  const offset = render.view.position.clone().sub(target)
  let yaw = Math.atan2(offset.x, offset.z)
  let pitch = Math.asin(offset.y / offset.length())
  let dist = offset.length()
  let touched = false
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons !== 1) return
    touched = true
    yaw -= e.movementX * 0.005
    pitch = Math.max(-1.4, Math.min(1.5, pitch + e.movementY * 0.005))
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      touched = true
      dist *= Math.exp(e.deltaY * 0.001)
    },
    { passive: true },
  )
  const m = new Matrix4()
  const up = new Vector3(0, 1, 0)
  game.system('update', 999, 'gallery:orbit', () => {
    if (!touched) return
    render.view.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(dist)
      .add(target)
    render.view.quaternion.setFromRotationMatrix(m.lookAt(render.view.position, target, up))
  })
}
