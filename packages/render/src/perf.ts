import { type Game, Order } from '@gf/core'
import * as THREE from 'three/webgpu'
import type { RenderService } from './service.ts'

const FRAMES = 150
/** Milliseconds at the top of the graph. */
const TALL = 40

export interface PerfSample {
  /** Time from one frame to the next, in milliseconds. */
  frame: number
  /** Time the game and the renderer spent on the CPU. */
  cpu: number
  /** Time the graphics card spent. Null where the browser can't measure it. */
  gpu: number | null
  draws: number
  triangles: number
}

/**
 * A small overlay with what a frame costs: a graph of frame times, CPU and GPU
 * time, draws, triangles, memory, and the slowest systems. Add `?perf` to the
 * address of any game or gallery page, or make one from code.
 */
export class PerfOverlay {
  readonly element = document.createElement('div')
  /** The last frame's numbers, for tests and tools. */
  readonly last: PerfSample = { frame: 0, cpu: 0, gpu: null, draws: 0, triangles: 0 }
  private readonly history = new Float32Array(FRAMES)
  private readonly graph = document.createElement('canvas')
  private readonly text = document.createElement('div')
  private readonly rows = document.createElement('div')
  private readonly timer: THREE.GPUTimer
  private readonly render: RenderService
  private readonly remove: (() => void)[]
  private at = 0
  private began = 0
  private shown = 0
  private smooth = 16

  constructor(game: Game, render: RenderService) {
    this.render = render
    this.timer = new THREE.GPUTimer(render.renderer as any)
    this.element.style.cssText =
      'position:fixed;left:12px;top:12px;z-index:1000;width:252px;padding:9px 11px 8px;border-radius:9px;background:#0b0d14d9;color:#dfe5f2;font:11px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;pointer-events:none;white-space:pre'
    this.graph.width = FRAMES * 2
    this.graph.height = 72
    this.graph.style.cssText = 'position:static;display:block;width:100%;height:44px;margin:5px 0 6px'
    this.element.append(this.text, this.graph, this.rows)
    document.body.append(this.element)
    const { info } = render.renderer
    info.autoReset = false
    const systems = [
      game.system('input', -10_000, 'perf:begin', () => {
        this.began = performance.now()
      }),
      game.system('render', Order.render.prepare - 1000, 'perf:gpu', () => this.timer.begin()),
      game.system('render', Order.render.after + 1000, 'perf:end', () => {
        this.timer.end().then((r) => {
          this.last.gpu = r ? r.delta : null
        })
        this.record(game, performance.now() - this.began)
        info.reset()
      }),
    ]
    this.remove = [...systems, () => (info.autoReset = true)]
  }

  dispose() {
    for (const f of this.remove) f()
    this.element.remove()
  }

  private record(game: Game, cpu: number) {
    const { last, render } = this
    const { info } = render.renderer
    last.frame = game.time.realDt * 1000
    last.cpu = cpu
    last.draws = info.render.drawCalls
    last.triangles = info.render.triangles
    this.smooth += (last.frame - this.smooth) * 0.08
    this.history[this.at] = last.frame
    this.at = (this.at + 1) % FRAMES
    this.drawGraph()
    // Text that changes every frame can't be read.
    if (performance.now() - this.shown < 250) return
    this.shown = performance.now()
    const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n))
    const m = info.memory as { textures: number; texturesSize: number; geometries: number; programs: number }
    const size = render.renderer.getDrawingBufferSize(v2)
    this.text.textContent = [
      `${(1000 / Math.max(1, this.smooth)).toFixed(0).padStart(3)} fps   cpu ${cpu.toFixed(1)}   gpu ${last.gpu === null ? 'n/a' : last.gpu.toFixed(1)} ms`,
      `${big(last.draws)} draws   ${big(last.triangles)} triangles`,
    ].join('\n')
    const slow = game
      .profile()
      .filter((s) => !s.name.startsWith('perf:'))
      .slice(0, 6)
    const most = Math.max(0.5, slow[0]?.ms ?? 0)
    this.rows.replaceChildren(
      ...slow.map((s) => {
        const row = document.createElement('div')
        row.style.cssText = `background:linear-gradient(90deg,#5b8cff44 ${((s.ms / most) * 100).toFixed(0)}%,transparent 0);padding:0 4px;border-radius:3px;overflow:hidden`
        row.textContent = `${s.ms.toFixed(2).padStart(6)}  ${s.name}`
        return row
      }),
      Object.assign(document.createElement('div'), {
        textContent: `${size.x}×${size.y} ${render.quality.name}   ${m.programs} shaders\n${m.textures} textures ${(m.texturesSize / 1048576).toFixed(0)} MB   ${m.geometries} meshes`,
        style: 'margin-top:5px;opacity:.65',
      }),
    )
  }

  private drawGraph() {
    const g = this.graph.getContext('2d') as CanvasRenderingContext2D
    const { width, height } = this.graph
    g.clearRect(0, 0, width, height)
    for (let i = 0; i < FRAMES; i++) {
      const ms = this.history[(this.at + i) % FRAMES]
      if (ms === 0) continue
      const h = Math.min(1, ms / TALL) * height
      g.fillStyle = ms < 17.5 ? '#63d69a' : ms < 34 ? '#f2c14e' : '#ff6b5e'
      g.fillRect(i * 2, height - h, 1.6, h)
    }
    g.fillStyle = '#ffffff38'
    for (const ms of [1000 / 60, 1000 / 30]) g.fillRect(0, height - (ms / TALL) * height, width, 1)
  }
}

const v2 = new THREE.Vector2()
