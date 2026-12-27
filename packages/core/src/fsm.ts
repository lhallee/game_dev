export interface StateDef<C, S extends string> {
  enter?(ctx: C, from: S | null): void
  /** Return a state name to switch to it. */
  update?(ctx: C, dt: number, elapsed: number): S | undefined | void
  exit?(ctx: C, to: S): void
}

/** A small finite state machine. State behavior is data; the context carries what changes. */
export class StateMachine<C, S extends string> {
  current: S
  previous: S | null = null
  /** Seconds in the current state. */
  elapsed = 0
  private readonly ctx: C
  private readonly states: Record<S, StateDef<C, S>>
  constructor(ctx: C, states: Record<S, StateDef<C, S>>, initial: S) {
    this.ctx = ctx
    this.states = states
    this.current = initial
    states[initial].enter?.(ctx, null)
  }
  is(...names: S[]) {
    return names.includes(this.current)
  }
  go(to: S, force = false) {
    if (to === this.current && !force) return
    const from = this.current
    this.states[from].exit?.(this.ctx, to)
    this.previous = from
    this.current = to
    this.elapsed = 0
    this.states[to].enter?.(this.ctx, from)
  }
  update(dt: number) {
    this.elapsed += dt
    const next = this.states[this.current].update?.(this.ctx, dt, this.elapsed)
    if (next) this.go(next)
  }
}
