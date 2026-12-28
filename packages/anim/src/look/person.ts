import type * as THREE from 'three/webgpu'
import { buildCharacter, type CharacterDef, type CharacterModel } from '../model/character.ts'
import type { FaceData } from '../model/face.ts'
import { type BodyCollider, bodyColliders } from '../rig/cloth.ts'
import { humanShape, Rig, type SkeletonShape } from '../rig/skeleton.ts'
import { getBodyMaterial, getFaceMaterial } from './materials.ts'
import { ownFace, RigSkeleton, skinnedMesh, toGeometry } from './model.ts'

/** Everything about a kind of character that its copies share. */
export interface CharacterAsset {
  def: CharacterDef
  model: CharacterModel
  shape: SkeletonShape
  colliders: BodyCollider[]
  /** Degrees the jaw bone drops when the mouth is wide open, for faces that are sculpted rather than painted. */
  jaw?: number
  /** Geometry by level of detail, most detailed first. Builds it if nobody has yet, which takes a while. `head` is the painted face, if there is one. */
  level(i: number): { head: THREE.BufferGeometry | null; rest: THREE.BufferGeometry }
  built(i: number): boolean
}

/** Polygon scale of each level of detail, and the distance in meters where it takes over. */
export const LEVELS = [
  { detail: 1, from: 0 },
  { detail: 0.55, from: 11 },
  { detail: 0.3, from: 28 },
] as const

const assets = new Map<string, CharacterAsset>()
const keys = new WeakMap<CharacterDef, string>()
const keyOf = (def: CharacterDef) => {
  let key = keys.get(def)
  if (!key) {
    key = JSON.stringify(def)
    keys.set(def, key)
  }
  return key
}

/** Simpler models that someone in the distance would like to have. They are made one at a time, when there is time. */
const orders = new Map<string, () => void>()
/** Fill one order. Gives false when there are none. */
export function fillOrder(): boolean {
  for (const [key, make] of orders) {
    orders.delete(key)
    make()
    return true
  }
  return false
}
export function order(asset: { built(i: number): boolean; level(i: number): unknown }, key: string, i: number) {
  if (!asset.built(i)) orders.set(`${key}#${i}`, () => asset.level(i))
}

/** Build a character, or return the one already built from the same definition. */
export function characterAsset(def: CharacterDef): CharacterAsset {
  const key = keyOf(def)
  const known = assets.get(key)
  if (known) return known
  const model = buildCharacter(def)
  const geometry: { head: THREE.BufferGeometry | null; rest: THREE.BufferGeometry }[] = []
  const asset: CharacterAsset = {
    def,
    model,
    shape: humanShape(model.body),
    colliders: bodyColliders(model.body, model.worn),
    level(i) {
      if (geometry[i]) return geometry[i]
      const m = i === 0 ? model : buildCharacter(def, LEVELS[i].detail)
      geometry[i] = { head: toGeometry(m.head, m.faceUv), rest: toGeometry(m.rest) }
      return geometry[i]
    },
    built: (i) => geometry[i] !== undefined,
  }
  assets.set(key, asset)
  return asset
}

/** Whether a character has been built already. */
characterAsset.has = (def: CharacterDef) => assets.has(keyOf(def))

/** A character's body on screen: a rig and the meshes it bends. */
export interface PersonView {
  rig: Rig
  face: FaceData
  /** The painted face, or the same mesh as `rest` for heads without one. */
  head: THREE.SkinnedMesh
  rest: THREE.SkinnedMesh
  /** Switch to a simpler model as soon as there is one. Call it every frame. */
  setLevel(i: number): void
  dispose(): void
}

export function makePerson(asset: CharacterAsset): PersonView {
  const { model, shape } = asset
  const rig = new Rig(shape, model.sheets, model.boneCount)
  const skeleton = new RigSkeleton(rig.matrices)
  const face = ownFace(model.face)
  let level = 0
  const g = asset.level(0)
  const rest = skinnedMesh(g.rest, getBodyMaterial(), skeleton, shape.height)
  const head = g.head ? skinnedMesh(g.head, getFaceMaterial(), skeleton, shape.height) : rest
  head.userData.face = face
  head.name = `${asset.def.name ?? 'person'}-head`
  rest.name = asset.def.name ?? 'person'
  rig.object.name = rest.name
  rig.object.add(rest)
  if (head !== rest) rig.object.add(head)
  return {
    rig,
    face,
    head,
    rest,
    setLevel(i) {
      if (i === level) return
      // Keep drawing the old one until the new one exists.
      if (!asset.built(i)) return order(asset, keyOf(asset.def), i)
      level = i
      const next = asset.level(i)
      if (next.head) head.geometry = next.head
      rest.geometry = next.rest
    },
    dispose() {
      skeleton.dispose()
      rig.object.removeFromParent()
    },
  }
}
