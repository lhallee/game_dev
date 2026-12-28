/** Lines, rings, and labels drawn over the picture at places in the world. For showing what the math is aiming at. */
import { Order } from '@gf/core'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'

const v = new THREE.Vector3()
const u = new THREE.Vector3()
const w = new THREE.Vector3()
const back = new THREE.Quaternion()
const NEAR = 0.05

export class Overlay {
  shown = true
  readonly g: CanvasRenderingContext2D
  private readonly canvas: HTMLCanvasElement
  private readonly view: DemoContext['render']['view']

  /** `paint` runs after every picture, with an empty sheet. */
  constructor({ game, render }: Pick<DemoContext, 'game' | 'render'>, paint: (o: Overlay) => void) {
    this.view = render.view
    const ui = document.getElementById('ui') as HTMLElement
    this.canvas = document.createElement('canvas')
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
    ui.prepend(this.canvas)
    this.g = this.canvas.getContext('2d') as CanvasRenderingContext2D
    game.system('render', Order.render.after + 60, 'overlay', () => {
      const sharp = Math.min(2, devicePixelRatio)
      const [wide, high] = [Math.round(innerWidth * sharp), Math.round(innerHeight * sharp)]
      if (this.canvas.width !== wide || this.canvas.height !== high) Object.assign(this.canvas, { width: wide, height: high })
      this.g.setTransform(sharp, 0, 0, sharp, 0, 0)
      this.g.clearRect(0, 0, innerWidth, innerHeight)
      this.g.lineCap = this.g.lineJoin = 'round'
      if (this.shown) paint(this)
    })
  }

  /** Line widths and text grow with the window, like the rest of the page. */
  get unit() {
    return innerWidth / 1280
  }
  /** Pixels per meter, one meter from the eye. */
  private get zoom() {
    return innerHeight / 2 / Math.tan((this.view.fov * Math.PI) / 360)
  }
  private toEye(p: THREE.Vector3, out: THREE.Vector3) {
    return out.copy(p).sub(this.view.position).applyQuaternion(back.copy(this.view.quaternion).invert())
  }
  /** Where a place is on the page. Null when it's behind the camera. */
  at(p: THREE.Vector3): [number, number] | null {
    this.toEye(p, v)
    if (v.z > -NEAR) return null
    const k = this.zoom / -v.z
    return [innerWidth / 2 + v.x * k, innerHeight / 2 - v.y * k]
  }
  line(a: THREE.Vector3, b: THREE.Vector3, color: string, width = 2, dash: number[] = []) {
    const p = this.at(a)
    const q = this.at(b)
    if (!p || !q) return
    const { g, unit } = this
    g.beginPath()
    g.moveTo(...p)
    g.lineTo(...q)
    g.setLineDash(dash.map((d) => d * unit))
    g.strokeStyle = color
    g.lineWidth = width * unit
    g.stroke()
    g.setLineDash([])
  }
  /** The way from a place toward the camera, for rings that should look round. */
  facing(p: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3().subVectors(this.view.position, p).normalize()
  }
  dot(p: THREE.Vector3, radius: number, color: string) {
    const q = this.at(p)
    if (!q) return
    this.g.beginPath()
    this.g.arc(...q, radius * this.unit, 0, Math.PI * 2)
    this.g.fillStyle = color
    this.g.fill()
  }
  /** A circle lying on a surface, `radius` in meters. */
  ring(center: THREE.Vector3, normal: THREE.Vector3, radius: number, color: string, width = 2, fill?: string) {
    u.set(Math.abs(normal.y) > 0.9 ? 1 : 0, Math.abs(normal.y) > 0.9 ? 0 : 1, 0)
      .cross(normal)
      .normalize()
    w.crossVectors(normal, u)
    const { g } = this
    const spot = new THREE.Vector3()
    g.beginPath()
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2
      const q = this.at(
        spot
          .copy(center)
          .addScaledVector(u, Math.cos(a) * radius)
          .addScaledVector(w, Math.sin(a) * radius),
      )
      if (!q) return
      if (i === 0) g.moveTo(...q)
      else g.lineTo(...q)
    }
    if (fill) {
      g.fillStyle = fill
      g.fill()
    }
    g.strokeStyle = color
    g.lineWidth = width * this.unit
    g.stroke()
  }
  label(p: THREE.Vector3, text: string, color = '#fff', dx = 10, dy = -8) {
    const q = this.at(p)
    if (!q) return
    const { g, unit } = this
    g.font = `600 ${13 * unit}px system-ui, sans-serif`
    g.shadowColor = 'rgba(4,8,18,.8)'
    g.shadowBlur = 6 * unit
    g.fillStyle = color
    g.fillText(text, q[0] + dx * unit, q[1] + dy * unit)
    g.shadowBlur = 0
  }
}
