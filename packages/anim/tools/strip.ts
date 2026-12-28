/**
 * Contact sheet of motion, drawn in software. One row per clip, time left to right.
 *
 *   node packages/anim/tools/strip.ts out.png "walk,run" [cast] [frames] [view]
 *
 * Clips and people that a game has defined work as well: put `--import ./games/my-game/src/looks.ts` after `node`.
 * `view` is front, side, back, or a number of degrees around the character.
 * Append `:0.2-0.6` to a clip name to look at part of it. `DETAIL=1` draws the full model and `SIZE=300` makes cells larger.
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { Quaternion, Vector3 } from 'three'
import type { Clip } from '../src/clip/clip.ts'
import { restPose } from '../src/rig/pose.ts'
import { motion } from './names.ts'
import { posed, puppet } from './pose.ts'
import { Raster, type RasterMesh } from './raster.ts'

export function strip(
  out: string,
  list: Clip[],
  o: {
    who?: string
    frames?: number
    view?: number
    range?: [number, number][]
    size?: [number, number]
    prop?: (p: ReturnType<typeof puppet>) => RasterMesh[]
    zoom?: number
  } = {},
) {
  const { who = 'swordsman', frames = 10, view = 35 } = o
  const p = puppet(who, Number(process.env.DETAIL ?? 0.5))
  const [cw, ch] = o.size ?? [150, 200]
  const r = new Raster(cw * frames, ch * list.length)
  const pose = restPose()
  const H = p.model.body.height
  list.forEach((c, row) => {
    const [a, b] = o.range?.[row] ?? [0, c.length]
    p.cloth.reset()
    const dt = 1 / 60
    let time = c.loop ? a - c.length : a
    const settle = () => {
      const [x, y, z, turn] = c.travelAt(time)
      const at = new Vector3(x, y, -z)
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn)
      p.rig.setPose(c.sample(time, pose))
      p.rig.solve()
      p.rig.write()
      p.cloth.step(p.rig, at, q, dt, undefined, 0)
      return { at, q }
    }
    for (let i = 0; i < frames; i++) {
      const want = c.loop ? a + ((b - a) * i) / frames : a + ((b - a) * i) / (frames - 1)
      let s = settle()
      while (time < want - 1e-4) {
        time = Math.min(want, time + dt)
        s = settle()
      }
      const th = (view * Math.PI) / 180
      const d = 5.6 * (H / 1.7) * (o.zoom ?? 1)
      const g = [...posed(p, new Vector3(), s.q), ...(o.prop?.(p) ?? [])]
      const cy = 0.92 * (H / 1.7)
      r.draw(g, { from: [-Math.sin(th) * d, cy + 0.5, -Math.cos(th) * d], at: [0, cy, 0], fov: 25 }, [i * cw, row * ch, cw, ch])
    }
  })
  writeFileSync(out, r.png())
}

if (import.meta.main) {
  const [out = 'strip.png', names = 'walk', who = 'swordsman', frames = '10', view = 'side'] = process.argv.slice(2)
  const range: [number, number][] = []
  const list = names.split(',').map((n) => {
    const [name, part] = n.split(':')
    const c = motion(name)
    range.push(part ? (part.split('-').map(Number) as [number, number]) : [0, c.length])
    return c
  })
  const angle = ({ front: 0, side: 90, back: 180, three: 40 } as Record<string, number>)[view] ?? Number(view)
  const size = Number(process.env.SIZE ?? 200)
  strip(out, list, { who, frames: Number(frames), view: angle, range, size: [Math.round(size * 0.75), size] })
}
