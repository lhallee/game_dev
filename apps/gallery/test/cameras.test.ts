import { Game, MemoryStorage, Transform } from '@gf/core'
import { cameraModule, movementModule, type Pose, playerModule } from '@gf/movement'
import { physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { CameraTour, GIANT, VIEWS } from '../src/demos/lib/camera-tour.ts'
import { buildPlayground } from '../src/demos/lib/playground.ts'

/** Whether a point is on a 16:9 screen. */
function onScreen(view: Pose, p: Vector3): boolean {
  const l = p.clone().sub(view.position).applyQuaternion(view.quaternion.clone().invert())
  const k = Math.tan((view.fov * Math.PI) / 360)
  return l.z < -0.05 && Math.abs(l.y / -l.z / k) < 1 && Math.abs(l.x / -l.z / k) < 16 / 9
}

it('every camera on the tour shows what it is meant to show', async () => {
  const game = new Game({ id: 'tour', storage: new MemoryStorage() })
  await game.use(physicsModule(), movementModule(), cameraModule(), playerModule())
  const { player } = buildPlayground(game)
  const tour = new CameraTour(game, player)
  const cam = game.service('camera')
  const middle = (who: number, height: number) => {
    const p = game.world.need(who, Transform).viewPosition
    return new Vector3(p.x, p.y + height, p.z)
  }
  const shows: Record<string, () => Vector3[]> = {
    'Lock on': () => [middle(player, 0.9), middle(tour.cast.rival, 1.3)],
    'Lock on, giant': () => [middle(player, 0.9), middle(tour.cast.giant, GIANT * 0.9)],
    'Boss introduction': () => [middle(tour.cast.giant, GIANT * 0.7)],
    'First person': () => [],
  }
  const seen: Record<string, [number, number]> = {}
  while (tour.index < VIEWS.length - 1 || seen['First person'][1] < 60) {
    game.tick(1 / 60, { draw: false })
    const { name } = VIEWS[tour.index]
    seen[name] ??= [0, 0]
    seen[name][1]++
    const points = shows[name]?.() ?? [middle(player, 0.9)]
    if (points.every((p) => onScreen(cam.steady, p))) seen[name][0]++
  }
  for (const view of VIEWS) {
    const [good, all] = seen[view.name]
    // The rest is time spent on the way from one view to the next.
    expect(good / all, view.name).toBeGreaterThan(0.7)
  }
  game.dispose()
})
