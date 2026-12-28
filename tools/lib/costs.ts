/** What a stretch of play cost, as `watch` measured it. All times are in milliseconds. */
export interface Costs {
  frames: number
  median: number
  /** One frame in a hundred takes longer than this. */
  slow: number
  longest: number
  systems: { phase: string; name: string; ms: number; longest: number }[]
  /** The longest frames in the order they came, and what they spent the time on. */
  worst: { at: number; ms: number; what: string }[]
}

/**
 * Time every frame of a game and every system in it, until the function it
 * returns is called. After `most` frames the game refuses to go on, which ends
 * a bot's play early. Runs in the page too, so it can't use anything from
 * outside.
 */
export function watch(game: any, most: number): () => Costs {
  interface Row {
    phase: string
    name: string
    sum: number
    now: number
    longest: number
  }
  const rows = new Map<object, Row>()
  const frames: number[] = []
  const worst: { at: number; ms: number; what: string }[] = []
  const phaseOf = (s: object) => Object.keys(game.systems).find((p) => game.systems[p].includes(s)) ?? ''
  // These hide the methods of the class until they're deleted again.
  const { step, tick } = game
  game.step = (s: { name: string }, dt: number) => {
    let row = rows.get(s)
    if (!row) {
      row = { phase: phaseOf(s), name: s.name, sum: 0, now: 0, longest: 0 }
      rows.set(s, row)
    }
    const t = performance.now()
    step.call(game, s, dt)
    row.now += performance.now() - t
  }
  game.tick = (dt: number, o?: object) => {
    if (frames.length >= most) throw new Error('Measured enough')
    const t = performance.now()
    tick.call(game, dt, o)
    const ms = performance.now() - t
    frames.push(ms)
    if (worst.length < 8 || ms > worst[7].ms) {
      const top = [...rows.values()].sort((a, b) => b.now - a.now).slice(0, 3)
      worst.push({ at: game.time.elapsed, ms, what: top.map((r) => `${r.name} ${r.now.toFixed(1)}`).join(', ') })
      worst.sort((a, b) => b.ms - a.ms).splice(8)
    }
    for (const r of rows.values()) {
      r.sum += r.now
      r.longest = Math.max(r.longest, r.now)
      r.now = 0
    }
  }
  return () => {
    delete game.step
    delete game.tick
    const n = Math.max(1, frames.length)
    frames.sort((a, b) => a - b)
    return {
      frames: frames.length,
      median: frames[n >> 1] ?? 0,
      slow: frames[Math.floor(n * 0.99)] ?? 0,
      longest: frames[frames.length - 1] ?? 0,
      systems: [...rows.values()]
        .map((r) => ({ phase: r.phase, name: r.name, ms: r.sum / n, longest: r.longest }))
        .sort((a, b) => b.ms - a.ms),
      worst: worst.sort((a, b) => a.at - b.at),
    }
  }
}

interface Frame {
  functionName: string
  url: string
  lineNumber: number
}
/** From the sampling profiler of the heap: bytes made by each function, along every path that led to it. */
export interface HeapNode {
  callFrame: Frame
  selfSize: number
  children: HeapNode[]
}
/** From the CPU profiler: a call tree, and which node was running at each sample. */
export interface CpuProfile {
  nodes: { id: number; callFrame: Frame; children?: number[] }[]
  samples: number[]
  timeDeltas: number[]
}

/** One function of ours, with everything that libraries and the language did on its behalf. */
export interface Share {
  name: string
  file: string
  amount: number
  /** What it called, if that was most of it. */
  through: string
}

/** Code in this repository, as opposed to libraries, the language, and the tool itself. */
const own = (f: Frame) => /\/(packages|games|apps)\/|^https?:\/\/[^/]+\/src\//.test(f.url) && !f.url.includes('node_modules')

function place(f: Frame, game: string): string {
  // The line is that of the copy that the page got, which is in node_modules/.vite/deps.
  if (!own(f)) return f.url ? `${f.url.replace(/[?#].*$/, '').replace(/^.*\//, '')}:${f.lineNumber + 1}` : 'the browser'
  const path = f.url
    .replace(/[?#].*$/, '')
    .replace(/^https?:\/\/[^/]+\/src\//, `games/${game}/src/`)
    .replace(/^.*?\/((packages|games|apps)\/)/, '$1')
  // A page gets its code translated, which moves the lines.
  return f.url.startsWith('http') ? path : `${path}:${f.lineNumber + 1}`
}

class Shares {
  private readonly by = new Map<string, { share: Share; through: Map<string, number> }>()
  total = 0
  private readonly game: string
  private readonly inside: string | undefined
  constructor(game: string, inside?: string) {
    this.game = game
    this.inside = inside
  }
  add(path: readonly Frame[], amount: number) {
    this.total += amount
    let i = path.length - 1
    if (this.inside === undefined) while (i >= 0 && !own(path[i])) i--
    else if (!path.some((f) => f.functionName === this.inside)) return
    if (i < 0) return
    const f = path[i]
    const file = place(f, this.game)
    const name = f.functionName || '(unnamed)'
    let row = this.by.get(name + file)
    if (!row) this.by.set(name + file, (row = { share: { name, file, amount: 0, through: '' }, through: new Map() }))
    row.share.amount += amount
    const last = path[path.length - 1]
    if (last !== f) row.through.set(last.functionName, (row.through.get(last.functionName) ?? 0) + amount)
  }
  list(per: number): Share[] {
    return [...this.by.values()]
      .map(({ share, through }) => ({
        ...share,
        amount: share.amount / per,
        through: [...through]
          .sort((a, b) => b[1] - a[1])
          .filter(([name, n]) => name && n > share.amount * 0.15)
          .slice(0, 3)
          .map(([name, n]) => `${name} ${(n / per).toFixed(1)}`)
          .join(', '),
      }))
      .sort((a, b) => b.amount - a.amount)
  }
}

/**
 * Kilobytes of garbage a frame, by function of ours. With the name of a
 * function, only what came about `inside` it, and by every function there,
 * those of libraries too.
 */
export function garbage(head: HeapNode, frames: number, game: string, inside?: string): { total: number; functions: Share[] } {
  const shares = new Shares(game, inside)
  const walk = (n: HeapNode, path: Frame[]) => {
    const here = [...path, n.callFrame]
    if (n.selfSize > 0) shares.add(here, n.selfSize / 1024)
    for (const k of n.children) walk(k, here)
  }
  walk(head, [])
  return { total: shares.total / frames, functions: shares.list(frames) }
}

/** Milliseconds a frame, by function, like `garbage`. */
export function effort(profile: CpuProfile, frames: number, game: string, inside?: string): Share[] {
  const shares = new Shares(game, inside)
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
  const parent = new Map<number, number>()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const spent = new Map<number, number>()
  profile.samples.forEach((id, i) => void spent.set(id, (spent.get(id) ?? 0) + profile.timeDeltas[i] / 1000))
  for (const [id, ms] of spent) {
    const path: Frame[] = []
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at))
      path.unshift((nodes.get(at) as { callFrame: Frame }).callFrame)
    shares.add(path, ms)
  }
  return shares.list(frames)
}

/** A table of functions, largest first. */
export function formatShares(list: readonly Share[], most: number): string {
  return list
    .slice(0, most)
    .map(
      (s) => `${s.amount.toFixed(s.amount < 1 ? 2 : 1).padStart(8)}  ${s.name.padEnd(24)} ${s.file}${s.through ? `  (${s.through})` : ''}`,
    )
    .join('\n')
}

export function formatSystems(c: Costs, most: number): string {
  return c.systems
    .slice(0, most)
    .map((s) => `${s.ms.toFixed(2).padStart(8)} ${s.longest.toFixed(1).padStart(8)}  ${s.phase.padEnd(7)}${s.name}`)
    .join('\n')
}
