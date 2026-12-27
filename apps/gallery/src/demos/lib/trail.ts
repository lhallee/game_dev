import { clamp, lerp, smoothstep } from '@gf/core'
import { attribute, float, mrt, type N, smoothstep as smoothNode, vec4 } from '@gf/render/tsl'
import * as THREE from 'three/webgpu'

/** Light laid over the scene: it adds, hides nothing, and leaves depth and motion alone. */
export function glowMaterial(rgb: N, alpha: N): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial()
  m.transparent = true
  m.depthWrite = m.fog = m.lights = false
  m.side = THREE.DoubleSide
  m.forceSinglePass = true
  m.blending = THREE.CustomBlending
  m.blendSrc = THREE.OneFactor
  m.blendDst = THREE.OneMinusSrcAlphaFactor
  m.blendSrcAlpha = THREE.ZeroFactor
  m.blendDstAlpha = THREE.OneFactor
  m.outputNode = vec4(rgb.mul(alpha).max(0), 0)
  m.mrtNode = mrt({ normal: vec4(0), emissive: vec4(0), velocity: vec4(0) })
  return m
}

const SLOW = new THREE.Color('#4fc3ff')
const FAST = new THREE.Color('#ffb347')
const POINTS = 56

/** A ribbon of light behind something fast. It appears with speed and warms as it grows. */
export class SpeedTrail {
  readonly mesh: THREE.Mesh
  private readonly at = Array.from({ length: POINTS }, () => new THREE.Vector3())
  private readonly power = new Float32Array(POINTS)
  private readonly tint = new Float32Array(POINTS)
  private count = 0
  private wait = 0
  private readonly width: number

  constructor(width = 0.34) {
    this.width = width
    const g = new THREE.PlaneGeometry(1, 1, 1, POINTS - 1)
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(POINTS * 2 * 4), 4))
    const glow = attribute('glow', 'vec4')
    const edge = attribute('uv', 'vec2').x.mul(2).sub(1).abs()
    const core = smoothNode(1, 0, edge)
      .pow(2.2)
      .add(smoothNode(0.25, 0, edge).mul(0.6))
    this.mesh = new THREE.Mesh(g, glowMaterial(glow.rgb.mul(float(3)), glow.a.mul(core)))
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 30
  }

  update(dt: number, at: THREE.Vector3, speed: number, eye: THREE.Vector3) {
    const { power, tint } = this
    if (this.count > 0 && at.distanceTo(this.at[0]) > 6) this.count = 0
    this.wait -= dt
    if (this.wait <= 0 || this.count === 0) {
      // Drop a point about fifty times a second.
      this.at.unshift((this.at.pop() as THREE.Vector3).copy(at))
      power.copyWithin(1, 0, POINTS - 1)
      tint.copyWithin(1, 0, POINTS - 1)
      this.count = Math.min(POINTS, this.count + 1)
      this.wait = 0.02
    }
    this.at[0].copy(at)
    power[0] = smoothstep(8.6, 15, speed)
    tint[0] = smoothstep(11, 24, speed)
    for (let i = 1; i < this.count; i++) power[i] *= Math.exp(-2.2 * dt)

    const pos = this.mesh.geometry.attributes.position as THREE.BufferAttribute
    const glow = this.mesh.geometry.attributes.glow as THREE.BufferAttribute
    const along = new THREE.Vector3()
    const side = new THREE.Vector3()
    for (let i = 0; i < POINTS; i++) {
      const k = Math.min(i, this.count - 1)
      const p = this.at[Math.max(0, k)]
      along.copy(this.at[Math.max(0, k - 1)]).sub(this.at[Math.min(this.count - 1, k + 1)])
      side.copy(eye).sub(p).cross(along).normalize()
      if (side.lengthSq() < 0.5) side.set(0, 1, 0)
      const age = i / (POINTS - 1)
      const half = (this.width / 2) * lerp(1, 0.25, age)
      // Seen from behind, the ribbon runs right past the lens. Let it fade before it fills the picture.
      const near = smoothstep(2, 4.2, eye.distanceTo(p))
      const a = i < this.count ? power[k] * (1 - age) ** 1.5 * clamp(i / 3, 0, 1) * near : 0
      for (const e of [0, 1]) {
        const s = e ? half : -half
        pos.setXYZ(i * 2 + e, p.x + side.x * s, p.y + side.y * s, p.z + side.z * s)
        glow.setXYZW(i * 2 + e, lerp(SLOW.r, FAST.r, tint[k]), lerp(SLOW.g, FAST.g, tint[k]), lerp(SLOW.b, FAST.b, tint[k]), a)
      }
    }
    pos.needsUpdate = glow.needsUpdate = true
  }
}
