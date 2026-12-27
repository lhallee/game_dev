import '@gf/combat/movesets/index'
import { movesets } from '@gf/combat'
import '../src/clips/index.ts'
import { findAct } from '../src/play/acts.ts'
import { clips } from '../src/clip/clip.ts'
let n = 0
for (const [id, s] of movesets) {
  const out: string[] = []
  for (const [name, m] of Object.entries((s as any).moves)) {
    const mm = m as any
    const c = mm.anim ? findAct(mm.anim, id) : null
    out.push(`${name}[${mm.anim}]->${c?.name ?? '-'}${mm.volumes?.length ? '' : ' (no volumes)'}`)
    n++
  }
  console.log(id, JSON.stringify((s as any).weapon), '\n  ', out.join('\n   '))
}
console.log(n, 'moves', clips.size, 'clips')
