import { mod } from '@gf/core'
import { abs, cos, dot, type N, saturate, sin, uniformArray, vec2, vec3 } from '@gf/render/tsl'
import { Vector2, type Vector3 } from 'three'
import { feelsBottom, WAVES, type WaveField } from './waves.ts'

/** The shader's half of `WaveField`. */
export class WaveShader {
  private readonly dirs: N = uniformArray(WAVES.map(() => new Vector2(1, 0)))
  /** Phase at the render origin, and height in meters. */
  private readonly waves: N = uniformArray(WAVES.map(() => new Vector2()))

  /** Copy the waves over, `ahead` seconds after the last fixed step. */
  update(f: WaveField, origin: Vector3, ahead: number) {
    for (let i = 0; i < WAVES.length; i++) {
      const d = f.dirs[i]
      this.dirs.array[i].copy(d)
      this.waves.array[i].set(mod(f.numbers[i] * (d.x * origin.x + d.y * origin.z) + f.phase(i, ahead), Math.PI * 2), f.amps[i])
    }
  }

  /**
   * Movement of a vertex. `spacing` is the distance between vertices, so waves
   * too short for the mesh are left out of its shape.
   */
  move(xz: N, exposure: N, depth: N, spacing: N): N {
    let sum: N = vec3(0)
    WAVES.forEach(([length], i) => {
      const w = this.waves.element(i)
      const d = this.dirs.element(i)
      const p = dot(xz, d)
        .mul((Math.PI * 2) / length)
        .add(w.x)
      const a = w.y
        .mul(exposure)
        .mul(saturate(depth.div(feelsBottom(length))))
        .mul(saturate(spacing.div(length).mul(-5).add(2)))
      const c = cos(p).mul(a)
      sum = sum.add(vec3(d.x.mul(c), sin(p).mul(a), d.y.mul(c)))
    })
    return sum
  }

  /**
   * Lighting of a pixel: slope along X and Z, how close it is to a crest, and
   * how much slope was too fine to show. `dx` and `dz` are how far `xz` moves
   * from one pixel to the next.
   */
  light(xz: N, exposure: N, depth: N, dx: N, dy: N): { slope: N; crest: N; lost: N } {
    let slope: N = vec2(0)
    let crest: N = vec2(0).x
    let lost: N = vec2(0).x
    WAVES.forEach(([length], i) => {
      const k = (Math.PI * 2) / length
      const w = this.waves.element(i)
      const d = this.dirs.element(i)
      const p = dot(xz, d).mul(k).add(w.x)
      const steep = w.y
        .mul(exposure)
        .mul(saturate(depth.div(feelsBottom(length))))
        .mul(k)
      // A pixel wider than a third of a wave can't show it.
      const width = abs(dot(dx, d)).add(abs(dot(dy, d)))
      const seen = saturate(width.div(length).mul(-4).add(1.6))
      const s = steep.mul(seen)
      slope = slope.add(d.mul(cos(p).mul(s)))
      crest = crest.add(sin(p).mul(s))
      lost = lost.add(steep.mul(steep).mul(seen.mul(seen).oneMinus()).mul(0.5))
    })
    return { slope, crest, lost }
  }
}
