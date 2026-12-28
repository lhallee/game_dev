/**
 * What a crowd costs the processor, without a browser:
 *
 *   node packages/anim/tools/crowd.ts [people] [look,look]
 *
 * People walk about in a square of 60 meters while someone watches from its
 * edge. Prints milliseconds of processor time per frame, which stays honest on
 * a busy machine.
 */
import '../../../tools/lib/help.ts'
import { Game, MemoryStorage, Rng, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import { animModule } from '../src/module.ts'
import { Look } from '../src/stage/look.ts'
import { fakeRender } from './film.ts'
import { people } from './names.ts'

const [count = '60', names = people().join(',')] = process.argv.slice(2)
const looks = names.split(',')
const game = new Game({ id: 'crowd', storage: new MemoryStorage() })
game.provide('render' as never, fakeRender() as never)
await game.use(animModule())
await game.service('anim').prepare(looks)

const { world } = game
const rng = new Rng('crowd')
const walkers = Array.from({ length: Number(count) }, (_, i) => {
  const e = world.spawn(Transform(), Motor(), Look({ id: looks[i % looks.length] }))
  const t = world.need(e, Transform)
  t.position.set(rng.range(-28, 28), 0, rng.range(-55, 1))
  return { t, m: world.need(e, Motor), yaw: rng.range(0, 6), turn: rng.range(-0.5, 0.5), speed: rng.chance(0.3) ? 0 : rng.range(1, 3) }
})
game.system('fixed', 0, 'walk', (dt) => {
  for (const w of walkers) {
    w.yaw += w.turn * dt
    w.m.velocity.set(-Math.sin(w.yaw) * w.speed, 0, -Math.cos(w.yaw) * w.speed)
    w.m.grounded = true
    w.t.position.addScaledVector(w.m.velocity, dt)
    w.t.quaternion.set(0, Math.sin(w.yaw / 2), 0, Math.cos(w.yaw / 2))
  }
})
// Everyone gets a body, and the code gets warm.
game.advance(6)
const frames = 600
const before = process.cpuUsage()
game.advance(frames / 60)
const { user } = process.cpuUsage(before)
console.log(`${count} people: ${(user / 1000 / frames).toFixed(2)} ms of processor time per frame`)
