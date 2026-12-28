import { creatureAsset, isCreature, type LookDef, looks, type Performer, perform } from '@gf/anim'
import { CAST } from '@gf/anim/cast'
import { DEG } from '@gf/core'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'
import { portraitStudio } from './lib/anim-studio.ts'

const query = new URLSearchParams(location.search)
/** Names of looks. A game's own come along with `&who=miller&with=games/my-game/src/looks.ts`. */
const who = query.get('who')?.split(',')
const faces = query.get('face')?.split(',') ?? ['neutral']
/** `&whole` shows a few people from head to toe as well, and `&turn=150` shows everyone from another side. */
const whole = query.has('whole')
const turn = Number(query.get('turn') ?? 0) * DEG
/** How far animals turn from the camera, toward the middle of the picture, so that their length shows. */
const TURN = 0.75

type Triple = [number, number, number]
interface Shot {
  from: Triple
  at: Triple
  fov: number
}

export default demo({
  title: 'Rigged characters',
  about: 'A cast made entirely from data: bodies, faces, hair, and layered clothes, all skinned to one skeleton.',
  techniques: ['rigged-characters', 'rim-lighting', 'subsurface-scattering'],
  // A moment when nobody blinks.
  shotAt: 3.2,
  setup(ctx) {
    const { game, render, look } = ctx
    const defs = (who ?? Object.keys(CAST)).map((name) => {
      const def = looks.get(name)
      if (!def)
        throw new Error(
          `Nobody looks like "${name}". There are: ${[...looks.keys()].join(', ')}. Add a game's own with &with=games/my-game/src/looks.ts`,
        )
      return def
    })
    const cast = defs.map((def, i) => {
      const body = perform(def, { seed: i + 1 })
      body.express(faces[i % faces.length])
      body.update(0)
      render.add(body.object)
      return body
    })
    const shot = who && !whole && !defs.some(isCreature) ? portraits(cast) : group(cast, defs)
    for (const body of cast) body.yaw += turn
    look(shot.from, shot.at, shot.fov)
    portraitStudio(ctx, { ...shot, aspect: innerWidth / innerHeight })
    for (const body of cast) body.teleported()
    game.system('update', 0, 'page:cast', (dt) => {
      for (const body of cast) body.update(dt)
    })
  },
})

// The camera looks toward +Z, so the left of the picture is toward +X.

/** Faces close up, all eyes at the same height, whoever is tall or small. */
function portraits(cast: Performer[]): Shot {
  const eyes = new THREE.Vector3()
  cast.forEach((body, i) => {
    body.position.set(((cast.length - 1) / 2 - i) * 0.5, 1.585 - body.socket('eyes', eyes).y, 0)
  })
  return {
    from: [Number(query.get('x') ?? -0.35), 1.63, -Math.max(1.9, 0.25 + cast.length * 1.1)],
    at: [0, 1.57, 0],
    fov: Number(query.get('fov') ?? 14),
  }
}

/** Everyone from head to toe. When there are too many for one row, the taller ones stand behind. */
function group(cast: Performer[], defs: LookDef[]): Shot {
  const tall = cast.map((b) => b.height).sort((a, b) => a - b)
  const middle = cast.length > 8 ? tall[cast.length >> 1] : Number.POSITIVE_INFINITY
  let wide = 0
  let near = 0
  let deep = 0
  const placed: { body: Performer; x: number; back: boolean }[] = []
  for (const back of [false, true]) {
    const row = cast.flatMap((body, i) => (body.height >= middle === back ? [{ body, ...extent(defs[i], body) }] : []))
    const width = row.reduce((sum, r) => sum + r.head + r.tail, 0)
    let x = -width / 2
    for (const { body, head, tail, front, turns } of row) {
      const toRight = x + (head + tail) / 2 <= 1e-3
      placed.push({ body, x: x + (toRight ? tail : head), back })
      if (turns) body.yaw = toRight ? TURN : -TURN
      x += head + tail
      if (back) continue
      near = Math.max(near, front)
      deep = Math.max(deep, front + 0.75)
    }
    wide = Math.max(wide, width)
  }
  const fov = Number(query.get('fov') ?? 26)
  const half = Math.tan((fov / 2) * DEG)
  const high = Math.max(...tall)
  const far = Math.max((wide / 2 + 0.15) / (half * (innerWidth / innerHeight)), (high * 0.62) / half) + near
  // Distance draws the back row together. Spread it, so that its faces stay between the shoulders in front.
  for (const { body, x, back } of placed) body.position.set(-x * (back ? 1 + deep / far : 1), 0, back ? deep : 0)
  return { from: [0, high * 0.5 + far * 0.11, -far], at: [0, high * 0.5, 0], fov }
}

/** Meters that somebody takes up on the side they turn to, on the other side, and toward the camera. */
function extent(def: LookDef, body: Performer) {
  const asset = isCreature(def) ? creatureAsset(def) : undefined
  if (asset?.kind !== 'beast') {
    const side = asset ? body.height * 0.33 : 0.39
    return { head: side, tail: side, front: 0.35, turns: !!asset }
  }
  const shape = asset.level(0)
  shape.computeBoundingBox()
  const { min, max } = shape.boundingBox as THREE.Box3
  const [s, c] = [Math.sin(TURN), Math.cos(TURN)]
  const x = Math.max(-min.x, max.x)
  return { head: -min.z * s + x * c * 0.5, tail: max.z * s + x * c * 0.5, front: -min.z * c + x * s * 0.5, turns: true }
}
