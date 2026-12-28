/** A photographer's studio: one sweep of floor and wall without an edge, and light on whoever stands in it. */
import { DEG } from '@gf/core'
import { noiseAt, SurfaceMaterial } from '@gf/render'
import {
  dot,
  length,
  lights,
  max,
  mix,
  type N,
  normalize,
  positionLocal,
  smoothstep,
  transformNormalToView,
  vec2,
  vec3,
} from '@gf/render/tsl'
import * as THREE from 'three/webgpu'
import type { DemoContext } from '../../demo.ts'

export interface SweepOptions {
  color: N
  /** Radius of the level part in meters. Around it, the floor curves up into a wall. */
  floor?: number
  /** Height of the wall. */
  high?: number
}

/** The floor and the wall around it. */
export function sweep({ render }: DemoContext, { color, floor = 9, high = 9 }: SweepOptions): THREE.Mesh {
  const bend = high * 0.45
  const profile = [new THREE.Vector2(0.001, 0), new THREE.Vector2(floor * 0.45, 0), new THREE.Vector2(floor, 0)]
  for (let i = 1; i <= 12; i++) {
    const a = (i / 12) * 90 * DEG
    profile.push(new THREE.Vector2(floor + bend * Math.sin(a), bend - bend * Math.cos(a)))
  }
  profile.push(new THREE.Vector2(floor + bend, high))
  const m = new SurfaceMaterial({ roughness: 0.88, specularIntensity: 0.35, side: THREE.DoubleSide, traits: { rim: 0 } })
  m.colorNode = color
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 72), m)
  mesh.receiveShadow = true
  render.add(mesh)
  return mesh
}

export interface PortraitStage {
  /** Where the camera stands and what it looks at. */
  from: [number, number, number]
  at: [number, number, number]
  /** Vertical field of view in degrees. */
  fov: number
  /** Width over height of the picture. */
  aspect: number
  /** Painted on the backdrop: behind them, and in the corners. */
  color?: string
  dark?: string
}

/**
 * For portraits and group photos: a painted canvas, lightest behind the middle
 * of the picture. The main light comes from the side of the camera, and a cool
 * one from behind draws a bright edge around everybody.
 */
export function portraitStudio(ctx: DemoContext, o: PortraitStage) {
  const { game, render } = ctx
  const eye = new THREE.Vector3(...o.from)
  const ahead = new THREE.Vector3(...o.at).sub(eye)
  const far = ahead.length()
  ahead.normalize()
  const right = new THREE.Vector3().crossVectors(ahead, new THREE.Vector3(0, 1, 0)).normalize()
  const up = new THREE.Vector3().crossVectors(right, ahead)

  // How far a place is from the middle of the picture, as the camera sees it. Half a picture is 1.
  const half = Math.tan((o.fov * DEG) / 2)
  const to = normalize(positionLocal.sub(vec3(eye.x, eye.y, eye.z)))
  const on = (v: THREE.Vector3) => dot(to, vec3(v.x, v.y, v.z))
  const z = max(on(ahead), 0.05)
  const q = vec2(
    on(right)
      .div(z)
      .div(half * o.aspect),
    on(up).div(z).div(half).sub(0.12),
  )
  const cloud = noiseAt(positionLocal.xy.add(positionLocal.zz).mul(0.021)).x.sub(0.5)
  const lit = smoothstep(1.35, 0.05, length(q).add(cloud.mul(0.16)))
  const [bright, dark] = [new THREE.Color(o.color ?? '#606872'), new THREE.Color(o.dark ?? '#121519')]
  const room = sweep(ctx, {
    color: mix(vec3(dark.r, dark.g, dark.b), vec3(bright.r, bright.g, bright.b), lit.pow(1.5)),
    floor: Math.max(9, far * 1.25),
    high: Math.max(9, far * 1.1),
  })
  const m = room.material as SurfaceMaterial
  // Lit as if it were level everywhere, or the bend would show as a bright band.
  m.normalNode = transformNormalToView(vec3(0, 1, 0))

  const e = render.environment
  e.setTimeOfDay(10)
  e.sunDirection
    .copy(right)
    .multiplyScalar(-0.64)
    .addScaledVector(new THREE.Vector3(0, 1, 0), 0.62)
    .addScaledVector(ahead, -0.5)
    .normalize()
  // A softer lamp than the sun, and less light from all around, so that faces have a bright and a dark side.
  e.sunSoftness = 0.05
  e.clouds.cover = 0
  e.skyTint.setRGB(1.06, 0.86, 0.66)
  e.lightTint.setRGB(1.3, 1.34, 1.38)
  render.skyLightGain = 0.62
  e.rebuildSky()

  const edge = new THREE.DirectionalLight('#c4d8ff', 0)
  edge.position
    .copy(right)
    .multiplyScalar(0.6)
    .add(new THREE.Vector3(0, 0.62, 0))
    .addScaledVector(ahead, 0.72)
  render.add(edge, edge.target)
  // Nothing would stop it from shining through people onto the floor.
  ;(m as unknown as { lightsNode: N }).lightsNode = lights([render.sun])
  game.system('update', 0, 'page:studio', () => {
    edge.intensity = e.keyIntensity * 0.4
  })
  return room
}
