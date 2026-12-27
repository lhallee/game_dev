import { Quaternion } from 'three'
import type { BufferGeometry } from 'three/webgpu'
import { toGeometry } from '../look/model.ts'
import { type CharacterAsset, LEVELS } from '../look/person.ts'
import { bakeOcclusion } from '../model/occlusion.ts'
import type { SkeletonShape } from '../rig/skeleton.ts'
import { buildBeast } from './beast.ts'
import { buildBird } from './bird.ts'
import { buildCrawler } from './crawler.ts'
import type { CreatureDef } from './define.ts'
import { buildFiend } from './fiend.ts'
import type { Plan } from './plan.ts'
import { type Full, resolve } from './resolve.ts'
import { buildSerpent } from './serpent.ts'

/** What copies of an animal share. */
export interface BeastAsset {
  kind: 'beast'
  def: Full
  plan: Plan
  shape: SkeletonShape
  level(i: number): BufferGeometry
  built(i: number): boolean
  key: string
}
/** Fiends stand like people and use their skeleton. */
export type CreatureAsset = { kind: 'person'; person: CharacterAsset } | BeastAsset

const assets = new Map<string, CreatureAsset>()
const keys = new WeakMap<CreatureDef, string>()
const keyOf = (def: CreatureDef) => {
  let key = keys.get(def)
  if (!key) {
    key = JSON.stringify(resolve(def))
    keys.set(def, key)
  }
  return key
}

const upright = new Quaternion()

/** Bones as the rig wants them. Creatures are modelled in the pose they rest in, so nothing is turned. */
export function shapeOf(plan: Plan): SkeletonShape {
  const { frame } = plan
  const n = frame.names.length
  const offset = new Float32Array(n * 3)
  const bindP = new Float32Array(n * 3)
  const bindQ = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) {
    const p = frame.at[i]
    p.toArray(bindP, i * 3)
    bindQ[i * 4 + 3] = 1
    const up = frame.parent[i]
    for (const [k, c] of (['x', 'y', 'z'] as const).entries()) offset[i * 3 + k] = p[c] - (up < 0 ? 0 : frame.at[up][c])
  }
  return {
    names: frame.names,
    parent: frame.parent,
    offset,
    bindQ,
    bindP,
    legs: plan.legLength,
    height: plan.height,
    sockets: plan.sockets.map((s) => ({ ...s, turn: upright.clone() })),
  }
}

/** Shape a creature's body at a level of polygon detail. */
export function buildPlan(def: Full, detail = 1): Plan {
  const build = { beast: buildBeast, bird: buildBird, serpent: buildSerpent, crawler: buildCrawler }[def.plan as 'beast']
  if (!build) throw new Error(`Creature "${def.id}" has the plan "${def.plan}", which has no body of its own to build`)
  const plan = build(def, detail)
  bakeOcclusion([plan.mesh], 0.05 * plan.size, 0.75)
  return plan
}

/** Build a creature, or return the one already built from the same definition. */
export function creatureAsset(def: CreatureDef): CreatureAsset {
  const key = keyOf(def)
  const done = assets.get(key)
  if (done) return done
  const full = resolve(def)
  if (full.plan === 'fiend') {
    const asset: CreatureAsset = { kind: 'person', person: buildFiend(full) }
    assets.set(key, asset)
    return asset
  }
  const plan = buildPlan(full)
  const levels: BufferGeometry[] = []
  const asset: BeastAsset = {
    kind: 'beast',
    def: full,
    plan,
    shape: shapeOf(plan),
    key,
    level(i) {
      levels[i] ??= toGeometry((i === 0 ? plan : buildPlan(full, LEVELS[i].detail)).mesh)
      return levels[i]
    },
    built: (i) => levels[i] !== undefined,
  }
  assets.set(key, asset)
  return asset
}

creatureAsset.has = (def: CreatureDef) => assets.has(keyOf(def))
