import { type Environment, noiseAt, type RenderService, SurfaceMaterial } from '@gf/render'
import { cameraViewMatrix, length, type N, normalize, positionView, positionWorld, vec2, vec3, vec4 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { color } from './props.ts'

/** View-space normal of gently moving ripples. `size` is the width of a ripple in meters. */
export function ripples(env: Environment, size: number, height: number): N {
  const u = env.u
  const at = positionWorld.xz.add(u.originNoise.xz)
  const t = u.time
  const level = (p: N) =>
    noiseAt(p.div(size * 16).add(vec2(t.mul(0.004), t.mul(0.003)))).x.add(
      noiseAt(p.div(size * 5.3).sub(vec2(t.mul(0.007), t.mul(-0.005)))).y.mul(0.5),
    )
  const e = size * 0.25
  const mid = level(at)
  const slope = vec2(level(at.add(vec2(e, 0))).sub(mid), level(at.add(vec2(0, e))).sub(mid)).mul(height / e)
  // Ripples too far away to see average out to a flat surface.
  const calm = length(positionView)
    .div(size * 90)
    .add(1)
    .reciprocal()
  return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(slope.x.negate().mul(calm), 1, slope.y.negate().mul(calm))), 0)).xyz)
}

export interface PoolOptions {
  size: number
  y: number
  tint?: string
  roughness?: number
  ripple?: number
  height?: number
  /** True follows the quality setting, which has mirrors from "high" up. */
  mirror?: boolean | 'always'
}

/** A flat sheet of water that mirrors the world above it. */
export function pool(render: RenderService, o: PoolOptions): THREE.Mesh<THREE.BufferGeometry, SurfaceMaterial> {
  const m = new SurfaceMaterial({ roughness: o.roughness ?? 0.04, traits: { rim: 0 } })
  m.colorNode = color(o.tint ?? '#0d2a30')
  if (o.height !== 0) m.normalNode = ripples(render.environment, o.ripple ?? 1.2, o.height ?? 0.05)
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.size, o.size, 1, 1).rotateX(-Math.PI / 2), m)
  mesh.position.y = o.y
  mesh.receiveShadow = true
  render.add(mesh)
  if (o.mirror !== false) m.traits.mirror = render.addMirror(mesh, { resolution: 0.6, always: o.mirror === 'always' })
  return mesh
}
