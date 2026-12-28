import { noiseAt, SurfaceMaterial, styleUniforms } from '@gf/render'
import {
  abs,
  attribute,
  clamp,
  cross,
  dFdx,
  dFdy,
  dot,
  Fn,
  float,
  floor,
  fract,
  fwidth,
  length,
  max,
  mix,
  type N,
  normalGeometry,
  normalView,
  positionGeometry,
  positionView,
  positionViewDirection,
  property,
  screenCoordinate,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import { type FaceData, MAX_MARKS } from '../model/face.ts'
import { PATTERNS, type PatternName } from '../model/mesh.ts'
import { drawFace, type FaceNodes } from './face-shader.ts'

/** Read a value from the object being drawn, so every character can share one material. */
const perObject = <T>(first: T, read: (o: any) => T): N => uniform(first as any).onObjectUpdate(({ object }: any) => read(object))

const KEYS = [
  'eye',
  'lid',
  'iris',
  'irisLeft',
  'glint',
  'glintLeft',
  'brow',
  'browInk',
  'lash',
  'mouth',
  'lip',
  'blush',
  'age',
  'shadow',
  'nose',
  'look',
  'mood',
  'talk',
  'tone',
] as const

function faceNodes(): FaceNodes {
  const at = (k: (typeof KEYS)[number]) => perObject(new THREE.Vector4(), (o) => (o.userData.face as FaceData)[k])
  const mark = (k: 'markA' | 'markB', i: number) => perObject(new THREE.Vector4(), (o) => (o.userData.face as FaceData)[k][i])
  return {
    ...(Object.fromEntries(KEYS.map((k) => [k, at(k)])) as unknown as Record<(typeof KEYS)[number], N>),
    markA: Array.from({ length: MAX_MARKS }, (_, i) => mark('markA', i)),
    markB: Array.from({ length: MAX_MARKS }, (_, i) => mark('markB', i)),
  }
}

/** Color added on top of everything, for hit flashes, freezing, and poison. rgb and strength. */
const flash = () => perObject(new THREE.Vector4(), (o) => o.userData.flash ?? ZERO)
const ZERO = new THREE.Vector4()
/** How much of the body is left (w), and the color its edge burns in. */
const fading = () => perObject(new THREE.Vector4(0, 0, 0, 1), (o) => o.userData.fade ?? WHOLE)
const WHOLE = new THREE.Vector4(0, 0, 0, 1)
const grain = (): N => fract(sin(dot(screenCoordinate.xy, vec2(12.9898, 78.233))).mul(43758.5453))

/**
 * Bodies nearer to the camera than this many meters thin out, or someone's
 * back fills the picture whenever the camera has no room to step away. 0 keeps
 * them whole, as films need for a view over a shoulder.
 */
export const lens = uniform(0)
const beforeLens = (): N => length(positionView).greaterThan(lens.mul(mix(0.45, 1, grain())))

/** Bodies dissolve in patches with a crisp, glowing rim. `patch` is noise, 0..1. */
function dissolve(patch: N, f: N) {
  const at = patch.mul(0.86).add(grain().mul(0.14))
  const left = f.w.mul(1.06).sub(at)
  return {
    mask: left.greaterThan(0),
    rim: f.xyz
      .mul(smoothstep(0.07, 0, left))
      .mul(step(f.w, 0.999))
      .mul(styleUniforms.keyLuminance.mul(0.3)),
  }
}

/** Light bleeding under skin. Red travels farthest, but only a few millimeters: more, and dark skin glows like embers. */
const SKIN_SCATTER = vec3(0.34, 0.13, 0.085)
const SKIN_DEPTH = 0.009

const occlusion = (ao: N): N => mix(ao, 1, 0.42)

let faceMaterial: SurfaceMaterial | null = null
/** One material draws every face. What differs between people comes from the object. */
export function getFaceMaterial(): SurfaceMaterial {
  if (faceMaterial) return faceMaterial
  const m = new SurfaceMaterial({
    side: THREE.DoubleSide,
    traits: { rim: 0.8, scatter: SKIN_SCATTER, scatterDepth: SKIN_DEPTH, translucency: vec3(0) },
  })
  const tint = attribute('tint', 'vec3')
  const extra = attribute('extra', 'vec2')
  const f = flash()
  const nodes = faceNodes()
  // The face is drawn once, for its color. Its glow and roughness are left here for later stages to pick up.
  const rest = property('vec4', 'faceRest')
  m.colorNode = Fn(() => {
    const face = drawFace(nodes, attribute('face', 'vec3'), tint)
    rest.assign(vec4(face.glow, face.rough))
    return vec4(mix(face.color.mul(occlusion(extra.y)), f.xyz, f.w.mul(0.6)), 1)
  })()
  m.roughnessNode = rest.w
  m.metalnessNode = float(0)
  // The sky's reflection would turn dark skin gray and wash out the eyes, whose highlights are painted.
  m.specularIntensityNode = mix(0.3, 0.16, smoothstep(0.5, 0.3, rest.w))
  const d = dissolve(noiseAt(positionGeometry.xy.mul(2.6)).x, fading())
  m.maskNode = d.mask.and(beforeLens())
  m.maskShadowNode = d.mask
  m.emissiveNode = rest.xyz.add(f.xyz.mul(f.w).mul(styleUniforms.keyLuminance.mul(0.12))).add(d.rim)
  m.aoNode = extra.y
  m.name = 'gf-face'
  return (faceMaterial = m)
}

const is = (pattern: N, name: PatternName): N => step(abs(pattern.sub(PATTERNS.indexOf(name))), 0.5)

/** Color, roughness, and bump for the surface patterns of clothes, hair, skin, and armor. */
export function surfaceLook(o: { tint: N; surf: N; p: N; n: N; uv: N }) {
  const { tint, surf, p, n } = o
  const pattern = surf.z
  // Project patterns along the direction the surface faces, in the pose it was built in, so they stick to cloth as it moves.
  const an = abs(n)
  const q = mix(mix(p.xy, p.zy, step(an.z, an.x)), p.xz, step(max(an.x, an.z), an.y))
  const broad = noiseAt(q.mul(1.7))
  const fine = noiseAt(q.mul(9))
  // Detail fades as it approaches the size of a pixel.
  const texel = max(fwidth(q.x), fwidth(q.y))
  const near = (size: number): N => smoothstep(size * 0.6, size * 0.18, texel)

  let col = tint.mul(broad.x.sub(0.5).mul(0.16).add(1))
  let rough = surf.x
  let bump: N = float(0)

  const threads = sin(q.x.mul(2600)).mul(sin(q.y.mul(2600)))
  const weave = is(pattern, 'weave')
  col = col.mul(mix(1, threads.mul(0.09).add(1), weave.mul(near(0.0024))))
  col = col.mul(mix(1, fine.y.sub(0.5).mul(0.2).add(1), weave))

  const knit = is(pattern, 'knit')
  const row = q.y.mul(150)
  const stitch = abs(fract(q.x.mul(120).add(abs(fract(row).sub(0.5)).mul(0.9))).sub(0.5)).mul(2)
  col = col.mul(mix(1, mix(0.72, 1.06, smoothstep(0.1, 0.6, stitch)), knit.mul(near(0.007)).mul(0.7)))

  const leather = is(pattern, 'leather')
  const grain = noiseAt(q.mul(5.5)).z
  col = col.mul(mix(1, mix(0.8, 1.07, smoothstep(0.05, 0.5, grain)).mul(fine.x.mul(0.3).add(0.85)), leather))
  rough = rough.add(leather.mul(fine.y.sub(0.5).mul(0.3)))
  bump = bump.add(leather.mul(grain).mul(0.0007).mul(near(0.012)))

  const fur = is(pattern, 'fur')
  const strands = noiseAt(vec2(q.x.mul(22).add(broad.y.mul(3)), q.y.mul(4.5))).x
  col = col.mul(mix(1, mix(0.55, 1.28, smoothstep(0.28, 0.72, strands)), fur))
  bump = bump.add(fur.mul(strands).mul(0.006).mul(near(0.03)))

  const metal = is(pattern, 'metal')
  const scratch = noiseAt(vec2(q.x.mul(3), q.y.mul(40))).y
  rough = rough.add(metal.mul(fine.x.sub(0.45).mul(0.34).add(scratch.sub(0.5).mul(0.2))))
  col = col.mul(mix(1, fine.y.mul(0.35).add(0.8), metal))

  const bone = is(pattern, 'bone')
  const cracks = noiseAt(vec2(q.x.mul(7), q.y.mul(2.2))).x
  col = col.mul(mix(1, mix(0.66, 1.06, smoothstep(0.32, 0.55, cracks)), bone))

  const scale = is(pattern, 'scale')
  const su = o.uv.mul(vec2(26, 60))
  const cell = vec2(fract(su.x.add(floor(su.y).mul(0.5))), fract(su.y))
  const plate = smoothstep(0.5, 0.2, abs(cell.x.sub(0.5))).mul(smoothstep(0, 0.35, cell.y))
  col = col.mul(mix(1, mix(0.5, 1.12, plate), scale))
  bump = bump.add(scale.mul(plate).mul(0.004))

  return { color: col, rough: clamp(rough, 0.05, 1), bump, pattern }
}

/** Bright band across hair, the way it's painted in animation: it follows the locks and breaks up into teeth. */
function hairShine(st: N, tint: N): N {
  const q0 = dFdx(positionView)
  const q1 = dFdy(positionView)
  const s0 = dFdx(st)
  const s1 = dFdy(st)
  const nv = normalView
  const T = cross(q1, nv).mul(s0.y).add(cross(nv, q0).mul(s1.y))
  const along = T.div(max(T.length(), 1e-6))
  // A light that sits above the viewer keeps the band at the same height as you circle around.
  const H = positionViewDirection.add(vec3(0.06, 0.62, 0)).normalize()
  const id = floor(st.x)
  const across = abs(fract(st.x).mul(2).sub(1))
  const teeth = noiseAt(vec2(st.x.mul(2.3).add(id.mul(0.37)), id.mul(0.71)), 1)
    .x.sub(0.5)
    .mul(0.42)
    .add(across.mul(0.1))
  const t = dot(along, H).add(teeth).add(0.05)
  const band = smoothstep(0.17, 0.06, abs(t))
  const second = smoothstep(0.07, 0.02, abs(t.add(0.36))).mul(0.3)
  const lum = dot(tint, vec3(0.3, 0.6, 0.1))
  // Pale hair shines nearly white. Black hair only lifts to a cool gray, or it stops looking black.
  const light = mix(tint.mul(2.4).add(vec3(0.022, 0.024, 0.034)), vec3(1, 0.985, 0.96), smoothstep(0.02, 0.75, lum).mul(0.5))
  return light.mul(band.add(second)).mul(mix(0.85, 0.42, smoothstep(0.1, 0.8, lum)))
}

let bodyMaterial: SurfaceMaterial | null = null
/** One material draws all clothes, hair, skin, and armor. Vertex colors say which is which. */
export function getBodyMaterial(): SurfaceMaterial {
  if (bodyMaterial) return bodyMaterial
  bodyMaterial = makeBodyMaterial(attribute('tint', 'vec3'))
  bodyMaterial.name = 'gf-body'
  return bodyMaterial
}

export function makeBodyMaterial(tint: N): SurfaceMaterial {
  const surf = attribute('surf', 'vec4')
  const extra = attribute('extra', 'vec2')
  const st = uv()
  const f = flash()
  const look = surfaceLook({ tint, surf, p: positionGeometry, n: normalGeometry, uv: st })
  const skin = is(surf.z, 'skin')
  const hair = is(surf.z, 'hair')
  const strand = noiseAt(vec2(st.x.mul(3.1), st.y.mul(0.22)), 0)
    .x.sub(0.5)
    .mul(0.42)
    .add(1)
  const hairColor = tint.mul(strand).add(hairShine(st, tint))
  const base = mix(mix(look.color, tint, skin), hairColor, hair)
  const m = new SurfaceMaterial({
    side: THREE.DoubleSide,
    traits: {
      rim: 1,
      scatter: SKIN_SCATTER.mul(skin),
      scatterDepth: SKIN_DEPTH,
      translucency: tint.mul(surf.w).mul(0.8),
      // The underside of a lock is the second half of the way around it. Lying on the head, it's in the dark.
      covered: max(extra.x.negate(), 0).mul(step(0.5, fract(st.x))),
    },
  })
  const lit = base.mul(occlusion(extra.y))
  m.colorNode = vec4(mix(lit, f.xyz, f.w.mul(0.6)), 1)
  m.roughnessNode = look.rough
  // The painted band is the shine of hair. A reflection of the sky on top would turn black hair gray, and wash out an animal's eyes.
  const eye = smoothstep(0.2, 0.12, surf.x).mul(surf.y.oneMinus())
  m.specularIntensityNode = mix(mix(mix(1, 0.3, skin), 0.18, hair), 0.3, eye)
  m.metalnessNode = surf.y
  const d = dissolve(noiseAt(positionGeometry.xy.mul(2.6)).x, fading())
  m.maskNode = d.mask.and(beforeLens())
  m.maskShadowNode = d.mask
  m.emissiveNode = tint
    .mul(max(extra.x, 0))
    .add(f.xyz.mul(f.w).mul(styleUniforms.keyLuminance.mul(0.12)))
    .add(d.rim)
  m.aoNode = extra.y
  return m
}
