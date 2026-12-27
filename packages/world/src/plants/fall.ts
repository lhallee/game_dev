import { type Game, Order, tune } from '@gf/core'
import type { StaticHandle } from '@gf/physics'
import { Layer } from '@gf/physics'
import type { RenderService } from '@gf/render'
import { Quaternion, Vector3 } from 'three'
import type { Group } from 'three/webgpu'

const feel = tune('plants.fall', {
  /** Pull on a leaning tree, in m/s². Heavier than real, or tall trees take forever. */
  gravity: 13.5,
  /** Seconds a fallen trunk lies before it sinks into the ground. */
  lie: 45,
  /** Share of its speed a trunk keeps when it bounces. */
  bounce: 0.16,
})

export interface FallingTree {
  /** What to tip over, or null when nothing is drawn. */
  group: Group | null
  /** Foot of the trunk in world coordinates. */
  at: Vector3
  height: number
  girth: number
  /** Unit vector it falls along. */
  toward: { x: number; z: number }
  /** Turning speed it starts with, in radians per second. */
  push: number
  /** Called as it hits the ground, with the middle of the trunk. */
  land?(middle: Vector3, speed: number): void
}

interface Fall extends FallingTree {
  axis: Vector3
  upright: Quaternion
  angle: number
  speed: number
  rest: number
  lain: number
  solid: StaticHandle | null
}

const turn = new Quaternion()
const UP = new Vector3(0, 1, 0)

/** Tips trees over: slow at first, then all at once, with a bounce and a long rest. */
export class Falls {
  private readonly game: Game
  private readonly render: RenderService | null
  private readonly heightAt: (x: number, z: number) => number
  private readonly active: Fall[] = []
  private readonly off: () => void

  constructor(game: Game, render: RenderService | null, heightAt: (x: number, z: number) => number) {
    this.game = game
    this.render = render
    this.heightAt = heightAt
    this.off = game.system('update', Order.update.world + 6, 'plants:fall', (dt) => this.update(dt))
  }

  get count() {
    return this.active.length
  }

  add(t: FallingTree) {
    const { at, toward, height } = t
    // It comes to rest along the ground, wherever that is at the far end.
    const reach = height * 0.75
    const drop = this.heightAt(at.x + toward.x * reach, at.z + toward.z * reach) - at.y
    this.active.push({
      ...t,
      axis: new Vector3(toward.z, 0, -toward.x),
      upright: t.group?.quaternion.clone() ?? new Quaternion(),
      angle: 0,
      speed: Math.max(0.12, t.push),
      rest: Math.PI / 2 - Math.atan2(drop, reach) - Math.min(0.08, (t.girth * 1.5) / reach),
      lain: 0,
      solid: null,
    })
    if (!t.group) return
    t.group.position.copy(at)
    this.render?.add(t.group)
  }

  private update(dt: number) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const f = this.active[i]
      if (f.lain === 0) {
        // A uniform pole tipping about its foot.
        f.speed += ((1.5 * feel.gravity) / f.height) * Math.sin(Math.max(0.04, f.angle)) * dt
        f.angle += f.speed * dt
        if (f.angle >= f.rest) {
          f.angle = f.rest
          const hit = f.speed
          if (hit > 0.35) f.speed = -hit * feel.bounce
          else f.lain = 1e-3
          if (hit > 0.6)
            f.land?.(new Vector3(f.at.x + f.toward.x * f.height * 0.5, 0, f.at.z + f.toward.z * f.height * 0.5), hit * f.height)
        }
        f.group?.quaternion.copy(turn.setFromAxisAngle(f.axis, f.angle)).multiply(f.upright)
        if (f.lain > 0) this.settle(f)
        continue
      }
      f.lain += dt
      if (f.lain < feel.lie) continue
      f.solid?.remove()
      f.solid = null
      if (f.group) f.group.position.y = f.at.y - (f.lain - feel.lie) * 0.35
      if (f.lain > feel.lie + 3 + f.girth * 4) {
        if (f.group) this.render?.remove(f.group)
        this.active.splice(i, 1)
      }
    }
  }

  /** Once it lies still, it's something to climb over and hide behind. */
  private settle(f: Fall) {
    const physics = this.game.maybe('physics')
    if (!physics || f.girth < 0.08) return
    const half = f.height * 0.3
    turn.setFromAxisAngle(f.axis, f.angle)
    const middle = UP.clone()
      .multiplyScalar(half + f.girth)
      .applyQuaternion(turn)
      .add(f.at)
    f.solid = physics.addStatic({ kind: 'capsule', halfHeight: half, radius: f.girth * 0.85 }, middle, turn, {
      layer: Layer.static,
      surface: 'wood',
    })
  }

  dispose() {
    this.off()
    for (const f of this.active) {
      f.solid?.remove()
      if (f.group) this.render?.remove(f.group)
    }
    this.active.length = 0
  }
}
