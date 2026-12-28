import * as THREE from 'three/webgpu'
import type { Environment } from './environment.ts'
import { CloudPass } from './sky/clouds.ts'
import { createSkyDome } from './sky/dome.ts'
import { type N, normalView, property, screenUV, texture, uniform, vec2, vec4 } from './tsl.ts'

/** Things on this layer show in the main view but not in planar reflections. Use it for grass, dust, and other fine detail. */
export const DETAIL_LAYER = 2

/** How much of a pixel's reflection already comes from a planar mirror, so screen-space reflections leave it alone. */
export const planarShare: N = property('float', 'PlanarShare')

export interface MirrorOptions {
  /** Image size relative to the screen. */
  resolution?: number
  /** Meters below the surface that still show. Hides gaps where waves dip, at the cost of a little of what's underneath. */
  clipBias?: number
  /** How strongly surface bumps bend the image. */
  distortion?: number
  /** Beyond this distance the mirror turns off and the surface shows the sky instead. */
  maxDistance?: number
  /** Keep it on even when the quality level turns reflections off, for a mirror the scene is about. */
  always?: boolean
}

/**
 * A flat mirror: still water, ice, polished floors. It draws the world again
 * from below the surface, so unlike screen-space reflections it shows things
 * that are off screen. It costs about as much as the scene it reflects, so use
 * one at a time.
 *
 *     const water = new THREE.Mesh(plane, material)
 *     material.traits.mirror = render.addMirror(water)
 *
 * The surface keeps its own roughness, normals, and Fresnel. The mirror only
 * replaces what it sees where it would have seen the sky. The object's local +Y is the mirror's facing.
 */
export class PlanarReflection {
  readonly object: THREE.Object3D
  readonly camera = new THREE.PerspectiveCamera()
  readonly target: THREE.RenderTarget
  readonly options: Required<MirrorOptions>
  /** Other objects to leave out of the image. The surface itself always is. */
  readonly hide: THREE.Object3D[] = []
  private readonly on = uniform(0)
  private readonly facing = uniform(new THREE.Vector3(0, 1, 0))
  private readonly spread = uniform(new THREE.Vector2(1, 1))
  private dome!: THREE.Mesh
  private clouds: CloudPass | null = null
  private readonly image: N

  /** @internal Use `render.addMirror`. */
  constructor(object: THREE.Object3D, env: Environment, cloudSteps: number, options: MirrorOptions = {}) {
    this.object = object
    this.options = { resolution: 0.5, clipBias: 0.02, distortion: 0.6, maxDistance: 900, always: false, ...options }
    this.target = new THREE.RenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.target.texture.name = 'Mirror'
    this.image = texture(this.target.texture)
    this._setSky(env, cloudSteps)
  }

  /** @internal The main sky draws clouds from the main camera's own cloud image, so a mirror needs its own sky. */
  _setSky(env: Environment, cloudSteps: number) {
    this.disposeSky()
    this.clouds = cloudSteps > 0 && !env.image ? new CloudPass(env, this.camera, Math.max(10, Math.round(cloudSteps * 0.6)), 0.3) : null
    this.dome = createSkyDome(env, { disks: true, stars: true, haze: true, clouds: this.clouds?.texture ?? true })
  }
  private disposeSky() {
    this.clouds?.dispose()
    ;(this.dome?.material as THREE.Material | undefined)?.dispose()
    this.dome?.geometry.dispose()
  }

  /**
   * What the surface reflects here: color in rgb and, in a, whether the mirror
   * is active. `normal` is in view space.
   */
  sample(normal: N = normalView, rough: N = null): N {
    const bend = normal.xy.sub(this.facing.xy).mul(this.spread).mul(this.options.distortion)
    const uv = vec2(screenUV.x.oneMinus(), screenUV.y).sub(bend)
    // Rough surfaces blur what they reflect. Smaller copies of the image are already blurred.
    const tap = rough ? this.image.sample(uv).level(rough.mul(rough).mul(0.7).add(rough.mul(0.3)).mul(9)) : this.image.sample(uv).level(0)
    return vec4(tap.rgb, this.on)
  }

  /** @internal */
  _render(
    renderer: THREE.WebGPURenderer,
    scene: THREE.Scene,
    main: THREE.PerspectiveCamera,
    mainDome: THREE.Object3D | null,
    enabled: boolean,
    size: THREE.Vector2,
  ) {
    this.on.value = 0
    const { object, camera, options } = this
    if (!(enabled || options.always) || !object.visible) return
    object.updateWorldMatrix(true, false)
    point.setFromMatrixPosition(object.matrixWorld)
    normal.set(0, 1, 0).transformDirection(object.matrixWorld)
    eye.setFromMatrixPosition(main.matrixWorld)
    const above = normal.dot(tmp.subVectors(eye, point))
    if (above <= 0 || !inView(object, main, options.maxDistance)) return

    // Mirror the camera's position and axes across the plane.
    reflectAcross(eye, point, normal)
    main.getWorldDirection(ahead)
    ahead.reflect(normal)
    up.set(0, 1, 0).applyQuaternion(main.getWorldQuaternion(q)).reflect(normal)
    camera.position.copy(eye)
    camera.up.copy(up)
    camera.lookAt(tmp.addVectors(eye, ahead))
    camera.near = main.near
    camera.far = main.far
    camera.coordinateSystem = main.coordinateSystem
    ;(camera as any)._reversedDepth = (main as any)._reversedDepth
    camera.projectionMatrix.copy(main.projectionMatrix)
    camera.updateMatrixWorld()
    plane
      .setFromNormalAndCoplanarPoint(normal, tmp.copy(point).addScaledVector(normal, -options.clipBias))
      .applyMatrix4(camera.matrixWorldInverse)
    clipToPlane(camera.projectionMatrix, plane, (main as any)._reversedDepth === true)
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()

    const w = Math.max(1, Math.round(size.x * options.resolution))
    const h = Math.max(1, Math.round(size.y * options.resolution))
    this.target.setSize(w, h)
    ;(this.facing.value as THREE.Vector3).copy(normal).transformDirection(main.matrixWorldInverse)
    ;(this.spread.value as THREE.Vector2).set(main.projectionMatrix.elements[0], -main.projectionMatrix.elements[5])

    const hidden = [object, ...this.hide, ...(mainDome ? [mainDome] : [])].filter((o) => o.visible)
    for (const o of hidden) o.visible = false
    this.dome.position.copy(main.position)
    this.dome.scale.setScalar(main.far * 0.5)
    if (mainDome) scene.add(this.dome)
    const before = renderer.getRenderTarget()
    renderer.setRenderTarget(this.target)
    renderer.render(scene, camera)
    renderer.setRenderTarget(before)
    this.dome.removeFromParent()
    for (const o of hidden) o.visible = true
    this.on.value = 1
  }

  dispose() {
    this.target.dispose()
    this.disposeSky()
  }
}

/**
 * Tilt a camera's near plane so it lies along `plane` (in view space, facing
 * the side to keep). Everything behind it is cut away without extra shader work.
 */
export function clipToPlane(projection: THREE.Matrix4, plane: THREE.Plane, reversed: boolean) {
  const e = projection.elements
  const { x, y, z } = plane.normal
  const w = plane.constant
  // The far corner opposite the plane, scaled so its depth is 1. It must stay inside the visible range.
  const qx = (Math.sign(x) + e[8]) / e[0]
  const qy = (Math.sign(y) + e[9]) / e[5]
  const far = e[14] / (reversed ? e[10] : e[10] + 1)
  const s = 1 / Math.max(1e-5, x * qx + y * qy - z + w / far)
  if (reversed) {
    // Depth is 1 on the near plane and falls to 0, so the third row is w minus the plane.
    e[2] = -x * s
    e[6] = -y * s
    e[10] = -1 - z * s
    e[14] = -w * s
  } else {
    e[2] = x * s
    e[6] = y * s
    e[10] = z * s
    e[14] = w * s
  }
}

function reflectAcross(p: THREE.Vector3, on: THREE.Vector3, n: THREE.Vector3) {
  p.addScaledVector(n, -2 * n.dot(tmp.subVectors(p, on)))
}

function inView(o: THREE.Object3D, cam: THREE.PerspectiveCamera, far: number): boolean {
  const mesh = o as THREE.Mesh
  if (!mesh.geometry) return true
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere()
  sphere.copy(mesh.geometry.boundingSphere as THREE.Sphere).applyMatrix4(o.matrixWorld)
  if (sphere.distanceToPoint(tmp.setFromMatrixPosition(cam.matrixWorld)) > far) return false
  frustum.setFromProjectionMatrix(
    m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
    cam.coordinateSystem,
    (cam as any)._reversedDepth,
  )
  return frustum.intersectsSphere(sphere)
}

const point = new THREE.Vector3()
const normal = new THREE.Vector3()
const eye = new THREE.Vector3()
const ahead = new THREE.Vector3()
const up = new THREE.Vector3()
const tmp = new THREE.Vector3()
const q = new THREE.Quaternion()
const plane = new THREE.Plane()
const sphere = new THREE.Sphere()
const frustum = new THREE.Frustum()
const m4 = new THREE.Matrix4()
