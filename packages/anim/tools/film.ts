/**
 * Film the module at work without a browser: a real game with physics, combat,
 * and AI runs headless, and frames of it are drawn in software.
 *
 *   node packages/anim/tools/film.ts out.png <scene> [from] [to] [frames] [view degrees] [distance]
 *
 * Scenes: the name of any enemy ('raider', 'pale-stalker'), of any look, or one
 * of the scripted ones below. `HERO=hunter` picks who fights them, and
 * `SIZE=260` sets the height of a frame. Good for judging poses, timing, and
 * contact. Judge materials and faces with `pnpm shot`. For a game's own looks
 * and enemies, put `--import ./games/my-game/src/looks.ts` after `node`.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { type Entity, Player, Transform } from '@gf/core'
import { Motor } from '@gf/movement'
import * as THREE from 'three'
import { Environment } from '../../render/src/environment.ts'
import '../../ai/src/enemies/samples.ts'
import '../../ai/src/life/samples.ts'
import { Arena } from '../../ai/src/lab/arena.ts'
import { Bot, skills } from '../../ai/src/lab/bot.ts'
import { creatureAsset } from '../src/creature/asset.ts'
import { isCreature, looks } from '../src/looks.ts'
import { type AnimService, animModule } from '../src/module.ts'
import { Look } from '../src/stage/look.ts'
import { creatures, people } from './names.ts'
import { Raster } from './raster.ts'
import { floorTiles, meshes } from './skinned.ts'

/** Enough of a renderer for bodies to be built and posed. */
export function fakeRender() {
  const root = new THREE.Group()
  return {
    root,
    view: { position: new THREE.Vector3(0, 1.6, 5), quaternion: new THREE.Quaternion(), fov: 40 },
    camera: { aspect: 1.6 },
    environment: new Environment(),
    add: (o: THREE.Object3D) => root.add(o),
    warm: async () => {},
  }
}

export interface Set {
  a: Arena
  anim: AnimService
  render: ReturnType<typeof fakeRender>
  hero: Entity
}
export async function openSet(o: { hero?: string | null; weapon?: string; at?: [number, number, number] } = {}): Promise<Set> {
  const a = await Arena.create({ seed: 5 })
  const { game } = a
  const render = fakeRender()
  game.provide('render' as never, render as never)
  // Weapons only need their shape here.
  game.provide('surfaces' as never, { mesh: (m: { geometry: THREE.BufferGeometry }) => new THREE.Mesh(m.geometry) } as never)
  await game.use(animModule())
  const anim = game.service('anim')
  let hero = -1
  if (o.hero !== null) {
    hero = a.spawnHero({ weapon: o.weapon ?? 'longsword', at: o.at ?? [0, 0, 4], hp: 200 })
    anim.dress(hero, o.hero ?? 'swordsman')
  }
  return { a, anim, render, hero }
}

type Scene = (s: Set) => ((t: number) => void) | void
export const scenes: Record<string, { set?: Parameters<typeof openSet>[0]; run: Scene }> = {}

if (import.meta.main) {
  const [out = 'film.png', name = 'raider', from = '0', to = '4', count = '12', view = '70', far = '8'] = process.argv.slice(2)
  const scene = scenes[name]
  const { HERO } = process.env
  if (HERO && !looks.has(HERO)) throw new Error(`Nobody is called "${HERO}". There are: ${people().join(', ')}`)
  const set = await openSet({ ...(HERO && { hero: HERO }), ...scene?.set })
  const { a, anim, render, hero } = set
  const { game } = a
  const { world } = game
  const each = scene?.run(set)
  let foe: Entity = -1
  if (!scene) {
    const { enemies } = await import('../../ai/src/enemies/define.ts')
    const look = looks.get(name)
    const body = look && isCreature(look) ? creatureAsset(look) : null
    // A look that no enemy wears yet borrows the mind of one that moves the same way.
    const mind = body?.kind !== 'beast' ? 'raider' : body.plan.wings.length ? 'dusk-wing' : 'ridge-wolf'
    const def = enemies.get(name) ?? (look && enemies.get(mind))
    if (!def)
      throw new Error(
        `No scene, enemy, or look called "${name}". Enemies: ${[...enemies.keys()].join(', ')}. Looks: ${[...people(), ...creatures()].join(', ')}`,
      )
    foe = a.ai.spawn(def.id, new THREE.Vector3(0, 0, -3), { target: hero } as never)
    const worn = def.id === name ? (def.look ?? '') : name
    anim.dress(foe, anim.has(worn) ? worn : 'swordsman', { scale: def.scale ?? 1 })
  }
  const bot = scene ? null : new Bot(game, hero, skills.expert, { flasks: 0, seed: 5 })
  const log: string[] = []
  const note = (n2: string) =>
    game.events.on(
      n2 as never,
      ((e: Record<string, unknown>) =>
        log.push(
          `${game.time.now?.toFixed?.(2) ?? ''} ${n2} ${JSON.stringify(e, (k, v) => (k === 'volumes' || k === 'spec' || k === 'at' ? undefined : typeof v === 'number' ? Math.round(v * 100) / 100 : v))}`,
        )) as never,
    )
  if (process.env.LOG)
    for (const x of [
      'combat:attack',
      'combat:attackEnd',
      'combat:reaction',
      'combat:hit',
      'combat:death',
      'combat:guard',
      'ai:act',
      'ai:mood',
      'move',
    ])
      note(x)
  const size = Number(process.env.SIZE ?? 200)
  const cw = Math.round(size * Number(process.env.WIDE ?? 1.25))
  const n1 = Number(count)
  const per = Math.min(n1, Math.floor(2400 / cw))
  const r = new Raster(cw * per, size * Math.ceil(n1 / per))
  const [t0, t1] = [Number(from), Number(to)]
  let shot = 0
  const mid = new THREE.Vector3()
  for (let i = 0; i <= t1 * 60 + 1 && shot < n1; i++) {
    const t = i / 60
    each?.(t)
    bot?.step(1 / 60)
    // What the camera looks at: whoever is on stage.
    mid.set(0, 0, 0)
    let k = 0
    world.each([Look, Transform], (_e, _l, tr) => {
      mid.add(tr.viewPosition)
      k++
    })
    if (k) mid.multiplyScalar(1 / k)
    let apart = 0
    world.each([Look, Transform], (_e, _l, tr) => {
      apart = Math.max(apart, tr.viewPosition.distanceTo(mid))
    })
    const th = (Number(view) * Math.PI) / 180
    const d = Math.max(Number(far), apart * 2.9)
    const eye = new THREE.Vector3(mid.x - Math.sin(th) * d, mid.y + 1.5 + d * 0.06, mid.z - Math.cos(th) * d)
    render.view.position.copy(eye)
    render.view.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, mid.clone().setY(mid.y + 0.9), new THREE.Vector3(0, 1, 0)))
    game.tick(1 / 60)
    if (t >= t0 + ((t1 - t0) * shot) / Math.max(1, n1 - 1) - 1e-6) {
      r.draw([...meshes(render.root), ...floorTiles(mid, 4)], { from: eye.toArray(), at: [mid.x, mid.y + 0.9, mid.z], fov: 30 }, [
        (shot % per) * cw,
        Math.floor(shot / per) * size,
        cw,
        size,
      ])
      shot++
    }
  }
  writeFileSync(out, r.png())
  if (log.length) console.log(log.join('\n'))
  void Player
  void Motor
  process.exit(0)
}
