import { Game, MemoryStorage } from '@gf/core'
import { Flora } from '@gf/procgen/flora/flora'
import { buildPlant } from '@gf/procgen/flora/grow'
import { barkTexture } from '@gf/procgen/flora/bark'
import { foliageCell, foliageNames, foliagePage } from '@gf/procgen/flora/atlas'
import { seasonLook, speciesOf } from '@gf/procgen/flora/species'
import { Environment, Scatter } from '@gf/render'
import { biomeOf, shapesOf } from '@gf/world'
import { Quaternion, Vector3 } from 'three'
import * as THREE from 'three/webgpu'
const pretend: any = new Proxy(() => pretend, { get: () => pretend })
class Blank { width = 0; height = 0; constructor(w: number, h: number) { this.width = w; this.height = h } getContext = () => new Proxy({} as any, { get: (_, k) => k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 3; i < d.length; i += 4) d[i] = ((i >> 6) * 37) & 255; return { data: d } } : pretend }) }
Object.assign(globalThis, { OffscreenCanvas: Blank })
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000 }
const time = <T,>(f: () => T): [number, T] => { const a = cpu(); const r = f(); return [cpu() - a, r] }
const season = 'summer' as const
const b = biomeOf(process.argv[2] ?? 'temperate deciduous')
const kinds: [string, number][] = []
for (const l of b.layers) for (const p of l.plants) for (let s = 0; s < shapesOf(p); s++) if (!kinds.some((k) => k[0] === p.species && k[1] === s)) kinds.push([p.species, s])
console.log(`${kinds.length} kinds, ${new Set(kinds.map((k) => k[0])).size} species; ${foliageNames().length} leaf paintings on ${Math.ceil(foliageNames().length / 16)} pages`)
buildPlant(speciesOf('oak'), { seed: 99 })
const each = kinds.map(([s, k]) => [s, k, time(() => buildPlant(speciesOf(s), { seed: k * 7 + 3, season }))[0]] as const)
console.log('geometry', Math.round(each.reduce((n, e) => n + e[2], 0)), 'ms; slowest', [...each].sort((x, y) => y[2] - x[2]).slice(0, 6).map((e) => `${e[0]} ${e[2].toFixed(0)}`).join(', '))
const pages = new Set<number>()
for (const [s] of kinds) { const sp = speciesOf(s); const f = seasonLook(sp, season)?.foliage ?? sp.leaf.foliage; if (f) pages.add(foliageCell(f).page) }
console.log('pages used', [...pages].join(' '), '(more with twigs, ivy, moss)')
for (const p of pages) console.log(`  page ${p}`, Math.round(time(() => foliagePage(p))[0]), 'ms without the painting itself')
console.log('bark', Math.round(time(() => barkTexture())[0]), 'ms')
const game = new Game({ id: 'bench', storage: new MemoryStorage() })
const root = new THREE.Group()
const render: any = { game, root, isWebGPU: true, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(50, 1.6, 0.1, 5000), view: { position: new Vector3(), quaternion: new Quaternion(), fov: 50 }, environment: new Environment(), quality: { name: 'high', density: 1, viewDistance: 1, aa: 'traa' }, sun: new THREE.DirectionalLight(), ground: { paint() {} }, renderer: pretend, add: (...o: any[]) => root.add(...o), remove: () => {} }
const [t0, flora] = time(() => new Flora(render)); const [t1, scatter] = time(() => new Scatter(render))
console.log('flora', Math.round(t0), 'ms, scatter', Math.round(t1), 'ms')
Object.assign(flora.impostors, { shoot() {} })
let m = 0, s = 0, g = 0
for (const [sp, k] of kinds) {
  const [a, plant] = time(() => flora.make(sp, { seed: k * 7 + 3, season })); g += a
  const [c, def] = time(() => plant.model()); m += c
  const [d] = time(() => scatter.model(def)); s += d
}
console.log(`through the field's path: make ${Math.round(g)} ms, model ${Math.round(m)} ms, scatter ${Math.round(s)} ms`)
const mats = new Set<any>(), draws: Record<string, number> = {}
root.traverse((o: any) => { if (o.material) { mats.add(o.material); const k = `${o.material.name}|${Object.keys(o.geometry.attributes).sort()}|${o.castShadow}`; draws[k] = (draws[k] ?? 0) + 1 } })
console.log(`${mats.size} materials in ${Object.values(draws).reduce((x, y) => x + y, 0)} draws, ${Object.keys(draws).length} material+layout pairs`)
process.exit(0)
