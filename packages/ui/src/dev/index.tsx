import { changedTunables, resetTunables, setTunable, type TuneValue, tunableGroups } from '@gf/core'
import { signal } from '@preact/signals'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useFrame, useUi } from '../context.tsx'
import { sheet } from '../sheet.ts'
import { addDevCommands, brief, complete, rangeFor, runCommand } from './commands.ts'

// These tools are for the people making the game. They keep one plain look in
// every theme, use pixels instead of layout units, and aren't translated.
sheet(
  'dev',
  `
  .dev { position: absolute; z-index: 50; inset: 0 0 0 auto; width: min(460px, 100%); display: grid; grid-template-rows: auto minmax(0, 1fr); pointer-events: auto; direction: ltr; color: #e4e7ea; background: rgb(17 19 22 / 0.95); border-left: 1px solid #353b42; font: 400 13px/1.45 ui-sans-serif, system-ui, sans-serif; letter-spacing: 0; text-transform: none; text-shadow: none; user-select: text; -webkit-user-select: text; }
  .dev [role="tablist"] { display: flex; align-items: center; border-bottom: 1px solid #353b42; }
  .dev [role="tablist"] button { padding: 10px 14px; color: #a3abb4; }
  .dev [role="tablist"] button[aria-selected="true"] { color: #fff; box-shadow: inset 0 -2px #6cb6ff; }
  .dev [role="tablist"] button:last-child { margin-left: auto; }
  .dev button:focus-visible, .dev input:focus-visible { outline: 2px solid #6cb6ff; outline-offset: -2px; }
  .dev-pane { min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
  .dev-body { overflow: auto; padding: 4px 14px 14px; scrollbar-width: thin; scrollbar-color: #4a525b transparent; }
  .dev-bar { display: flex; gap: 8px; align-items: center; padding: 10px 14px; border-block: 1px solid #353b42; }
  .dev-bar:first-child { border-top: 0; }
  .dev-bar button { padding: 4px 10px; background: #2a3037; color: #fff; border-radius: 3px; }
  .dev-bar button:hover { background: #3a424b; }
  .dev input[type="text"], .dev input[type="number"] { min-width: 0; padding: 4px 8px; background: #0b0d0f; border: 1px solid #353b42; border-radius: 3px; color: #fff; font: inherit; }
  .dev input[type="number"] { width: 82px; font-variant-numeric: tabular-nums; }
  .dev input[type="range"] { width: 100%; min-width: 0; accent-color: #6cb6ff; }
  .dev h3 { margin: 14px 0 4px; font: 600 13px/1.4 ui-monospace, monospace; color: #8fc7ff; }
  .dev-row { display: grid; grid-template-columns: 132px minmax(0, 1fr) 82px 22px; gap: 10px; align-items: center; min-height: 28px; }
  .dev-row > span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dev-row[data-changed] > span:first-child { color: #ffd479; }
  .dev-row button { text-align: center; color: #ffd479; }
  .dev-log { white-space: pre-wrap; overflow-wrap: anywhere; font: 12px/1.5 ui-monospace, monospace; }
  .dev-log b { display: block; margin-top: 8px; color: #8fc7ff; font-weight: 400; }
  .dev-log [data-bad] { color: #ff9b8f; }
  .dev-line { flex: 1; font-family: ui-monospace, monospace !important; }
  .dev-hint { color: #a3abb4; }
  .dev-list button { display: block; width: 100%; padding: 4px 6px; margin-inline: -6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dev-list button:hover, .dev-list button[aria-current="true"] { background: #2a3037; }
  .dev-list b { display: inline-block; min-width: 44px; color: #8fc7ff; font-weight: 400; font-variant-numeric: tabular-nums; }
  .dev-field { display: grid; grid-template-columns: 132px minmax(0, 1fr); gap: 10px; min-height: 26px; align-items: center; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .dev-field > span:first-child { color: #a3abb4; }
  .dev-time { display: grid; grid-template-columns: 60px minmax(0, 1fr); gap: 10px; align-items: center; min-height: 24px; font-variant-numeric: tabular-nums; }
  .dev-time i { position: relative; font-style: normal; }
  .dev-time i::before { content: ''; position: absolute; inset: 0; width: calc(var(--p) * 100%); background: rgb(108 182 255 / 0.28); }
`,
)

type Tab = 'tune' | 'console' | 'world' | 'time'
const tab = signal<Tab>('tune')
const open = signal(false)

export function DevLayer() {
  const ui = useUi()
  const root = useRef<HTMLElement>(null)
  const drop = useRef<(() => void) | null>(null)
  /** Give the panel the keyboard, or hand it back to the game while the panel stays up. */
  const take = (on: boolean) => {
    if (on === !!drop.current) return
    if (on) {
      drop.current = ui.game.input.pushContext('none')
      ui.pointer.unlockPointer()
    } else {
      drop.current?.()
      drop.current = null
    }
  }
  useEffect(() => {
    // Loaded only when someone asks for one, so a shipped game carries a single theme.
    addDevCommands(ui, {
      folio: () => import('../theme/folio.ts').then((m) => m.folio),
      strike: () => import('../theme/strike.ts').then((m) => m.strike),
      broadside: () => import('../theme/broadside.ts').then((m) => m.broadside),
      meridian: () => import('../theme/meridian.ts').then((m) => m.meridian),
    })
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Backquote' || e.ctrlKey || e.metaKey || e.altKey) return
      e.preventDefault()
      open.value = !open.value
      take(open.value)
    }
    const press = (e: PointerEvent) => {
      if (open.peek()) take(!!root.current?.contains(e.target as Node))
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', press, true)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('pointerdown', press, true)
      take(false)
    }
  }, [])
  if (!open.value) return null
  const names: Record<Tab, string> = { tune: 'Tuning', console: 'Console', world: 'World', time: 'Time' }
  return (
    <aside class="dev" ref={root} aria-label="Developer tools">
      <div role="tablist">
        {(Object.keys(names) as Tab[]).map((id) => (
          <button type="button" role="tab" key={id} aria-selected={tab.value === id} onClick={() => (tab.value = id)}>
            {names[id]}
          </button>
        ))}
        <button
          type="button"
          aria-label="Close developer tools"
          onClick={() => {
            open.value = false
            take(false)
          }}
        >
          Close (`)
        </button>
      </div>
      {tab.value === 'tune' ? <Tuning /> : tab.value === 'console' ? <Console /> : tab.value === 'world' ? <Entities /> : <Systems />}
    </aside>
  )
}

/** Redraw a few times a second, for values that the game changes by itself. */
function useTicking(every: number) {
  const [, set] = useState(0)
  const left = useRef(every)
  useFrame((dt) => {
    left.current -= dt
    if (left.current > 0) return
    left.current = every
    set((n) => n + 1)
  })
  return () => set((n) => n + 1)
}

const copy = (text: string) =>
  navigator.clipboard?.writeText(text).catch(() => console.warn('The browser blocked the clipboard. Here it is instead:\n', text))

function Tuning() {
  const redraw = useTicking(0.5)
  const [find, setFind] = useState('')
  const [said, say] = useState('')
  const changes = changedTunables()
  const count = Object.values(changes).reduce((n, g) => n + Object.keys(g).length, 0)
  const groups = [...tunableGroups()]
    .map(([path, e]) => ({ path, e, keys: Object.keys(e.live).filter((k) => `${path}.${k}`.toLowerCase().includes(find.toLowerCase())) }))
    .filter((g) => g.keys.length)
    .sort((a, b) => a.path.localeCompare(b.path))
  const set = (path: string, v: TuneValue) => {
    setTunable(path, v)
    redraw()
  }
  const link = () => {
    const url = new URL(location.href)
    const spec = Object.entries(changes).flatMap(([g, vs]) => Object.entries(vs).map(([k, v]) => `${g}.${k}:${v}`))
    url.searchParams.set('tune', spec.join(','))
    return url.href
  }
  return (
    <div class="dev-pane">
      <div class="dev-bar">
        <input
          type="text"
          class="dev-line"
          placeholder="Search"
          aria-label="Search tunables"
          value={find}
          onInput={(e) => setFind(e.currentTarget.value)}
        />
      </div>
      <div class="dev-body">
        {groups.length === 0 && (
          <p class="dev-hint">{find ? 'Nothing matches.' : 'Nothing is tunable yet. Values made with tune() show up here.'}</p>
        )}
        {groups.map(({ path, e, keys }) => (
          <section key={path}>
            <h3>{path}</h3>
            {keys.map((k) => {
              const v = e.live[k]
              const d = e.defaults[k]
              const full = `${path}.${k}`
              const r = typeof d === 'number' ? rangeFor(d, v as number) : null
              return (
                <div class="dev-row" key={k} data-changed={v !== d ? '' : undefined}>
                  <span title={full}>{k}</span>
                  {r ? (
                    <>
                      <input
                        type="range"
                        aria-label={full}
                        min={r.min}
                        max={r.max}
                        step={r.step}
                        value={v as number}
                        onInput={(ev) => set(full, Number(ev.currentTarget.value))}
                      />
                      <input
                        type="number"
                        aria-label={`${full} value`}
                        step={r.step}
                        value={v as number}
                        onChange={(ev) => !Number.isNaN(ev.currentTarget.valueAsNumber) && set(full, ev.currentTarget.valueAsNumber)}
                      />
                    </>
                  ) : typeof d === 'boolean' ? (
                    <input
                      type="checkbox"
                      aria-label={full}
                      checked={v as boolean}
                      style="grid-column:2/4;justify-self:start"
                      onChange={(ev) => set(full, ev.currentTarget.checked)}
                    />
                  ) : (
                    <input
                      type="text"
                      aria-label={full}
                      value={v as string}
                      style="grid-column:2/4"
                      onChange={(ev) => set(full, ev.currentTarget.value)}
                    />
                  )}
                  {v !== d && (
                    <button type="button" aria-label={`Reset ${full}`} title={`Back to ${d}`} onClick={() => set(full, d)}>
                      ↺
                    </button>
                  )}
                </div>
              )
            })}
          </section>
        ))}
      </div>
      <div class="dev-bar">
        <span class="dev-hint grow">{said || (count === 1 ? '1 change' : `${count} changes`)}</span>
        {count > 0 && (
          <>
            <button
              type="button"
              onClick={() => {
                copy(JSON.stringify(changes, null, 2))
                say('Preset copied')
              }}
            >
              Copy preset
            </button>
            <button
              type="button"
              onClick={() => {
                copy(link())
                say('Link copied')
              }}
            >
              Copy link
            </button>
            <button
              type="button"
              onClick={() => {
                resetTunables()
                say('')
                redraw()
              }}
            >
              Reset all
            </button>
          </>
        )}
      </div>
    </div>
  )
}

const log = signal<{ line: string; text: string; ok: boolean }[]>([])
const history: string[] = []

function Console() {
  const ui = useUi()
  const [line, setLine] = useState('')
  const at = useRef(history.length)
  const field = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => field.current?.focus(), [])
  // Scrolls when lines are added
  useEffect(() => {
    if (body.current) body.current.scrollTop = body.current.scrollHeight
  }, [log.value])
  const offers = useMemo(() => (line.trim() ? complete(ui, line).slice(0, 6) : []), [line, ui])
  const submit = async () => {
    const text = line.trim()
    if (!text) return
    setLine('')
    if (history[history.length - 1] !== text) history.push(text)
    at.current = history.length
    if (text === 'clear') {
      log.value = []
      return
    }
    const out = await runCommand(ui, text)
    log.value = [...log.peek().slice(-199), { line: text, ...out }]
  }
  return (
    <div class="dev-pane">
      <div />
      <div class="dev-body dev-log" ref={body} role="log">
        {log.value.length === 0 && (
          <span class="dev-hint">Type help to see the commands. Tab completes, and the arrow keys bring back earlier lines.</span>
        )}
        {log.value.map((l, i) => (
          // Lines are only ever added
          <div key={i}>
            <b>{l.line}</b>
            <span data-bad={l.ok ? undefined : ''}>{l.text}</span>
          </div>
        ))}
      </div>
      <div class="dev-bar">
        <input
          type="text"
          ref={field}
          class="dev-line"
          aria-label="Command"
          autocomplete="off"
          spellcheck={false}
          value={line}
          onInput={(e) => setLine(e.currentTarget.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') submit()
            else if (e.key === 'Tab') {
              e.preventDefault()
              if (offers[0]) setLine([...line.split(/\s+/).slice(0, -1), offers[0]].join(' ') + (line.includes(' ') ? '' : ' '))
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              at.current = Math.max(0, Math.min(history.length, at.current + (e.key === 'ArrowUp' ? -1 : 1)))
              setLine(history[at.current] ?? '')
            }
          }}
        />
        <span class="dev-hint" style="max-width:45%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">
          {offers.join('  ')}
        </span>
      </div>
    </div>
  )
}

function Entities() {
  const { game } = useUi()
  const redraw = useTicking(0.25)
  const [find, setFind] = useState('')
  const [chosen, choose] = useState<number | null>(null)
  const { world } = game
  const want = find
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean)
  const all = world.all().map((e) => ({ e: Number(e), parts: Object.keys(world.inspect(e)) }))
  const list = all.filter((x) => want.every((w) => String(x.e) === w || x.parts.some((p) => p.toLowerCase().includes(w))))
  const now = chosen !== null && world.exists(chosen as never) ? world.inspect(chosen as never) : null
  return (
    <div class="dev-pane">
      <div class="dev-bar">
        <input
          type="text"
          class="dev-line"
          placeholder="Component names, or an entity number"
          aria-label="Filter entities"
          value={find}
          onInput={(e) => setFind(e.currentTarget.value)}
        />
        <span class="dev-hint">
          {list.length} of {all.length}
        </span>
      </div>
      <div class="dev-body">
        {now && (
          <section>
            <h3>Entity {chosen}</h3>
            {Object.entries(now).map(([name, value]) => (
              <div key={name}>
                <h3 style="color:#e4e7ea">{name}</h3>
                {Object.entries(value).map(([k, v]) => (
                  <div class="dev-field" key={k}>
                    <span>{k}</span>
                    {typeof v === 'number' ? (
                      <input
                        type="number"
                        aria-label={`${name}.${k}`}
                        step="any"
                        // Leave the field alone while someone is typing in it.
                        {...(document.activeElement?.getAttribute('aria-label') === `${name}.${k}`
                          ? {}
                          : { value: Number(v.toPrecision(6)) })}
                        onChange={(ev) => {
                          if (!Number.isNaN(ev.currentTarget.valueAsNumber))
                            (value as Record<string, unknown>)[k] = ev.currentTarget.valueAsNumber
                          redraw()
                        }}
                      />
                    ) : typeof v === 'boolean' ? (
                      <input
                        type="checkbox"
                        aria-label={`${name}.${k}`}
                        checked={v}
                        style="justify-self:start"
                        onChange={(ev) => {
                          ;(value as Record<string, unknown>)[k] = ev.currentTarget.checked
                          redraw()
                        }}
                      />
                    ) : (
                      <span>{brief(v)}</span>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </section>
        )}
        <div class="dev-list">
          {all.length === 0 && <p class="dev-hint">The world is empty.</p>}
          {list.slice(0, 150).map((x) => (
            <button
              type="button"
              key={x.e}
              aria-current={x.e === chosen ? 'true' : undefined}
              onClick={() => choose(x.e === chosen ? null : x.e)}
            >
              <b>{x.e}</b> {x.parts.join(', ')}
            </button>
          ))}
          {list.length > 150 && <p class="dev-hint">Showing the first 150. Filter to see the rest.</p>}
        </div>
      </div>
      <div />
    </div>
  )
}

function Systems() {
  const { game } = useUi()
  const frames = useRef<number[]>([])
  useFrame((dt) => {
    frames.current.push(dt)
    if (frames.current.length > 120) frames.current.shift()
  })
  useTicking(0.25)
  const list = game.profile().filter((s) => s.ms > 0.005)
  const top = list[0]?.ms ?? 1
  const f = [...frames.current].sort((a, b) => a - b)
  const mean = f.reduce((a, b) => a + b, 0) / Math.max(1, f.length)
  const slow = f[Math.floor(f.length * 0.95)] ?? 0
  return (
    <div class="dev-pane">
      <div class="dev-bar">
        <span>{mean > 0 ? Math.round(1 / mean) : 0} fps</span>
        <span class="dev-hint">
          {(mean * 1000).toFixed(1)} ms on average, {(slow * 1000).toFixed(1)} ms for the slowest twentieth. Systems take{' '}
          {list.reduce((a, s) => a + s.ms, 0).toFixed(1)} ms.
        </span>
      </div>
      <div class="dev-body">
        {list.map((s) => (
          <div class="dev-time" key={`${s.phase}/${s.name}`}>
            <span>{s.ms.toFixed(2)} ms</span>
            <i style={`--p:${(s.ms / top).toFixed(3)}`}>
              {s.phase} / {s.name}
            </i>
          </div>
        ))}
      </div>
      <div />
    </div>
  )
}
