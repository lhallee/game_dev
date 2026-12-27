/** People in poses, bent on the CPU. Shared by the tools that draw contact sheets in software. */
import { Quaternion, Vector3 } from 'three'
import { CAST } from '../src/cast.ts'
import { buildCharacter, type CharacterModel } from '../src/model/character.ts'
import type { MeshBuilder } from '../src/model/mesh.ts'
import { bodyColliders, Cloth } from '../src/rig/cloth.ts'
import { humanShape, Rig } from '../src/rig/skeleton.ts'
import { facePainter } from './face.ts'
import type { RasterMesh } from './raster.ts'

export interface Puppet {
  model: CharacterModel
  rig: Rig
  cloth: Cloth
}
export function puppet(name: string, detail = 0.55): Puppet {
  const def = (CAST as Record<string, Parameters<typeof buildCharacter>[0]>)[name]
  if (!def) throw new Error(`No cast member "${name}". Try: ${Object.keys(CAST).join(', ')}`)
  const model = buildCharacter(def, detail)
  const rig = new Rig(humanShape(model.body), model.sheets, model.boneCount)
  return { model, rig, cloth: new Cloth(model.sheets, bodyColliders(model.body, 0.004)) }
}

/** The mesh as it looks now, moved to a spot. */
export function posed(p: Puppet, at = new Vector3(), turn = new Quaternion()): RasterMesh[] {
  const m = p.rig.matrices
  const skin = (b: MeshBuilder): RasterMesh => {
    const position = new Float32Array(b.position.length)
    const normal = new Float32Array(b.normal.length)
    const v = new Vector3()
    for (let i = 0; i < b.count; i++) {
      for (const [src, dst, w1] of [
        [b.position, position, 1],
        [b.normal, normal, 0],
      ] as const) {
        const x = src[i * 3]
        const y = src[i * 3 + 1]
        const z = src[i * 3 + 2]
        v.set(0, 0, 0)
        for (let k = 0; k < 4; k++) {
          const w = b.skinWeight[i * 4 + k]
          if (w === 0) continue
          const e = b.skinIndex[i * 4 + k] * 16
          v.x += w * (m[e] * x + m[e + 4] * y + m[e + 8] * z + m[e + 12] * w1)
          v.y += w * (m[e + 1] * x + m[e + 5] * y + m[e + 9] * z + m[e + 13] * w1)
          v.z += w * (m[e + 2] * x + m[e + 6] * y + m[e + 10] * z + m[e + 14] * w1)
        }
        v.applyQuaternion(turn)
        if (w1) v.add(at)
        v.toArray(dst as unknown as number[], i * 3)
      }
    }
    return {
      position,
      normal,
      color: b.tint,
      index: b.index,
      ao: b.extra.filter((_, i) => i % 2 === 1),
      paint: b === p.model.head ? { at: p.model.faceUv, draw: facePainter(p.model.face) } : undefined,
    }
  }
  return [skin(p.model.head), skin(p.model.rest)]
}
