import type { DemoContext } from '../../demo.ts'
import { placeHiker } from './hiker.ts'

/** Where a landscape page looks from. Each part can be changed in the address: `at=x,z`, `up`, `yaw`, `pitch`, `fov`. */
export interface Viewpoint {
  at: [x: number, z: number]
  /** Meters above the ground or the water, whichever is higher. */
  up: number
  /** Compass bearing in degrees: 0 is north, 90 is east. */
  yaw: number
  /** Rise over run. */
  pitch: number
  fov?: number
}

export const params = new URLSearchParams(location.search)
export const num = (key: string, or: number) => Number(params.get(key) ?? or)
/** What to wait for: all of it for a picture, or enough to look around while the rest fades in. */
export const enough = { everything: params.has('shot') }

/** Load a spot and look out from it. The land module must be installed. Returns where the camera stands. */
export async function lookFrom(
  { game, render, look }: DemoContext,
  v: Viewpoint,
): Promise<{ x: number; y: number; z: number; yaw: number }> {
  const land = game.service('land')
  const [x, z] = params.get('at')?.split(',').map(Number) ?? v.at
  const yaw = (num('yaw', v.yaw) * Math.PI) / 180
  await land.load(x, z, 60)
  const y = Math.max(land.heightAt(x, z), land.waterAt(x, z) ?? -1e9) + num('up', v.up)
  look([x, y, z], [x + Math.sin(yaw) * 100, y + num('pitch', v.pitch) * 100, z - Math.cos(yaw) * 100], num('fov', v.fov ?? 60))
  render.focus.set(NaN, 0, 0)
  return { x, y, z, yaw }
}

/** Put the traveler a few steps ahead of the camera and to one side, looking out over the land. Leave them out with `&person=0`. */
export function hikerAhead({ game, render }: DemoContext, eye: { x: number; z: number; yaw: number }, ahead = 6.5, side = -1.7) {
  if (!num('person', 1)) return
  const x = eye.x + Math.sin(eye.yaw) * ahead + Math.cos(eye.yaw) * side
  const z = eye.z - Math.cos(eye.yaw) * ahead + Math.sin(eye.yaw) * side
  placeHiker(render, 'traveler', x, game.service('land').heightAt(x, z), z, -eye.yaw - 0.25)
}
