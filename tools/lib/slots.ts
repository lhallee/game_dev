import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'

/**
 * Software rendering uses every core, so many renders at once all crawl and
 * time out. This lets a few run and queues the rest, across processes.
 * GF_SLOTS changes how many; a large number skips the queue.
 */
export async function takeSlot(
  root: string,
  max = Number(process.env.GF_SLOTS) || Math.max(1, Math.floor(cpus().length / 2)),
): Promise<() => void> {
  if (process.env.GF_GPU === '1') return () => {}
  const dir = join(root, 'node_modules/.gf-slots')
  mkdirSync(dir, { recursive: true })
  const ticket = `${Date.now().toString().padStart(15, '0')}-${process.pid}`
  const file = join(dir, ticket)
  writeFileSync(file, '')
  const release = () => rmSync(file, { force: true })
  process.on('exit', release)
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1))
  for (;;) {
    const queue = readdirSync(dir).sort()
    // Forget tickets whose process is gone.
    for (const t of queue) if (!alive(Number(t.split('-')[1]))) rmSync(join(dir, t), { force: true })
    if (queue.filter((t) => alive(Number(t.split('-')[1]))).indexOf(ticket) < max) return release
    await new Promise((r) => setTimeout(r, 400))
  }
}

function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
