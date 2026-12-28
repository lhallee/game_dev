import { clamp, lerp, Rng } from '@gf/core'
import type { CharacterDef } from './model/character.ts'
import type { SkinTone } from './model/face.ts'
import type { HairDef } from './model/hair.ts'
import type { Garment } from './model/outfit.ts'

/** One person out of a crowd, before anyone has dressed them. */
export interface FolkBody {
  /** Years. */
  age: number
  /** 0 is broad-shouldered, 1 is narrow-waisted. */
  figure: number
  /** -1 is gaunt, 1 is very heavy. */
  weight: number
  /** What they do all day, if anyone has said: 'farmer', 'smith'. */
  trade: string
}

/** Choices that always come out the same for the same person. */
export interface FolkPicks {
  readonly rng: Rng
  /** Wool or other heavy cloth in an everyday color. A different one each time, while there are any left. */
  cloth(): string
  linen(): string
  /** Something brighter, for a scarf or a trim. */
  accent(): string
  leather(): string
}

/** One way to dress. */
export interface FolkOutfit {
  /** Who wears it. Everyone, if left out. */
  who?: (p: FolkBody) => boolean
  /** How common it is next to the others. Default 1. */
  share?: number
  /** From the inside out. */
  wear: (c: FolkPicks, p: FolkBody) => Garment[]
}

/** Skin, hair, and eyes that go together. */
export interface FolkColoring {
  skin: readonly SkinTone[]
  hair: readonly string[]
  eyes: readonly string[]
  /** How common it is next to the others. Default 1. */
  share?: number
}

/**
 * What the people of some time and place look like and what they wear, so that
 * a crowd can be made of them. Lists put what's common first: the first color
 * is about four times as likely as the last.
 */
export interface Folk {
  id: string
  coloring: readonly FolkColoring[]
  cloth: readonly string[]
  linen: readonly string[]
  accent: readonly string[]
  leather: readonly string[]
  outfits: readonly FolkOutfit[]
  /** Hairstyles, instead of the usual ones. The color is chosen already. */
  hairstyle?: (c: FolkPicks, p: FolkBody) => Omit<HairDef, 'color'>
  /** The last word on how someone turned out. */
  finish?: (def: CharacterDef, p: FolkBody, c: FolkPicks) => CharacterDef
}

export const folk = new Map<string, Folk>()
export function defineFolk(f: Folk): Folk {
  const empty = (['coloring', 'cloth', 'linen', 'accent', 'leather', 'outfits'] as const).find((k) => f[k].length === 0)
  if (empty) throw new Error(`The people of "${f.id}" have no \`${empty}\` to choose from. List at least one.`)
  if (f.outfits.every((o) => o.who))
    throw new Error(`Every outfit of "${f.id}" is only for some. Leave \`who\` out of one, so everyone has something to wear.`)
  folk.set(f.id, f)
  return f
}
export function folkById(id: string): Folk {
  const f = folk.get(id)
  if (!f) throw new Error(`No people called "${id}". Known: ${[...folk.keys()].join(', ')}. Describe others with defineFolk.`)
  return f
}

/** Common things come first in a list, so lean toward its beginning. */
const lean = <T>(rng: Rng, list: readonly T[]): T => list[Math.min(list.length - 1, Math.floor(rng.float() ** 1.6 * list.length))]

/** Draws without repeating until everything has been drawn. */
function deck<T>(rng: Rng, list: readonly T[]): () => T {
  let left = [...list]
  return () => {
    if (left.length === 0) left = [...list]
    const at = Math.min(left.length - 1, Math.floor(rng.float() ** 1.6 * left.length))
    return left.splice(at, 1)[0]
  }
}

/**
 * Someone from a crowd. The same seed always gives the same person.
 *
 *   defineCharacter({ ...dressFolk('plain', 7, { age: 34, trade: 'farmer' }), id: 'farmhand' })
 */
export function dressFolk(people: Folk | string, seed: number | string, who: Partial<FolkBody> = {}): CharacterDef {
  const f = typeof people === 'string' ? folkById(people) : people
  const rng = new Rng(`${f.id}/${seed}`)
  const p: FolkBody = {
    age: who.age ?? Math.round(rng.range(17, 58)),
    figure: who.figure ?? (rng.chance(0.5) ? rng.range(0, 0.25) : rng.range(0.72, 0.95)),
    weight: who.weight ?? clamp(rng.gauss(0.08, 0.28), -0.45, 0.8),
    trade: who.trade ?? '',
  }
  const picks: FolkPicks = {
    rng,
    cloth: deck(rng, f.cloth),
    linen: deck(rng, f.linen),
    accent: deck(rng, f.accent),
    leather: deck(rng, f.leather),
  }
  const child = p.age < 14
  const look = rng.weighted(f.coloring, (c) => c.share ?? 1)
  const natural = lean(rng, look.hair)
  const gray = clamp((p.age - rng.range(40, 58)) / 22, 0, 1)
  const color = blend(natural, '#d9d5ce', gray)
  const outfit = rng
    .weighted(
      f.outfits.filter((o) => o.who?.(p) ?? true),
      (o) => o.share ?? 1,
    )
    .wear(picks, p)
  const def: CharacterDef = {
    seed: rng.int(1, 1e6),
    body: {
      age: p.age,
      figure: p.figure,
      weight: child ? p.weight * 0.4 : p.weight,
      muscle: child ? 0 : clamp(rng.gauss(p.figure < 0.5 ? 0.42 : 0.25, 0.15), 0, 0.85),
    },
    skin: rng.pick(look.skin),
    face: {
      eyes: {
        color: lean(rng, look.eyes),
        shape: rng.pick(['round', 'almond', 'gentle', 'gentle', 'droopy', 'narrow'] as const),
        size: rng.range(0.86, 1),
      },
      brows: { thick: rng.range(0.75, p.figure < 0.5 ? 1.4 : 1.05), angle: rng.range(-0.15, 0.25) },
      mouth: { curve: rng.range(-0.15, 0.35) },
      freckles: rng.chance(0.25) ? rng.range(0.2, 0.6) : 0,
      blush: rng.range(0.1, 0.5),
    },
    hair: { color, ...(f.hairstyle ?? usualHair)(picks, p) },
    outfit,
    manner: p.age > 66 ? 'old' : child ? 'eager' : rng.pick(['plain', 'plain', 'plain', p.weight > 0.35 ? 'heavy' : 'proud']),
  }
  return f.finish?.(def, p, picks) ?? def
}

/** Between two `#rrggbb` colors. */
function blend(a: string, b: string, t: number): string {
  const [x, y] = [a, b].map((c) => Number.parseInt(c.slice(1), 16))
  const mix = (shift: number) => Math.round(lerp((x >> shift) & 255, (y >> shift) & 255, t))
  return `#${((mix(16) << 16) | (mix(8) << 8) | mix(0)).toString(16).padStart(6, '0')}`
}

const usualHair = ({ rng, accent }: FolkPicks, p: FolkBody): Omit<HairDef, 'color'> => {
  const child = p.age < 14
  const messy = rng.range(0.1, child ? 0.6 : 0.4)
  const curl = rng.chance(0.35) ? rng.range(0.3, 0.8) : 0
  if (p.figure > 0.5) {
    const tie = rng.pick(
      child ? (['twinbraids', 'braid', 'none', 'ponytail'] as const) : (['bun', 'lowbun', 'braid', 'lowtail', 'none'] as const),
    )
    return {
      messy,
      curl,
      tie,
      bangs: rng.pick(['parted', 'swept', 'curtain', 'none'] as const),
      sides: rng.pick(['short', 'chin', 'none'] as const),
      back: tie === 'none' ? rng.pick(['bob', 'medium'] as const) : 'none',
      part: rng.range(-0.5, 0.5),
      ribbon: accent(),
    }
  }
  const bald = p.age > 44 && rng.chance(0.3)
  return {
    messy,
    curl,
    bangs: bald ? 'none' : rng.pick(['swept', 'parted', 'fringe', 'none'] as const),
    sides: bald ? 'none' : 'short',
    back: bald
      ? 'shaved'
      : rng.pick(child ? (['short', 'short', 'medium'] as const) : (['short', 'cropped', 'short', 'cropped', 'short', 'medium'] as const)),
    part: rng.range(-0.6, 0.6),
    beard: p.age < 20 ? 'none' : rng.pick(['none', 'none', 'stubble', 'short', 'mustache', p.age > 40 ? 'full' : 'goatee'] as const),
  }
}

const broad = (p: FolkBody) => p.age >= 14 && p.figure <= 0.5
const slim = (p: FolkBody) => p.age >= 14 && p.figure > 0.5
const maybe = <T>(rng: Rng, chance: number, thing: () => T): T[] => (rng.chance(chance) ? [thing()] : [])
const shoes = (c: FolkPicks): Garment => ({ wear: 'boots', color: c.leather(), of: 'leather', height: c.rng.pick([0.2, 0.35, 0.5, 0.7]) })

/**
 * Country people of no particular time or place: linen and wool in the colors
 * of bark, moss, and rust. A game with a real setting should describe its own.
 */
export const plainFolk = defineFolk({
  id: 'plain',
  coloring: [
    {
      skin: ['fair', 'light', 'warm'],
      hair: ['#5a4030', '#3a2a20', '#7a5636', '#9a7146', '#8c4a2a'],
      eyes: ['#5a3f28', '#4f6470', '#55704f'],
    },
    { skin: ['warm', 'olive', 'tan'], hair: ['#2e211a', '#3f2c20', '#1f1815'], eyes: ['#4a3220', '#6b5a34'] },
    { skin: ['bronze', 'brown', 'umber'], hair: ['#1c1614', '#2a1f1a'], eyes: ['#3a271b', '#54391f'] },
  ],
  cloth: ['#6b5a45', '#4d5a48', '#5a4a40', '#7a5238', '#4f5a66', '#74684e', '#5d3f3a', '#3f4a44', '#86704c'],
  linen: ['#d9cdb4', '#cbbfa4', '#e2d8c4', '#bfae90'],
  accent: ['#a2492f', '#b98a3a', '#3f5d74', '#7d8b52', '#8c3f45'],
  leather: ['#5a3f2b', '#46311f', '#6f4c30', '#3a2a20'],
  outfits: [
    {
      // Shirt and trousers, with a vest for some and an apron for those who get dirty.
      who: broad,
      share: 1.4,
      wear: (c, p) => [
        { wear: 'trousers', color: c.cloth(), of: 'wool', fit: 0.45 },
        {
          wear: 'top',
          color: c.linen(),
          of: 'linen',
          length: 'hip',
          fit: 0.4,
          neck: 'v',
          sleeves: { length: c.rng.pick([1, 1.2, 1.9]), fit: 0.45, cuff: { width: 0.04, turned: true } },
        },
        ...(p.trade === 'smith' || c.rng.chance(0.25)
          ? [{ wear: 'skirt', apron: true, color: c.leather(), of: 'leather', length: 'knee', flare: 0.08, folds: 4 } as Garment]
          : maybe<Garment>(c.rng, 0.6, () => ({
              wear: 'top',
              color: c.cloth(),
              of: 'wool',
              length: 'hip',
              fit: 0.25,
              sleeves: false,
              neck: 'v',
              open: { top: 0.2, bottom: 0.3, from: 0.9 },
            }))),
        { wear: 'belt', color: c.leather(), at: 0.72, pouches: c.rng.int(0, 1) },
        shoes(c),
        ...maybe<Garment>(c.rng, 0.35, () => ({
          wear: 'hat',
          style: c.rng.pick(['straw', 'cap', 'brim'] as const),
          color: c.rng.chance(0.4) ? '#b99c62' : c.cloth(),
          of: 'felt',
        })),
      ],
    },
    {
      // A belted tunic, warmer and older-fashioned. Suits anyone.
      wear: (c) => {
        const edge = c.accent()
        return [
          { wear: 'trousers', color: c.cloth(), of: 'wool', fit: 0.3 },
          {
            wear: 'top',
            color: c.cloth(),
            of: 'wool',
            length: c.rng.pick(['thigh', 'knee'] as const),
            fit: 0.4,
            flare: 0.26,
            folds: 7,
            neck: c.rng.pick(['round', 'v', 'high'] as const),
            sleeves: { length: 1.9, fit: 0.35 },
            trim: c.rng.chance(0.6) ? { color: edge, width: 0.022 } : undefined,
          },
          { wear: 'belt', color: c.leather(), at: 0.75, pouches: c.rng.int(0, 2) },
          shoes(c),
          ...maybe<Garment>(c.rng, 0.4, () => ({
            wear: 'scarf',
            color: edge,
            of: 'wool',
            tails: c.rng.pick([0, 0.2, 0.3]),
            side: 'left',
            thickness: 0.03,
          })),
        ]
      },
    },
    {
      // Blouse, long skirt, and apron, with a shawl or a kerchief.
      who: slim,
      share: 1.5,
      wear: (c, p) => [
        {
          wear: 'top',
          color: c.linen(),
          of: 'linen',
          length: 'hip',
          fit: 0.35,
          neck: c.rng.pick(['round', 'high', 'boat'] as const),
          sleeves: { length: c.rng.pick([1.2, 1.9]), fit: 0.45, puff: 0.2 },
        },
        ...maybe<Garment>(c.rng, 0.55, () => ({
          wear: 'top',
          color: c.cloth(),
          of: 'wool',
          length: 'waist',
          fit: 0.12,
          neck: 'v',
          sleeves: false,
          closure: 'laces',
          closureColor: '#d9cdb4',
        })),
        { wear: 'skirt', color: c.cloth(), of: 'wool', length: 'ankle', flare: 0.42, folds: 9 },
        ...maybe<Garment>(c.rng, 0.6, () => ({ wear: 'skirt', apron: true, color: c.linen(), of: 'linen', length: 'calf' })),
        { wear: 'boots', color: c.leather(), of: 'leather', height: 0.3 },
        ...(p.age > 40 || c.rng.chance(0.3)
          ? [{ wear: 'cloak', color: c.accent(), of: 'wool', length: 'waist', wrap: 0.8, folds: 6, clasp: '#a8925c' } as Garment]
          : maybe<Garment>(c.rng, 0.35, () => ({ wear: 'hat', style: 'kerchief', color: c.accent(), of: 'linen' }))),
      ],
    },
    {
      // One long dress in heavy cloth, tied at the waist.
      who: slim,
      wear: (c) => [
        {
          wear: 'top',
          color: c.cloth(),
          of: 'wool',
          length: 'ankle',
          fit: 0.2,
          flare: 0.42,
          folds: 9,
          neck: c.rng.pick(['round', 'boat'] as const),
          sleeves: { length: 1.9, fit: 0.3, flare: c.rng.range(0, 0.3) },
          trim: { color: c.accent(), width: 0.024 },
        },
        { wear: 'belt', color: c.leather(), at: 0.95, sash: c.rng.chance(0.5) },
        { wear: 'boots', color: c.leather(), of: 'leather', height: 0.2 },
      ],
    },
    {
      // A long coat for those who can afford one, or feel the cold.
      who: (p) => p.age > 30,
      share: 0.7,
      wear: (c) => [
        { wear: 'trousers', color: c.cloth(), of: 'wool', fit: 0.35 },
        { wear: 'top', color: c.linen(), of: 'linen', length: 'hip', fit: 0.3, neck: 'high', sleeves: { fit: 0.3 } },
        {
          wear: 'top',
          color: c.cloth(),
          of: 'wool',
          length: c.rng.pick(['knee', 'calf'] as const),
          fit: 0.4,
          flare: 0.26,
          folds: 8,
          open: { top: 0.14, bottom: 0.4, from: 0.95 },
          collar: 'fold',
          sleeves: { length: 1.9, fit: 0.42 },
          closure: 'buttons',
        },
        shoes(c),
        ...maybe<Garment>(c.rng, 0.5, () => ({ wear: 'hat', style: c.rng.pick(['brim', 'cap'] as const), color: c.cloth(), of: 'felt' })),
      ],
    },
    {
      who: (p) => p.age < 14,
      share: 5,
      wear: (c, p) => [
        { wear: 'trousers', color: c.cloth(), of: 'wool', fit: 0.5, length: p.figure > 0.5 ? 0.9 : 1.6, gathered: p.figure <= 0.5 },
        {
          wear: 'top',
          color: c.rng.chance(0.6) ? c.cloth() : c.linen(),
          of: 'wool',
          length: p.figure > 0.5 ? 'calf' : 'thigh',
          fit: 0.5,
          flare: 0.32,
          folds: 7,
          neck: 'round',
          sleeves: { length: 1.8, fit: 0.5 },
          trim: { color: c.accent(), width: 0.02 },
        },
        { wear: 'boots', color: c.leather(), of: 'leather', height: 0.3 },
        ...maybe<Garment>(c.rng, 0.35, () => ({ wear: 'scarf', color: c.accent(), of: 'wool', tails: 0.2, side: 'left', thickness: 0.03 })),
      ],
    },
  ],
})
