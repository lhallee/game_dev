import { TAU } from '@gf/core'
import { Vector3 } from 'three'
import { paint, rgb, type Skin, scaleRgb } from '../model/mesh.ts'
import type { Sdf } from '../model/sdf.ts'
import type { Full } from './resolve.ts'
import { curve, oval, type Rgb, type Sculptor } from './sculpt.ts'

/** A flat lock of hair or strip of cloth along a path, with a rounded front and a back. */
export function ribbon(
  s: Sculptor,
  path: (t: number) => Vector3,
  width: (t: number) => number,
  face: Vector3,
  color: Rgb,
  skin: (t: number) => Skin,
  rows = 8,
) {
  const m = s.mesh
  for (const flip of [false, true]) {
    const start = m.count
    const first = m.index.length
    const side = new Vector3()
    m.grid(
      3,
      rows,
      (u, t) => {
        const p = path(Math.min(1, t))
        const d = path(Math.min(1, t + 0.04))
          .sub(path(Math.max(0, t - 0.04)))
          .normalize()
        side.crossVectors(d, face).normalize()
        const w = Math.max(0.0004, width(t))
        const a = u * 2 - 1
        const n = face.clone().addScaledVector(d, -face.dot(d)).normalize()
        const c = scaleRgb(color, (flip ? 0.6 : 0.86) + 0.3 * t)
        return m.vertex(
          p.addScaledVector(side, a * w * 0.5).addScaledVector(n, (1 - a * a) * w * 0.22 * (flip ? -0.3 : 1)),
          u,
          t,
          paint(c, { roughness: 0.55, pattern: 'hair', thin: 0.3 }),
          skin(t),
        )
      },
      flip,
    )
    m.smooth(start, first)
  }
}

/** A light that burns inside the body, held by a ring of claws. `S` is the size of the creature. */
export function coreGlow(s: Sculptor, def: Full, places: Record<string, Vector3>, S: number, surface: Sdf) {
  const c = def.core
  if (!c) return
  const p = (places[c.at] ?? places.chest).clone()
  const n = s.settle(p, 0, surface)
  const r = c.size * S * 0.08
  const color = rgb(c.color)
  const skin = s.skinAt(p)
  s.body([oval(p.clone().addScaledVector(n, r * 0.1), [r, r, r * 0.8], skin, { blend: 0.001 })], r * 0.22, {
    color: () => color,
    roughness: 0.15,
    pattern: 'plain',
    glow: () => c.glow,
  })
  const side = new Vector3().crossVectors(n, new Vector3(0, 1, 0.01)).normalize()
  const up = new Vector3().crossVectors(side, n)
  const horn = paint(rgb('#2a2426'), { roughness: 0.4, pattern: 'bone' })
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.3
    const e = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a))
    s.spike(
      curve(
        [
          p
            .clone()
            .addScaledVector(e, r * 1.5)
            .addScaledVector(n, -r * 0.3),
          p
            .clone()
            .addScaledVector(e, r * 1.35)
            .addScaledVector(n, r * 0.7),
          p
            .clone()
            .addScaledVector(e, r * 0.62)
            .addScaledVector(n, r * 1.05),
        ],
        6,
      ),
      (t) => r * 0.24 * (1 - t * 0.9),
      horn,
      skin,
    )
  }
}
