import { tunablesFromQuery } from '@gf/core'
import type { QualityName } from '@gf/render'
import type { GameDef } from './define.ts'
import { Kit } from './kit.ts'
import { kitStrings } from './strings.ts'

/** What tools and bots use to drive the page. See `pnpm shot` and `pnpm playtest`. */
interface Handle {
  ready: Promise<void>
  game: Kit['game'] | null
  kit: Kit | null
  error: unknown
  playtest(): Promise<typeof import('./playtest.ts')>
}

/**
 * Start a game on this page. `index.html` needs a canvas with the id `view`
 * and an element with the id `ui` for the interface.
 *
 *   import { play } from '@gf/kit'
 *   import game from './game.ts'
 *   play(game)
 *
 * In the address, `?play=1` skips the title screen, `?from=the-warden` begins
 * at that part of the story, `?quality=low` picks a quality level, `?tune=group.key:value` changes a tunable, and `?shot=1` lets
 * a tool decide when time passes. The backquote key opens the tuning panel, a
 * console, and an inspector: always under `pnpm dev`, and with `?dev` in a
 * built game.
 */
export function play(def: GameDef): Promise<Kit | null> {
  const query = new URLSearchParams(location.search)
  const stepped = query.has('shot')
  tunablesFromQuery(location.search)
  const handle: Handle = { ready: Promise.resolve(), game: null, kit: null, error: null, playtest: () => import('./playtest.ts') }
  ;(window as unknown as { __gf: Handle }).__gf = handle

  const run = async (): Promise<Kit | null> => {
    try {
      if (!(await hasGpu())) {
        explain(kitStrings['error.gpu.title'] as string, kitStrings['error.gpu.text'] as string)
        handle.error = new Error('WebGPU is not available')
        return null
      }
      const canvas = document.getElementById('view')
      const root = document.getElementById('ui')
      if (!(canvas instanceof HTMLCanvasElement) || !root)
        throw new Error('index.html needs <canvas id="view"> and <div id="ui">. Copy them from the starter game.')
      const quality = (query.get('quality') as QualityName | null) ?? undefined
      const env = (import.meta as ImportMeta & { env?: { DEV?: boolean } }).env
      const dev = query.has('dev') || !!env?.DEV
      const kit = await Kit.create(def, { canvas, root, quality, dev, instant: stepped }, { quality, forget: stepped })
      handle.kit = kit
      handle.game = kit.game
      kit.game.service('ui').pointer = kit.game.attachInput(canvas)
      if (!stepped) kit.game.start()
      const from = query.get('from') ?? undefined
      if (from !== undefined || query.has('play')) await kit.newGame(from)
      else await kit.toTitle()
      return kit
    } catch (e) {
      console.error(e)
      handle.error = e
      explain(kitStrings['error.crash.title'] as string, e instanceof Error ? e.message : String(e))
      return null
    }
  }
  const started = run()
  handle.ready = started.then(() => {})
  return started
}

async function hasGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
  return !!gpu && !!(await gpu.requestAdapter())
}

/** Plain HTML, because whatever draws the menus may be the very thing that failed. */
function explain(title: string, text: string) {
  const box = document.createElement('div')
  box.setAttribute('role', 'alert')
  box.style.cssText =
    'position:fixed;inset:0;display:grid;place-content:center;gap:12px;padding:32px;background:#101216;color:#eceef2;font:16px/1.55 system-ui,sans-serif;z-index:10'
  const h = document.createElement('h1')
  h.style.cssText = 'margin:0;font-size:24px;font-weight:600'
  h.textContent = title
  const p = document.createElement('p')
  p.style.cssText = 'margin:0;max-width:60ch'
  p.textContent = text
  box.append(h, p)
  document.body.append(box)
}
