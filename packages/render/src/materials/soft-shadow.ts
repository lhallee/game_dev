import * as THREE from 'three/webgpu'
import {
  abs,
  clamp,
  dot,
  Fn,
  float,
  If,
  interleavedGradientNoise,
  ivec2,
  max,
  type N,
  normalWorld,
  reference,
  renderGroup,
  screenCoordinate,
  sign,
  step,
  texture,
  uniform,
  vec2,
  vec3,
  vogelDiskSample,
} from '../tsl.ts'

/** Meters of blur for each meter between a surface and what shades it. The real sun gives 0.009, which reads as hard. */
const softness = uniform(0.03)
const frame = uniform(0)

/** @internal Call once per frame. `amount` is `Environment.sunSoftness`, already widened by clouds. */
export function updateSoftShadows(amount: number, count: number) {
  softness.value = amount
  frame.value = count % 32
}

/** Beyond this gap in meters, shadows stop getting softer. Wider searches turn noisy. */
const FARTHEST = 10
const LOOKS = 9
const TAPS = 14

/**
 * A shadow filter for sunlight: crisp where an object touches the ground,
 * softer the farther the shadow falls. First it looks for what is in the way,
 * then it blurs by how far away that is. Needs temporal antialiasing to settle
 * its grain.
 */
export function softSunShadow({
  depthTexture,
  shadowCoord,
  shadow,
}: {
  depthTexture: THREE.DepthTexture
  shadowCoord: N
  shadow: THREE.DirectionalLightShadow
}): N {
  const ref = (name: string, type: string, o: object): N => reference(name, type, o).setGroup(renderGroup)
  const width = ref('right', 'float', shadow.camera).mul(2)
  const span = ref('far', 'float', shadow.camera).sub(ref('near', 'float', shadow.camera))
  const size = ref('mapSize', 'vec2', shadow).x
  const matrix = ref('matrix', 'mat4', shadow)
  const toward = depthTexture.compareFunction === THREE.GreaterEqualCompare ? 1 : -1
  return Fn(() => {
    const texel = width.div(size).toVar()
    const row = (k: 'x' | 'y' | 'z') => vec3(matrix.element(0)[k], matrix.element(1)[k], matrix.element(2)[k])
    // A tilted surface changes depth across the blur. Follow its plane, or it would shade itself.
    const facing = dot(normalWorld, row('z')).mul(span)
    const slope = vec2(dot(normalWorld, row('x')), dot(normalWorld, row('y')))
      .mul(width)
      .negate()
      .div(max(abs(facing), 0.15).mul(sign(facing)))
      .toVar()
    const at = (o: N) => vec3(shadowCoord.xy.add(vec2(o.x, o.y.negate()).div(width)), shadowCoord.z.add(dot(slope, o).div(span)))
    const turn = interleavedGradientNoise(screenCoordinate.xy.add(frame.mul(5.588238))).mul(Math.PI * 2)
    const search = max(softness.mul(FARTHEST), texel.mul(2.5)).toVar()
    const gap = float(0).toVar()
    const hits = float(0).toVar()
    for (let i = 0; i < LOOKS; i++) {
      const p = at(vogelDiskSample(i, LOOKS, turn).mul(search)).toVar()
      const g = texture(depthTexture)
        .load(ivec2(p.xy.mul(size)))
        .sub(p.z)
        .mul(span)
        .mul(toward)
        .toVar()
      const hit = step(0.004, g)
      gap.addAssign(g.mul(hit))
      hits.addAssign(hit)
    }
    const lit = float(1).toVar()
    If(hits.greaterThan(0), () => {
      const blur = clamp(gap.div(hits).mul(softness), texel.mul(1.1), search).toVar()
      lit.assign(0)
      for (let i = 0; i < TAPS; i++) {
        const p = at(vogelDiskSample(i, TAPS, turn).mul(blur))
        lit.addAssign(texture(depthTexture, p.xy).compare(p.z))
      }
      lit.divAssign(TAPS)
    })
    return lit
  })()
}

/** Splits that give the first cascade the last few meters around the viewer, where contact shadows are seen. */
export function shadowSplits(cascades: number, _near: number, _far: number, out: number[]) {
  for (let i = 1; i <= cascades; i++) out.push((i / cascades) ** 2.5)
}

/** Shift each cascade's lookups by its own pixel size: enough to stop surfaces shading themselves, and no more. */
export function fitShadowBias(shadow: THREE.DirectionalLightShadow) {
  const c = shadow.camera
  const texel = (c.right - c.left) / shadow.mapSize.x
  shadow.normalBias = texel * 1.6
  shadow.bias = -(texel * 0.8) / (c.far - c.near)
}
