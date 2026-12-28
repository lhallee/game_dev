import { BONE_COUNT, SIDES } from '../bones.ts'
import { lookId } from '../looks.ts'
import { Body, type BodyDef } from './body.ts'
import { type FaceData, type FaceDef, faceData, type SkinTone, skinColor } from './face.ts'
import { type HairCover, type HairDef, Stylist } from './hair.ts'
import { buildHead, buildNeck, type HeadBuild } from './head.ts'
import { armTube, buildFoot, buildHand, legTube, torsoTube } from './limbs.ts'
import { MeshBuilder, paint } from './mesh.ts'
import { bakeOcclusion } from './occlusion.ts'
import { type Garment, Tailor } from './outfit.ts'
import { type Padding, type Sheet, SheetSet } from './sheet.ts'

/** A person, described as data. Everything is optional: leave it out and it follows from age and figure. */
export interface CharacterDef {
  /** What entities ask for in their `Look`. Defaults to the name. */
  id?: string
  name?: string
  /** Same seed, same person: decides the small irregularities. */
  seed?: number | string
  body?: BodyDef
  skin?: SkinTone
  face?: FaceDef
  hair?: HairDef
  /** From the inside out. Each piece fits over the ones before it. */
  outfit?: Garment[]
  /** How this person carries themselves. See `MOVE_STYLES`. */
  manner?: string
  /** Clip for standing around. Follows from `manner` if left out. */
  idle?: string
  /** What the free hand carries into a fight: 'shield/round', 'shield/tower'. */
  offhand?: string
}

/**
 * Describe a person. With an `id` or a `name`, entities can wear it:
 *
 *   defineCharacter({ id: 'miller', body: { age: 52, weight: 0.4 }, skin: 'warm', hair: { color: '#7a5a3a' }, outfit: [...] })
 *   world.spawn(at(0, 0, 0), Look({ id: 'miller' }))
 */
export function defineCharacter(def: CharacterDef): CharacterDef {
  const age = def.body?.age
  if (age !== undefined && (age < 2 || age > 110))
    throw new Error(`Character "${def.id ?? def.name ?? '?'}": age must be between 2 and 110, got ${age}`)
  const heads = def.body?.heads
  if (heads !== undefined && (heads < 2 || heads > 12))
    throw new Error(`Character "${def.id ?? def.name ?? '?'}": heads must be between 2 (tiny mascot) and 12 (giant), got ${heads}`)
  if (def.id ?? def.name) lookId(def)
  return def
}

/** A finished character as plain data: geometry, skeleton measurements, and moving cloth. Nothing here touches the GPU. */
export interface CharacterModel {
  def: CharacterDef
  body: Body
  head: MeshBuilder
  /** Position on the face per head vertex, in head lengths. */
  faceUv: number[]
  rest: MeshBuilder
  sheets: Sheet[]
  /** Human bones plus one per cloth and hair segment. */
  boneCount: number
  /** How thick the clothes are. Cloaks and hair stay outside of them. */
  worn: Padding
  face: FaceData
  headBuild: HeadBuild
}

/** `detail` scales polygon counts: 1 for the player and close-ups, 0.5 for mid distance, 0.3 for crowds. */
export function buildCharacter(def: CharacterDef, detail = 1): CharacterModel {
  const body = new Body(def.body)
  const tone = skinColor(def.skin ?? 'light')
  const skin = paint(tone, { roughness: 0.58, pattern: 'skin', thin: 0.06 })
  const seed = def.seed ?? def.name ?? def.id ?? 1
  const outfit = def.outfit ?? []
  const hood = outfit.some((g) => g.wear === 'cloak' && g.hoodUp)

  const head = new MeshBuilder()
  const built = buildHead(head, body, { ...def.face?.shape, noEars: def.face?.shape?.noEars || hood }, skin, detail)
  const rest = new MeshBuilder()
  const sheets = new SheetSet(BONE_COUNT)

  // --- clothes first, so we know which skin still shows ---
  const cloth = new MeshBuilder()
  const tailor = new Tailor(cloth, body, built, sheets, detail, `${seed}/outfit`)
  tailor.dress(outfit)
  const cover = tailor.cover

  // --- skin ---
  const parts: [number, number][] = []
  const part = (f: () => void) => {
    const from = rest.count
    f()
    if (rest.count > from) parts.push([from, rest.count])
  }
  part(() => buildNeck(rest, body, skin, detail))
  const n = (x: number) => Math.max(5, Math.round(x * detail))
  if (!cover.torso)
    part(() =>
      torsoTube(rest, body, Math.max(body.torsoBottom, cover.waist - 0.03), body.torsoTop, { paint: skin, cols: n(32), rows: n(24) }),
    )
  else {
    // The top of the chest shows above a neckline, and the waist below a short top.
    const hem = cover.hem + 0.025
    if (cover.waist < cover.hem)
      part(() => torsoTube(rest, body, Math.max(body.torsoBottom, cover.waist - 0.03), hem, { paint: skin, cols: n(32), rows: n(8) }))
    part(() => torsoTube(rest, body, Math.max(hem, body.torsoY(0.62)), body.torsoTop, { paint: skin, cols: n(32), rows: n(12) }))
  }
  for (const side of SIDES) {
    const [a0, a1] = cover.arms
    const [l0, l1] = cover.legs
    if (a1 - a0 > 0.03)
      part(() =>
        armTube(rest, body, side, {
          from: Math.max(-0.3, a0 - 0.16),
          to: Math.min(1.98, a1),
          paint: skin,
          cols: n(14),
          rows: n(5 + 7 * (a1 - a0)),
        }),
      )
    if (l1 - l0 > 0.03)
      part(() =>
        legTube(rest, body, side, {
          from: Math.max(-0.12, l0 - 0.16),
          to: Math.min(1.96, l1),
          paint: skin,
          cols: n(16),
          rows: n(5 + 7 * (l1 - l0)),
        }),
      )
  }
  rest.weld(parts, 0.035 * body.k)
  for (const side of SIDES) {
    buildHand(rest, body, side, cover.hands ?? skin, { detail, offset: cover.handOffset })
    if (cover.feet) buildFoot(rest, body, side, skin, { detail })
  }
  rest.add(cloth)

  // --- hair ---
  if (def.hair) {
    const covers: HairCover = hood ? 'hood' : cover.hat ? coverOf(cover.hat.style) : 'none'
    const stylist = new Stylist(rest, body, built, sheets, tailor.clearance(), tailor.mantle, detail, `${seed}/hair`)
    stylist.build(def.hair, covers, cover.hat ? hatEdge(cover.hat.style) : undefined)
  }
  bakeOcclusion([head, rest], 0.022 * Math.max(0.6, body.k), 1, BONE_COUNT)

  const hairColor = def.hair?.color ?? '#3a2a22'
  const face = faceData(
    body,
    {
      ...def.face,
      stubble: def.face?.stubble ?? (def.hair?.beard === 'stubble' ? 0.8 : def.hair?.beard && def.hair.beard !== 'none' ? 0.45 : 0),
    },
    tone,
    hairColor,
  )
  return {
    def,
    body,
    head,
    faceUv: built.face,
    rest,
    sheets: sheets.sheets,
    boneCount: sheets.boneCount,
    worn: tailor.padding,
    face,
    headBuild: built,
  }
}

/** Height of a hat's lower edge at the sides of the head, in head lengths. Caps and helms sit lower than hats with a brim. */
const hatEdge = (style: string) => (style === 'helm' ? 0.55 : style === 'cap' || style === 'fur' ? 0.62 : 0.74)

const coverOf = (style: string): HairCover =>
  style === 'headband' || style === 'circlet' || style === 'crown' ? 'none' : style === 'kerchief' ? 'hood' : 'top'
