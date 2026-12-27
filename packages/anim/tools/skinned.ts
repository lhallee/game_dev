import * as THREE from 'three'
import { box, type RasterMesh } from './raster.ts'

const gray = [0.42, 0.43, 0.46]
const nm = new THREE.Matrix3()
const p = new THREE.Vector3()
const n = new THREE.Vector3()

/** Every visible mesh under `root`, bent by its bones and moved to where it is. */
export function meshes(root: THREE.Object3D): RasterMesh[] {
  root.updateMatrixWorld(true)
  const out: RasterMesh[] = []
  root.traverseVisible((o) => {
    const m = o as THREE.SkinnedMesh
    if (!m.isMesh || ((o.parent as THREE.LOD | null)?.isLOD === true && (o.parent as THREE.LOD).levels[0].object !== o)) return
    const g = m.geometry
    const P = g.getAttribute('position')
    const N = g.getAttribute('normal')
    const tint = g.getAttribute('tint') ?? g.getAttribute('color')
    const extra = g.getAttribute('extra')
    const count = P.count
    const position = new Float32Array(count * 3)
    const normal = new Float32Array(count * 3)
    const color = new Float32Array(count * 3)
    const ao = new Float32Array(count)
    const bones = m.isSkinnedMesh ? (m.skeleton as unknown as { next: Float32Array }).next : null
    const si = g.getAttribute('skinIndex')
    const sw = g.getAttribute('skinWeight')
    const e = o.matrixWorld
    nm.getNormalMatrix(e)
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(P, i)
      n.fromBufferAttribute(N, i)
      if (bones) {
        let [x, y, z, nx, ny, nz] = [0, 0, 0, 0, 0, 0]
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k)
          if (w === 0) continue
          const b = si.getComponent(i, k) * 16
          x += w * (bones[b] * p.x + bones[b + 4] * p.y + bones[b + 8] * p.z + bones[b + 12])
          y += w * (bones[b + 1] * p.x + bones[b + 5] * p.y + bones[b + 9] * p.z + bones[b + 13])
          z += w * (bones[b + 2] * p.x + bones[b + 6] * p.y + bones[b + 10] * p.z + bones[b + 14])
          nx += w * (bones[b] * n.x + bones[b + 4] * n.y + bones[b + 8] * n.z)
          ny += w * (bones[b + 1] * n.x + bones[b + 5] * n.y + bones[b + 9] * n.z)
          nz += w * (bones[b + 2] * n.x + bones[b + 6] * n.y + bones[b + 10] * n.z)
        }
        p.set(x, y, z)
        n.set(nx, ny, nz)
      }
      p.applyMatrix4(e).toArray(position, i * 3)
      n.applyMatrix3(nm)
        .normalize()
        .toArray(normal, i * 3)
      for (let c = 0; c < 3; c++) color[i * 3 + c] = tint ? tint.getComponent(i, c) : gray[c]
      ao[i] = extra ? extra.getComponent(i, 1) : 1
    }
    out.push({ position, normal, color, ao, index: g.index ? g.index.array : Uint32Array.from({ length: count }, (_, i) => i) })
  })
  return out
}

export function floorTiles(at: THREE.Vector3, half = 3, y = 0): RasterMesh[] {
  const out: RasterMesh[] = []
  const one = new THREE.Quaternion()
  const cx = Math.round(at.x)
  const cz = Math.round(at.z)
  for (let x = cx - half; x <= cx + half; x++)
    for (let z = cz - half; z <= cz + half; z++)
      out.push(
        box(
          new THREE.Vector3(x, y - 0.03, z),
          one,
          [-0.5, -0.02, -0.5],
          [0.5, 0.03, 0.5],
          ((x + z) & 1) === 0 ? [0.36, 0.4, 0.38] : [0.44, 0.48, 0.46],
        ),
      )
  return out
}
