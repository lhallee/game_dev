/** Take time off every wait, and drop those that are over. */
export function countDown(waits: Map<string | number, number>, dt: number) {
  for (const [k, left] of waits) {
    if (left - dt <= 0) waits.delete(k)
    else waits.set(k, left - dt)
  }
}
