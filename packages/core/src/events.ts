/**
 * Every event in the game, by name. Packages and games add their own:
 *
 *   declare module '@gf/core' {
 *     interface GameEvents { 'combat:hit': HitEvent }
 *   }
 */
export interface GameEvents {
  'game:start': undefined
  'game:pause': { paused: boolean }
  'game:save': { slot: string }
  'game:load': { slot: string }
  /** A system threw an error during play. The rest of the game went on without it. */
  'game:trouble': { system: string; error: unknown }
  /** The render and physics origin moved by this many meters. Positions in game code never change. */
  'origin:shift': { dx: number; dy: number; dz: number }
}

export type EventName = keyof GameEvents
type Handler<K extends EventName> = (payload: GameEvents[K]) => void
type Args<K extends EventName> = GameEvents[K] extends undefined ? [] : [payload: GameEvents[K]]

/** Typed publish and subscribe. Handlers run immediately, in the order they subscribed. */
export class EventBus {
  private readonly handlers = new Map<EventName, Set<Handler<any>>>()
  private readonly taps = new Set<(name: EventName, payload: unknown) => void>()

  on<K extends EventName>(name: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(name)
    if (!set) this.handlers.set(name, (set = new Set()))
    set.add(fn)
    return () => set.delete(fn)
  }

  once<K extends EventName>(name: K, fn: Handler<K>): () => void {
    const off = this.on(name, (p) => {
      off()
      fn(p)
    })
    return off
  }

  emit<K extends EventName>(name: K, ...args: Args<K>) {
    const payload = args[0] as GameEvents[K]
    for (const t of this.taps) t(name, payload)
    const set = this.handlers.get(name)
    if (set) for (const fn of [...set]) fn(payload)
  }

  /** Watch every event. For logs, telemetry, and playtest bots. */
  tap(fn: (name: EventName, payload: unknown) => void): () => void {
    this.taps.add(fn)
    return () => this.taps.delete(fn)
  }
}
