import type * as THREE from 'three/webgpu'
import {
  Fn,
  float,
  fract,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  type N,
  normalGeometry,
  normalLocal,
  positionGeometry,
  positionPrevious,
  screenCoordinate,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from './tsl.ts'

/** What a vertex knows about the plant, rock, or prop it belongs to. */
export interface InstanceContext {
  /** Where the instance touches the ground, in shader world space. */
  root: N
  scale: N
  /** Random number per instance, 0..1. */
  seed: N
  /** Color multiplier. */
  tint: N
  /** A 0..1 dial whose meaning the model decides: dryness, age, char. */
  state: N
  /** Turn a vector from model axes to world axes. Doesn't scale. */
  turn(v: N): N
  /** True while working out where the vertex was last frame, for motion vectors. */
  before: boolean
  /** True where only its shadow is drawn. */
  shadow: boolean
}

/**
 * Moves a model's vertices: wind, billboarding, growth. Return the offset from
 * the instance's root in world axes and meters, and optionally a world-space normal.
 * Put one in `material.userData.place`. It works for scattered instances and
 * for single meshes made with `placeMesh`.
 */
export type PlaceVertex = (i: InstanceContext) => N | { position: N; normal: N }

/** Per-instance values for fragment shaders: `rgb` tint and `a` state. */
export const instanceTint: N = /* @__PURE__ */ varyingProperty('vec4', 'gfInstanceTint')
/** Per-instance values for fragment shaders: x fade in, y fade out, z seed, w scale. */
export const instanceInfo: N = /* @__PURE__ */ varyingProperty('vec4', 'gfInstanceInfo')

/** @internal Slides the dots about from frame to frame when something will average them. */
export const ditherShift: N = /* @__PURE__ */ uniform(0)

/** Even noise for dissolving between levels of detail. */
export const ditherNoise = (): N => fract(fract(screenCoordinate.xy.add(ditherShift).dot(vec2(0.06711056, 0.00583715))).mul(52.9829189))

/** Drop pixels so that a level fading out and the next one fading in fill each other's gaps exactly. */
export const fadeMask = (): N => {
  const n = ditherNoise()
  return n.lessThan(instanceInfo.x).and(n.greaterThanEqual(instanceInfo.y))
}

const standard: PlaceVertex = (i) => i.turn(positionGeometry).mul(i.scale)

/** @internal Give a material a vertex stage driven by `source`. `finish` converts world space to what the mesh expects. */
export function placeVertices(
  material: any,
  source: () => { context: Omit<InstanceContext, 'before'>; fade: N },
  finish: { position(p: N): N; normal(n: N): N; previous(p: N): N },
) {
  const hook: PlaceVertex = material.userData.place ?? standard
  material.positionNode = Fn((builder: any) => {
    const { context, fade } = source()
    const run = (before: boolean) => {
      const r = hook({ ...context, before }) as any
      return r?.position ? r : { position: r, normal: null }
    }
    const now = run(false)
    if (builder.needsPreviousData()) positionPrevious.assign(finish.previous(context.root.add(run(true).position)))
    if (builder.hasGeometryAttribute('normal')) normalLocal.assign(finish.normal(now.normal ?? context.turn(normalGeometry)))
    instanceTint.assign(vec4(context.tint, context.state))
    instanceInfo.assign(vec4(fade, context.seed, context.scale))
    return finish.position(context.root.add(now.position))
  })()
}

/**
 * Prepare a material with `userData.place` for an ordinary mesh, such as one
 * hero tree. Set `mesh.userData.seed`, `tint`, and `state` to vary it.
 */
export function placeMesh<M extends THREE.Material>(source: M): M {
  const material = source.clone() as any
  material.userData = { ...source.userData }
  const seed = uniform(0).onObjectUpdate(({ object }: any) => object.userData.seed ?? 0.5)
  const state = uniform(0).onObjectUpdate(({ object }: any) => object.userData.state ?? 0)
  placeVertices(
    material,
    () => ({
      context: {
        root: modelWorldMatrix.mul(vec4(0, 0, 0, 1)).xyz,
        scale: float(1),
        seed,
        tint: vec3(1),
        state,
        turn: (v: N) => modelWorldMatrix.mul(vec4(v, 0)).xyz,
        shadow: false,
      },
      fade: vec2(1, 0),
    }),
    {
      position: (p) => modelWorldMatrixInverse.mul(vec4(p, 1)).xyz,
      normal: (n) => modelWorldMatrixInverse.mul(vec4(n, 0)).xyz.normalize(),
      previous: (p) => modelWorldMatrixInverse.mul(vec4(p, 1)).xyz,
    },
  )
  return material
}
