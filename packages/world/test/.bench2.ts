import { Game, MemoryStorage } from '@gf/core'
import { renderModule } from '@gf/render'
import { landModule, noiseSource, plantsModule } from '@gf/world'
import { pretendGpu } from '../../render/test/pretend-gpu.ts'
const pretend: any = new Proxy(() => pretend, { get: () => pretend })
class Blank { width = 0; height = 0; constructor(w: number, h: number) { this.width = w; this.height = h } getContext = () => new Proxy({} as any, { get: (_, k) => k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 3; i < d.length; i += 4) d[i] = ((i >> 6) * 37) & 255; return { data: d } } : pretend }) }
Object.assign(globalThis, { OffscreenCanvas: Blank })
const gpu = pretendGpu()
const { Session } = await import('node:inspector/promises')
const session = new Session(); session.connect(); await session.post('Profiler.enable'); await session.post('Profiler.setSamplingInterval', { interval: 500 })
const profile = async (what: string, f: () => Promise<unknown>, top = 22) => {
  await session.post('Profiler.start'); await f(); const { profile: p } = await session.post('Profiler.stop')
  const self = new Map<number, number>(), total = new Map<string, number>(), own = new Map<string, number>(), parent = new Map<number, number>(), node = new Map(p.nodes.map((n) => [n.id, n]))
  for (const n of p.nodes) for (const k of n.children ?? []) parent.set(k, n.id)
  p.samples!.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + p.timeDeltas![i] / 1000))
  const name = (n: any) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').slice(-2).join('/')}:${n.callFrame.lineNumber + 1}`
  for (const [id, ms] of self) { own.set(name(node.get(id)), (own.get(name(node.get(id))) ?? 0) + ms); const seen = new Set<string>(); for (let k: number | undefined = id; k !== undefined; k = parent.get(k)) { const s = name(node.get(k)); if (!seen.has(s)) { seen.add(s); total.set(s, (total.get(s) ?? 0) + ms) } } }
  console.log(`--- ${what}: total ms, own ms`)
  for (const [k, v] of [...total].sort((a, b) => b[1] - a[1]).filter(([k]) => /packages|src\/|flora|plants|scatter|three|garbage/.test(k)).slice(0, top)) console.log(String(Math.round(v)).padStart(7), String(Math.round(own.get(k) ?? 0)).padStart(6), k)
}
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000 }
let c = cpu(); const lap = (what: string) => { const n = cpu(); console.log(what.padEnd(34), `${Math.round(n - c)} ms of CPU, ${gpu.shaders.size} shaders, ${gpu.pipelines.length} pipelines, ${builds.length} builds`); c = cpu() }
const builds: string[] = []
let stage = ''
const game = new Game({ id: 'bench', storage: new MemoryStorage() })
await game.use(renderModule({ canvas: gpu.canvas, quality: 'high' }))
const render = game.service('render')
const { renderer } = render
;(renderer as any).debug.onNodeBuilderCreated = (_b: any, o: any) => {
  const m = o?.material
  const into = o?.context ? ` -> ${(o.context.textures ?? []).map((t: any) => t.name || '?').join('+') || 'depth only'}${stage}` : ''
  builds.push(into + '|' + (!m ? `compute ${o?.name ?? ''}` : m.isShadowPassMaterial ? `shadow of ${o.object.material?.name || o.object.material?.type}` : `${m.name || m.type}`))
}
lap('renderer')
await game.use(landModule({ source: noiseSource({ preset: 'fjords', seed: 1 }) }))
const land = game.service('land')
const [x, z] = (process.argv[2] ?? '0,0').split(',').map(Number)
await land.load(x, z, 20)
render.view.position.set(x, Math.max(land.heightAt(x, z), land.waterAt(x, z) ?? -1e9) + 3, z)
await land.settled(); game.tick(1 / 60); lap('land and a frame of it'); const bl = builds.length
await game.use(plantsModule({ biome: 'temperate deciduous', season: 'summer', seed: 1 }))
const plants = game.service('plants')
stage = ' [plants]'; await profile('plants.settled', () => plants.settled(), 8); lap('plants settled')
console.log(plants.stats, 'kinds', (plants as any).kinds.size, 'pictures', plants.view?.flora.impostors.count)
const before = new Set(gpu.shaders), pb = gpu.pipelines.length, bb = builds.length
stage = ' [warm]'; await profile('warm', () => render.warm(), 4); lap('warm')
stage = ' [frame]'; game.tick(1 / 60); lap('a frame'); game.tick(1 / 60); lap('another'); 
const tally = (list: string[]) => Object.entries(list.reduce((n: any, k) => { const s = k; n[s] = (n[s] ?? 0) + 1; return n }, {})).sort((a: any, b: any) => b[1] - a[1])
console.log('builds after the land:'); for (const [k, n] of tally(builds.slice(bl))) { const [a, b] = k.split('|'); console.log(`${n}x ${b}${a}`) }
if (process.env.DUMP) { const { writeFileSync } = await import('node:fs'); let i = 0; for (const s of gpu.shaders) if (!before.has(s)) writeFileSync(`${process.env.DUMP}/${i++}.wgsl`, s) }
process.exit(0)
