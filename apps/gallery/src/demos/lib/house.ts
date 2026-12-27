import { hash01 } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import { mix, positionLocal, positionWorld, smoothstep } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { color } from './props.ts'

export interface House {
  w: number
  d: number
  floors: number
  plaster: string
  seed: number
  /** Brightness of lit windows, and the share of them that are lit. */
  glow?: number
  lit?: number
  /** Color of the shutters. Defaults to the color of the beams. */
  shutters?: string
}

/** A timbered house with its front on +Z. Upper floors lean out over the street. */
export function house({ w, d, floors, plaster, seed, glow: bright = 0.13, lit: share = 0.58, shutters }: House): THREE.Group {
  const g = new THREE.Group()
  const wall = new SurfaceMaterial({ roughness: 0.9, traits: { rim: 0.2 } })
  const n = noiseAt(positionWorld.xy.add(positionWorld.z).div(2.7))
  wall.colorNode = color(plaster)
    .mul(n.x.mul(0.5).add(0.72))
    .mul(smoothstep(-0.6, 1.2, positionLocal.y).mul(0.3).add(0.7))
  const wood = new SurfaceMaterial({ color: '#3a2920', roughness: 0.75, traits: { rim: 0.3 } })
  const flap = shutters ? new SurfaceMaterial({ color: shutters, roughness: 0.75, traits: { rim: 0.2 } }) : wood
  const tile = new SurfaceMaterial({ color: '#4a3b46', roughness: 0.55, traits: { rim: 0.5 } })
  const pane = new THREE.MeshBasicNodeMaterial()
  const glow = mix(color('#ff8d3a'), color('#ffd48a'), noiseAt(positionWorld.xy.div(1.7)).x).mul(bright)
  pane.colorNode = glow
  ;(pane as any).emissiveNode = glow
  const dark = new SurfaceMaterial({ color: '#1a2430', roughness: 0.12, traits: { rim: 0 } })
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    g.add(o)
    return o
  }
  const box = (a: number, b: number, c: number) => new THREE.BoxGeometry(a, b, c)
  let y = 0
  let out = 0
  for (let f = 0; f < floors; f++) {
    const h = f === 0 ? 2.75 : 2.4
    const z = d / 2 + out
    add(box(w, h, d + out), wall, 0, y + h / 2, out / 2)
    add(box(w + 0.12, 0.2, 0.2), wood, 0, y + h - 0.1, z)
    if (f > 0) add(box(w + 0.12, 0.2, 0.24), wood, 0, y + 0.1, z)
    const bays = Math.max(2, Math.round(w / 1.6))
    for (let i = 0; i <= bays; i++) add(box(0.15, h, 0.16), wood, (i / bays - 0.5) * (w - 0.1), y + h / 2, z)
    for (let i = 0; i < bays; i++) {
      const x = ((i + 0.5) / bays - 0.5) * w
      const r = hash01(seed, f * 7 + i)
      if (f === 0 && i === Math.floor(bays / 2)) {
        add(box(0.95, 2.05, 0.12), wood, x, y + 1.02, z + 0.02)
        continue
      }
      if (r < 0.2) {
        const b = add(box(0.12, h * 1.05, 0.1), wood, x, y + h / 2, z)
        b.rotation.z = r < 0.1 ? 0.55 : -0.55
        continue
      }
      const lit = hash01(seed + 3, f * 7 + i) < share
      const win = add(box(0.66, 0.95, 0.06), lit ? pane : dark, x, y + h * 0.56, z + 0.03)
      win.castShadow = false
      add(box(0.05, 0.95, 0.1), wood, x, y + h * 0.56, z + 0.05)
      add(box(0.66, 0.05, 0.1), wood, x, y + h * 0.62, z + 0.05)
      add(box(0.82, 0.09, 0.18), wood, x, y + h * 0.56 - 0.51, z + 0.06)
      for (const s of [-1, 1]) add(box(0.3, 1, 0.05), flap, x + s * 0.5, y + h * 0.56, z + 0.06)
    }
    y += h
    out += 0.32
  }
  const roof = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.35, 0), new THREE.Vector2(w / 2 + 0.35, 0), new THREE.Vector2(0, w * 0.72)])
  const r = add(new THREE.ExtrudeGeometry(roof, { depth: d + out + 0.5, bevelEnabled: false }), tile, 0, y - 0.05, -d / 2 - 0.25)
  r.name = 'roof'
  add(
    new THREE.ShapeGeometry(
      new THREE.Shape([new THREE.Vector2(-w / 2 + 0.1, 0), new THREE.Vector2(w / 2 - 0.1, 0), new THREE.Vector2(0, w * 0.66)]),
    ),
    wall,
    0,
    y,
    d / 2 + out + 0.255,
  )
  add(box(0.6, 0.8, 0.05), pane, 0, y + w * 0.16, d / 2 + out + 0.28).castShadow = false
  return g
}
