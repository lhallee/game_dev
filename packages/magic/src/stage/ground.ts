import { clamp, hash01, tune } from '@gf/core'
import { type Effect, flames, type ShapeKind, type ShapeOptions } from '@gf/vfx'
import { cinders, crackle, embers, smoke, spray } from '@gf/vfx/library/index'
import { Vector3 } from 'three'
import type { Magic } from '../cast/service.ts'
import { type PlayingSound, soundsOf } from './sound.ts'

const feel = tune('magic.ground', {
  /** Height of flames over fully burning grass, in meters. */
  flameHeight: 1.25,
  /** Heat at which flames appear. Cooler ground only glows. */
  flameFrom: 0.22,
})

interface Tongue {
  x: number
  y: number
  z: number
  heat: number
  seed: number
}
interface WildfireOptions extends ShapeOptions {
  list: Tongue[]
}

/** Flames standing on the ground wherever it burns. One instance for each burning spot. */
export const wildfire: ShapeKind<WildfireOptions> = {
  ...(flames as unknown as ShapeKind<WildfireOptions>),
  name: 'wildfire',
  capacity: 1800,
  defaults: { list: [], cover: 0.55, enter: 0.1, exit: 0.4 },
  count: (o) => o.list.length,
  write(d, i, o, _k, s, n) {
    const t = o.list[n]
    const { vfx } = s.fx
    d[i] = t.x - vfx.game.origin.x
    d[i + 1] = t.y - vfx.game.origin.y
    d[i + 2] = t.z - vfx.game.origin.z
    const tall = feel.flameHeight * clamp((t.heat - feel.flameFrom) * 1.7, 0.12, 1.15) * (0.55 + 0.9 * t.seed)
    d[i + 9] = tall
    d[i + 8] = tall * (0.5 + 0.45 * ((t.seed * 7.13) % 1))
    d[i + 15] = t.seed
    const w = vfx.windAt(s.fx.position)
    d[i + 20] = 0.85 + 0.4 * ((t.seed * 3.7) % 1)
    d[i + 21] = clamp(w.x * 0.07, -0.8, 0.8)
    d[i + 22] = clamp(w.z * 0.07, -0.8, 0.8)
  },
}

/** Most spots with a flame of their own. The rest glow. */
const MOST = 1600
const at = new Vector3()

/**
 * Shows what the element grid is doing: flames over burning grass, steam where
 * fire meets water, and current crawling through puddles. The glow, scorch,
 * and ice themselves are part of the terrain.
 */
export class GroundView {
  private readonly magic: Magic
  private readonly list: Tongue[] = []
  private readonly spare: Tongue[] = []
  private fire: Effect | null = null
  private air: Effect | null = null
  private wait = 0
  private roar: PlayingSound | null = null
  private count = 0

  constructor(magic: Magic) {
    this.magic = magic
  }

  update(dt: number) {
    const { magic } = this
    const { elements, vfx } = magic
    if (!vfx.gpu) {
      elements.news.length = 0
      return
    }
    this.wait -= dt
    if (this.wait > 0) return
    // As often as the grid itself changes.
    this.wait = 0.1
    this.count++
    this.burn()
    this.meet()
    this.crawl()
  }

  private get effect(): Effect {
    if (!this.air?.alive)
      this.air = this.magic.vfx.spawn({ at: at.set(0, 0, 0), seconds: Number.POSITIVE_INFINITY, quiet: true, palette: 'fire' })
    return this.air
  }

  private burn() {
    const { elements, vfx } = this.magic
    const { list, spare } = this
    spare.push(...list)
    list.length = 0
    const eye = vfx.eye
    const blocks = elements.lively.filter((b) => b.heat > 0.5)
    if (blocks.length === 0) {
      this.fire?.stop(0.3)
      this.fire = null
      this.roar?.stop(0.8)
      this.roar = null
      return
    }
    if (eye) blocks.sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z))
    let sum = 0
    let mx = 0
    let mz = 0
    for (const b of blocks) {
      if (list.length >= MOST) break
      const far = eye ? Math.hypot(b.x - eye.x, b.z - eye.z) : 0
      // Far fires need fewer, larger flames.
      const step = far > 45 ? 2 : 1
      for (let j = 0; j < 8; j += step)
        for (let i = 0; i < 8; i += step) {
          const x0 = b.x - 4 + i
          const z0 = b.z - 4 + j
          const seed = hash01(Math.round(x0), Math.round(z0), 31)
          const x = x0 + seed
          const z = z0 + ((seed * 13.7) % 1)
          const heat = elements.get(x, z, 'heat')
          if (heat < feel.flameFrom || list.length >= MOST) continue
          const t = spare.pop() ?? ({} as Tongue)
          t.x = x
          t.z = z
          t.y = vfx.groundAt(x, z, 1e4)
          t.heat = heat * (step > 1 ? 1.5 : 1)
          t.seed = seed
          list.push(t)
          sum += heat
          mx += x * heat
          mz += z * heat
        }
    }
    if (list.length === 0) return
    at.set(mx / sum, list[0].y + 0.5, mz / sum)
    if (!this.fire?.alive) {
      this.fire = vfx.spawn({ at, seconds: Number.POSITIVE_INFINITY, palette: 'fire', quiet: true, scale: 1 })
      this.fire.add(wildfire, { list })
      const reach = 9
      this.fire.light({
        at: [0, 1.4, 0],
        bright: [
          [0, 0],
          [0.5, 0.9],
          [1, 0],
        ],
        reach,
        flicker: 0.5,
        priority: 0,
      })
    }
    this.fire.move(at)
    this.roar ??= soundsOf(this.magic.game)?.play('fire/loop', { at: at.clone(), volume: 0, fadeIn: 0.4 }) ?? null
    this.roar?.move(at)
    this.roar?.setVolume(clamp(sum / 60, 0.08, 1), 0.3)
    const n = clamp(Math.round(list.length * 0.05), 1, 10)
    for (let k = 0; k < n; k++) {
      const t = list[Math.floor(hash01(this.count, k, 7) * list.length)]
      const spot = [t.x, t.y + 0.5, t.z] as const
      this.effect.burst(embers, 1 + (k % 2), { at: spot, spread: 1.5 })
      if (k % 3 === 0) this.effect.burst(smoke, 1, { at: [t.x, t.y + 1.2, t.z], palette: 'smoke', size: 1.3 })
      if (k === 0 && hash01(this.count, 3) < 0.3) this.effect.burst(cinders, 1, { at: spot, size: 0.6, speed: 0.6 })
    }
  }

  /** Steam where fire and water meet. */
  private meet() {
    const { news } = this.magic.elements
    const { vfx } = this.magic
    let left = 10
    for (let i = news.length - 1; i >= 0 && left > 0; i--) {
      const e = news[i]
      if (!/water|frost/.test(e.id) || e.amount < 0.15) continue
      left--
      this.effect.burst(spray, clamp(Math.round(e.amount * 1.5), 1, 5), {
        at: [e.x, vfx.groundAt(e.x, e.z, 1e4) + 0.3, e.z],
        spread: 6,
        size: 2,
        life: 2.2,
        speed: 0.6,
      })
      if (left % 4 === 0)
        this.magic.game.events.emit('sound', {
          name: 'fire/extinguish',
          at: new Vector3(e.x, vfx.groundAt(e.x, e.z, 1e4), e.z),
          volume: clamp(e.amount * 0.2, 0.05, 0.5),
        })
    }
    news.length = 0
  }

  /** Current running through whatever conducts. */
  private crawl() {
    const { elements, vfx } = this.magic
    let left = 9
    for (const b of elements.lively) {
      if (b.charge < 0.4 || left <= 0) continue
      const live = (k: number): [number, number, number] | null => {
        for (let n = 0; n < 6; n++) {
          const x = b.x - 4 + hash01(this.count, k, n, 1) * 8
          const z = b.z - 4 + hash01(this.count, k, n, 2) * 8
          if (elements.get(x, z, 'charge') > 0.15) return [x, vfx.groundAt(x, z, 1e4) + 0.08, z]
        }
        return null
      }
      const a = live(0)
      const c = live(1)
      if (!a || !c) continue
      left--
      this.magic.vfx
        .spawn({ at: at.set(...a), seconds: 0.3, palette: 'lightning', quiet: true })
        .bolt({ to: [c[0] - a[0], c[1] - a[1], c[2] - a[2]], width: 0.13, branches: 3, arc: 0.12, jag: 0.24, life: 0.2, strikes: 2 })
        .burst(crackle, 3)
    }
  }

  clear() {
    this.fire?.kill()
    this.air?.kill()
    this.fire = this.air = null
    this.roar?.stop(0)
    this.roar = null
  }
}
