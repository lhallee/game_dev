import { at, type Entity, Game, MemoryStorage, Player, Transform } from '@gf/core'
import { Layer, physicsModule } from '@gf/physics'
import { Vector3 } from 'three'
import { cameraModule, Motor, type MoveEvent, movementModule, playerModule } from '../src/index.ts'

/** A headless game with a player, a camera, and simulated input. */
export async function stage(o: { profile?: string; camera?: boolean; start?: [number, number, number] } = {}) {
  const game = new Game({ id: 'stage', storage: new MemoryStorage() })
  await game.use(physicsModule(), movementModule())
  if (o.camera !== false) await game.use(cameraModule())
  await game.use(playerModule())
  const physics = game.service('physics')
  const box = (center: [number, number, number], size: [number, number, number], layer: number = Layer.static) =>
    physics.addStatic({ kind: 'box', half: [size[0] / 2, size[1] / 2, size[2] / 2] }, new Vector3(...center), null, { layer })
  box([0, -1, 0], [400, 2, 400])
  const [x, y, z] = o.start ?? [0, 0.05, 0]
  const player: Entity = game.world.spawn(at(x, y, z), Player(), Motor({ profile: o.profile ?? 'hero' }))
  const events: MoveEvent[] = []
  game.events.on('move', (e) => void (e.entity === player && events.push(e)))
  const tap = (action: string, seconds = 0.05) => {
    game.input.press(action)
    game.advance(seconds)
    game.input.release(action)
  }
  game.advance(0.3)
  return {
    game,
    physics,
    box,
    player,
    events,
    tap,
    input: game.input,
    cam: game.maybe('camera') as NonNullable<ReturnType<Game['maybe']>> & import('../src/index.ts').CameraService,
    get m() {
      return game.world.need(player, Motor)
    },
    get feet() {
      return game.world.need(player, Transform).position
    },
    count: (kind: MoveEvent['kind']) => events.filter((e) => e.kind === kind).length,
  }
}
