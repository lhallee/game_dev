/** A small moody place to show effects in: worn ground, standing stones, a distant tree line, and a figure for scale. */
import { hash01, hypot } from '@gf/core'
import { type VfxService, vfxModule } from '@gf/vfx'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'
import { land, pine, place, rock, rolling, stoneMaterial, traveler } from './props.ts'

export interface StageOptions {
  /** Hour of the day. Late dusk by default, so light reads without losing the scene. */
  hour?: number
  /** Extra exposure in stops. */
  bias?: number
  figure?: [x: number, z: number, turn: number] | false
  stones?: boolean
  trees?: boolean
  grass?: string
  dry?: string
  rock?: string
}

export async function stage({ game, render }: DemoContext, o: StageOptions = {}): Promise<VfxService> {
  await game.use(vfxModule())
  const height = (x: number, z: number) => {
    const d = hypot(x, z)
    const k = Math.min(1, Math.max(0, (d - 14) / 60))
    return rolling(x, z, 60, 3) * 9 * k * k
  }
  render.add(land({ size: 900, height, grass: o.grass ?? '#4c6236', dry: o.dry ?? '#7c7350', rock: o.rock ?? '#6b665f' }))
  const stone = stoneMaterial('#8b857b', '#4f6238')
  if (o.stones !== false) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.35
      const r = 9.5 + hash01(i, 4) * 1.6
      const h = 1.6 + hash01(i, 2) * 2.4
      const s = rock(1, i + 5, stone)
      s.scale.set(0.55 + hash01(i, 7) * 0.25, h, 0.42)
      place(s, Math.cos(a) * r, h * 0.42, Math.sin(a) * r, 1, -a + Math.PI / 2 + (hash01(i, 8) - 0.5) * 0.4)
      s.rotation.z = (hash01(i, 11) - 0.5) * 0.24
      render.add(s)
    }
    for (let i = 0; i < 7; i++) {
      const a = hash01(i, 21) * Math.PI * 2
      const r = 6 + hash01(i, 22) * 9
      render.add(place(rock(0.25 + hash01(i, 23) * 0.4, i + 40, stone), Math.cos(a) * r, 0.05, Math.sin(a) * r))
    }
  }
  if (o.trees !== false) {
    for (let i = 0; i < 26; i++) {
      const a = -Math.PI * (0.02 + 0.96 * (i / 25)) + (hash01(i, 31) - 0.5) * 0.1
      const r = 34 + hash01(i, 32) * 34
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      render.add(place(pine(9 + hash01(i, 33) * 8, i), x, height(x, z) - 0.2, z))
    }
  }
  if (o.figure !== false) {
    const [x, z, turn] = o.figure ?? [-3.4, 1.2, 2.2]
    render.add(place(traveler(), x, 0, z, 1, turn))
  }
  render.environment.setTimeOfDay(o.hour ?? 19.1)
  render.environment.exposureBias = o.bias ?? 0
  render.environment.rebuildSky()
  return game.service('vfx')
}

/** Run something now and again every `seconds`, so a page left open keeps playing. */
export function loop({ game }: DemoContext, seconds: number, fn: (i: number) => void) {
  let i = 0
  let next = 0
  let t = 0
  game.system('update', 500, 'gallery:loop', (dt) => {
    t += dt
    while (t >= next) {
      fn(i++)
      next += seconds
    }
  })
}

export const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
