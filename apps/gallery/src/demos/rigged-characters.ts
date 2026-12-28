import { creatureAsset, isCreature, type LookDef, looks, perform } from '@gf/anim'
import { CAST } from '@gf/anim/cast'
import { SurfaceMaterial } from '@gf/render'
import * as THREE from 'three/webgpu'
import { demo } from '../demo.ts'

const query = new URLSearchParams(location.search)
/** Names of looks. A game's own come along with `&who=miller&with=games/my-game/src/looks.ts`. */
const who = query.get('who')?.split(',')
const faces = query.get('face')?.split(',') ?? ['neutral']

/** Meters that somebody takes up from side to side. */
function breadth(def: LookDef, height: number) {
  if (!isCreature(def)) return 0.78
  const asset = creatureAsset(def)
  return asset.kind === 'beast' ? Math.max(asset.plan.size * 1.1, height * 0.8) : height * 0.65
}

export default demo({
  title: 'Rigged characters',
  about: 'A cast made entirely from data: bodies, faces, hair, and layered clothes, all skinned to one skeleton.',
  techniques: ['rigged-characters', 'rim-lighting', 'subsurface-scattering'],
  setup({ game, render, look }) {
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2),
      new SurfaceMaterial({ color: '#8f9a86', roughness: 0.95 }),
    )
    ground.receiveShadow = true
    render.add(ground)

    const names = who ?? Object.keys(CAST)
    const defs = names.map((name) => {
      const def = looks.get(name)
      if (!def) throw new Error(`Nobody looks like "${name}". There are: ${[...looks.keys()].join(', ')}. Add a game's own with &with=games/my-game/src/looks.ts`)
      return def
    })
    const cast = defs.map((def, i) => {
      const body = perform(def, { seed: i + 1 })
      body.express(faces[i % faces.length])
      body.update(0)
      render.add(body.object)
      return body
    })
    const portraits = who !== undefined && !defs.some(isCreature)
    if (portraits) {
      // Everyone's eyes at the same height, whoever is tall or small.
      const eyes = new THREE.Vector3()
      cast.forEach((body, i) => {
        body.position.set((i - (cast.length - 1) / 2) * 0.5, 1.585 - body.socket('eyes', eyes).y, 0)
      })
      look([Number(query.get('x') ?? -0.35), 1.63, -Math.max(1.9, 0.25 + cast.length * 1.1)], [0, 1.57, 0], Number(query.get('fov') ?? 14))
    } else {
      // As for a group photo: too many for one row, and the taller ones stand behind.
      const tall = cast.map((b) => b.height).sort((a, b) => a - b)
      const middle = cast.length > 8 ? tall[cast.length >> 1] : Number.POSITIVE_INFINITY
      let wide = 0
      let deep = 0
      for (const back of [false, true]) {
        const row = cast.flatMap((body, i) => (body.height >= middle === back ? [{ body, room: breadth(defs[i], body.height) }] : []))
        const width = row.reduce((sum, r) => sum + r.room, 0)
        let x = -width / 2
        for (const { body, room } of row) {
          body.position.set(x + room / 2, 0, back ? deep : 0)
          if (body.look && isCreature(looks.get(body.look) as LookDef)) body.yaw = 0.75
          x += room
          deep = back ? deep : Math.max(deep, 0.6 + room * 0.7)
        }
        wide = Math.max(wide, width)
      }
      const fov = Number(query.get('fov') ?? 26)
      const half = Math.tan((fov / 2) * (Math.PI / 180))
      const high = Math.max(...tall)
      // Whoever stands closest to the camera needs the most room.
      const far = Math.max((wide / 2 + 0.1) / (half * (innerWidth / innerHeight)), (high * 0.62) / half) + deep * 0.5
      look([-far * 0.12, high * 0.5 + far * 0.09, -far], [0, high * 0.5, 0], fov)
    }
    for (const body of cast) body.teleported()
    game.system('update', 0, 'page:cast', (dt) => {
      for (const body of cast) body.update(dt)
    })

    const e = render.environment
    e.setTimeOfDay(10)
    e.sunDirection.set(-0.62, 0.52, -0.6).normalize()
    e.rebuildSky()
  },
})
