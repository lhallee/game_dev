import { describe, expect, it } from 'vitest'
import { CAST, type CharacterDef, type Garment } from '../src/index.ts'
import { buildCharacter } from '../src/model/character.ts'
import type { MeshBuilder } from '../src/model/mesh.ts'

/** Color of the first surface met at (x, y), coming from in front (-1) or behind (1). */
function seen({ position: p, index, tint }: MeshBuilder, x: number, y: number, from: -1 | 1): number[] | null {
  let near = Infinity
  let color: number[] | null = null
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3]
    const edge = (i: number, j: number) => (p[j] - p[i]) * (y - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i])
    const [u, v, w] = [edge(a, b), edge(b, c), edge(c, a)]
    if (!((u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0)) || u + v + w === 0) continue
    const z = (p[a + 2] * v + p[b + 2] * w + p[c + 2] * u) / (u + v + w)
    if (-z * from >= near) continue
    near = -z * from
    color = [tint[a], tint[a + 1], tint[a + 2]]
  }
  return color
}

/** Which eyes have hair, a hat, or a collar in front of the iris, seen straight from the front. */
function hidden(def: CharacterDef): string[] {
  const { rest, face, headBuild } = buildCharacter(def, 0.5)
  const { origin, scale } = headBuild
  const { eye, lid } = face
  const p = rest.position
  const y = origin.y + (eye.y + (eye.w - lid.w * eye.z) / 2) * scale
  return [-1, 1].flatMap((side) => {
    const x = origin.x + side * eye.x * scale
    for (let t = 0; t < rest.index.length; t += 3) {
      const [a, b, c] = [rest.index[t] * 3, rest.index[t + 1] * 3, rest.index[t + 2] * 3]
      if (Math.max(p[a + 2], p[b + 2], p[c + 2]) > origin.z - 0.28 * scale) continue
      const edge = (i: number, j: number) => (p[j] - p[i]) * (y - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i])
      const [u, v, w] = [edge(a, b), edge(b, c), edge(c, a)]
      if ((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0)) return [side < 0 ? 'left' : 'right']
    }
    return []
  })
}

describe('the cast', () => {
  it('looks at you with both eyes', () => {
    const covered = Object.entries(CAST).flatMap(([name, def]) => hidden(def).map((eye) => `${name}: ${eye} eye`))
    expect(covered).toEqual([])
  }, 60_000)

  it('hides one eye only behind bangs that are meant to', () => {
    const { traveler } = CAST as Record<string, CharacterDef>
    const hair = { color: '#333333', ...traveler.hair }
    expect(hidden({ ...traveler, hair: { ...hair, part: 0.5, bangs: 'long' } })).toHaveLength(1)
    for (const bangs of ['fringe', 'blunt', 'swept', 'parted', 'curtain', 'spiky'] as const)
      expect([bangs, ...hidden({ ...traveler, hair: { ...hair, bangs } })]).toEqual([bangs])
  }, 60_000)
})

describe('clothes', () => {
  const [RED, BLUE] = ['#c00000', '#0000c0']
  const outfits: Record<string, [outfit: Garment[], outer: string, from: (-1 | 1)[]]> = {
    'apron over a short shirt': [
      [
        { wear: 'top', color: RED, length: 'hip' },
        { wear: 'skirt', apron: true, color: BLUE },
      ],
      BLUE,
      [-1],
    ],
    'apron over a tunic': [
      [
        { wear: 'top', color: RED, length: 'thigh' },
        { wear: 'skirt', apron: true, color: BLUE },
      ],
      BLUE,
      [-1],
    ],
    'skirt over a loose shirt': [
      [
        { wear: 'top', color: RED, length: 'hip', fit: 0.8 },
        { wear: 'skirt', color: BLUE },
      ],
      BLUE,
      [-1, 1],
    ],
    'coat over a tunic': [
      [
        { wear: 'top', color: RED, length: 'thigh' },
        { wear: 'top', color: BLUE, length: 'knee' },
      ],
      BLUE,
      [-1, 1],
    ],
    'tunic over a skirt': [
      [
        { wear: 'skirt', color: BLUE, length: 'ankle' },
        { wear: 'top', color: RED, length: 'knee' },
      ],
      RED,
      [-1, 1],
    ],
  }
  for (const [name, [outfit, outer, sides]] of Object.entries(outfits))
    it(`stay outside what was put on before: ${name}`, () => {
      for (const figure of [0, 1]) {
        const { rest, body } = buildCharacter({ body: { figure }, outfit })
        const s = body.height / 1.7
        const through: string[] = []
        for (const from of sides)
          for (let y = 0.56; y < 0.9; y += 0.017)
            for (let x = -0.1; x <= 0.1; x += 0.02) {
              const c = seen(rest, x * s + 0.0013, y * s, from)
              if (c && c[outer === RED ? 0 : 2] <= c[outer === RED ? 2 : 0]) through.push(`${x.toFixed(2)}, ${y.toFixed(2)}`)
            }
        expect(through).toEqual([])
      }
    }, 30_000)
})
