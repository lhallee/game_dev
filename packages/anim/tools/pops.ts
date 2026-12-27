/**
 * Finds joints that snap: the largest turn of each bone between two frames of
 * a clip, against its neighbors in time.
 *
 *   node packages/anim/tools/pops.ts [names]
 */
import { type Clip, clips } from '../src/clip/clip.ts'
import '../src/clips/index.ts'
import { BODY_BONES, HUMAN_BONES } from '../src/bones.ts'
import { POSE_SIZE, restPose } from '../src/rig/pose.ts'

/** Frames where a bone turns much farther than just before and just after. */
export function pops(c: Clip, limit = 40): string[] {
  const n = c.frames
  const out: string[] = []
  const pose = Array.from({ length: n }, (_, i) =>
    Float32Array.from(c.sample(c.loop ? (i / n) * c.length : (i / (n - 1)) * c.length, restPose())),
  )
  const turn = (a: Float32Array, b: Float32Array, k: number) =>
    (2 * Math.acos(Math.min(1, Math.abs(a[k] * b[k] + a[k + 1] * b[k + 1] + a[k + 2] * b[k + 2] + a[k + 3] * b[k + 3]))) * 180) / Math.PI
  for (let b = 0; b < BODY_BONES; b++) {
    const d: number[] = []
    for (let i = 1; i < n; i++) d.push(turn(pose[i - 1], pose[i], b * 4))
    d.forEach((v, i) => {
      const near = Math.max(d[i - 1] ?? 0, d[i + 1] ?? 0)
      if (v > limit && v > near * 1.8 + 8)
        out.push(`${HUMAN_BONES[b]} turns ${v.toFixed(0)} deg at frame ${i + 1}/${n} (neighbors ${near.toFixed(0)})`)
    })
  }
  void POSE_SIZE
  return out
}

if (import.meta.main) {
  const names = process.argv[2]?.split(',') ?? [...clips.keys()]
  let bad = 0
  for (const name of names) {
    const c = clips.get(name)
    if (!c) throw new Error(`No clip "${name}"`)
    const p = pops(c)
    if (p.length) {
      bad++
      console.log(`${name}: ${p.slice(0, 4).join('; ')}`)
    }
  }
  console.log(`${names.length} clips, ${bad} with pops`)
}
