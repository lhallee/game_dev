import { type Sdf, surfaceNets } from '@gf/anim/model/sdf'
import { hypot } from '@gf/core'
import * as THREE from 'three/webgpu'

/** Turn a carved shape into a mesh. `size` is the box it sits in: half widths, and the height from y = 0. */
export function carve(f: Sdf, size: [number, number, number], cell: number): THREE.BufferGeometry {
  const net = surfaceNets(f, new THREE.Vector3(-size[0], -cell * 3, -size[2]), new THREE.Vector3(size[0], size[1], size[2]), cell)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(net.position, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(net.normal, 3))
  g.setIndex(new THREE.BufferAttribute(net.index, 1))
  return g
}

/** An ellipsoid turned to any angle. `rx` runs along `along`, `rz` along the direction it is thinnest. */
export function blade(center: THREE.Vector3, along: THREE.Vector3, thin: THREE.Vector3, rx: number, ry: number, rz: number): Sdf {
  const a = along.clone().normalize()
  const c = thin.clone().addScaledVector(a, -thin.dot(a)).normalize()
  const b = c.clone().cross(a)
  return (x, y, z) => {
    const px = x - center.x
    const py = y - center.y
    const pz = z - center.z
    const u = (px * a.x + py * a.y + pz * a.z) / rx
    const v = (px * b.x + py * b.y + pz * b.z) / ry
    const w = (px * c.x + py * c.y + pz * c.z) / rz
    const k0 = hypot(u, v, w)
    if (k0 < 1e-6) return -Math.min(rx, ry, rz)
    return (k0 * (k0 - 1)) / hypot(u / rx, v / ry, w / rz)
  }
}
