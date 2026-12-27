import { isCreature, looks } from '../looks.ts'
import type { Ending } from '../play/performer.ts'
import type { BeastShape, BirdShape, CoatDef, CoreDef, CrawlerShape, CreatureDef, FiendShape, SerpentShape, WingShape } from './define.ts'
import type { HeadShape, HornDef } from './head.ts'

/** A creature with nothing left unsaid. */
export interface Full {
  id: string
  seed: number | string
  plan: NonNullable<CreatureDef['plan']>
  size: number
  coat: CoatDef
  head: HeadShape
  horns: HornDef[]
  beast: BeastShape
  bird: BirdShape
  serpent: SerpentShape
  crawler: CrawlerShape
  fiend: FiendShape
  wings: WingShape | null
  core: CoreDef | null
  manner: string
  gait?: string
  death?: Ending
}

const COAT: CoatDef = { color: '#8a7a68', back: '#5d5148', belly: '#cdbfa8', points: '#4a3f38', surface: 'fur', marks: null, rough: 1 }
const HEAD: HeadShape = {
  size: 0.155,
  width: 0.92,
  snout: { length: 1.25, width: 0.56, height: 0.6, drop: 8, tip: [0.28, 0.26] },
  brow: 0.6,
  cheek: 1,
  jaw: 0.9,
  nose: 'pad',
  ears: { kind: 'point', size: 1, out: 22 },
  eyes: { color: '#e0a82e', forward: 0.75, tilt: 14, angry: 0.5 },
  fangs: 1,
  tusks: 0,
  skull: false,
  beard: 0,
  ruff: 0,
  hang: 8,
}
const BEAST: BeastShape = {
  length: 1.02,
  chest: [0.155, 0.235],
  waist: [0.105, 0.15],
  hips: [0.12, 0.175],
  hump: 0.02,
  arch: 0.01,
  legs: { elbow: 0.53, wrist: 0.26, hock: 0.3, thick: 1, stance: 0.13, foot: 'paw', size: 1, muscle: 1 },
  neck: { length: 0.42, rise: 32, thick: [0.17, 0.13] },
  tail: { length: 0.62, thick: 0.045, lift: -38, tip: 'bush' },
  mane: { kind: 'none', length: 1, color: '#5d5148', glow: 0 },
  shag: 0,
  wool: 0,
}
const BIRD: BirdShape = {
  body: [0.2, 0.21, 0.4],
  legs: 0.32,
  neck: 0.24,
  head: 0.15,
  beak: { length: 1.6, hook: 0.3, color: '#2a2624', thick: 0.42 },
  tail: 0.55,
  crest: 0,
}
const SERPENT: SerpentShape = {
  thick: 0.045,
  middle: 0.4,
  neck: 0.03,
  raise: 0.24,
  buried: false,
  ridge: 'none',
  ridgeColor: '#6a5a40',
  glow: 0,
  maw: false,
}
const CRAWLER: CrawlerShape = {
  legs: 6,
  knee: 0.5,
  reach: 0.62,
  thick: 0.05,
  front: [0.17, 0.13, 0.2],
  rear: [0.26, 0.2, 0.34],
  ride: 0.26,
  shell: 'none',
  shellColor: '#3a2f3a',
  jaws: 1,
  feelers: 0.6,
  sacs: 0,
  sacColor: '#d8a53a',
  glow: 0,
}
const FIEND: FiendShape = {
  heads: 7.5,
  arms: 1.15,
  legs: 1,
  shoulders: 1,
  waist: 1,
  hips: 1,
  bulk: 1,
  gaunt: 0,
  hunch: 12,
  hands: 1,
  claws: 1,
  feet: 'claw',
  face: 'beast',
  cloth: { kind: 'none', color: '#2a2628', tatter: 0.6 },
  shag: 0,
  shagColor: '#4a5a34',
  hair: 0,
  hairColor: '#1c1820',
  stone: false,
}
const WINGS: WingShape = { style: 'membrane', span: 3, chord: 1, color: '#4a3036', tip: '#2c1c22', torn: 0, glow: 0 }
const CORE: CoreDef = { at: 'chest', color: '#ff8a3a', size: 1, glow: 4 }

const plain = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** `over` on top of `base`, field by field. Lists are replaced whole. */
export function merge<T>(base: T, over: unknown): T {
  if (over === undefined) return base
  if (!plain(base) || !plain(over)) return over as T
  const out: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(over)) if (v !== undefined) out[k] = merge(out[k], v)
  return out as T
}

const known = new WeakMap<CreatureDef, Full>()

/** Fill in everything a definition leaves out, from what it is like and from its plan. */
export function resolve(def: CreatureDef): Full {
  const done = known.get(def)
  if (done) return done
  const line: CreatureDef[] = [def]
  while (line[0].like) {
    const { like } = line[0]
    const up = looks.get(like)
    if (!up || !isCreature(up))
      throw new Error(
        `Creature "${def.id ?? def.name ?? '?'}" is like "${like}", but there is no creature by that name. Known: ${[...looks]
          .filter(([, d]) => isCreature(d))
          .map(([k]) => k)
          .join(', ')}`,
      )
    if (line.includes(up)) throw new Error(`Creature "${def.id ?? def.name ?? '?'}" is like "${like}", which is like itself`)
    line.unshift(up)
  }
  // Horns add up along the line.
  const horns = line.flatMap((d) => d.horns ?? [])
  const all = line.reduce<CreatureDef>((a, d) => merge(a, d), {} as CreatureDef)
  const full: Full = {
    id: def.id ?? def.name ?? 'creature',
    seed: all.seed ?? all.id ?? 1,
    plan: all.plan ?? 'beast',
    size: all.size ?? 1,
    coat: merge(COAT, all.coat),
    head: merge(HEAD, all.head),
    horns,
    beast: merge(BEAST, all.beast),
    bird: merge(BIRD, all.bird),
    serpent: merge(SERPENT, all.serpent),
    crawler: merge(CRAWLER, all.crawler),
    fiend: merge(FIEND, all.fiend),
    wings: all.wings ? merge(WINGS, all.wings) : null,
    core: all.core ? merge(CORE, all.core) : null,
    manner: all.manner ?? 'plain',
    gait: all.gait,
    death: all.death,
  }
  if (full.coat.marks)
    full.coat.marks = {
      ...full.coat.marks,
      amount: full.coat.marks.amount ?? 0.5,
      size: full.coat.marks.size ?? 1,
      glow: full.coat.marks.glow ?? 0,
    }
  known.set(def, full)
  return full
}
