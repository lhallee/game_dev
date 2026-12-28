/** What was drawn in one frame, grouped by what it belongs to. */
export interface DrawCount {
  what: string
  /** `main` is the picture itself. The rest are shadows, reflections, and whatever else needs the scene drawn again. */
  pass: string
  draws: number
  triangles: number
}

/**
 * Runs in the page: draws one more frame and notes everything the renderer is
 * asked to draw. Groups by the names of objects, so name what you add.
 */
export async function countDraws(): Promise<DrawCount[]> {
  const w = window as any
  const { renderer, camera, root, scene } = w.__gf.game.service('render')
  const { info } = renderer
  const rows = new Map<string, DrawCount>()
  const tidy = (s: string) => s.replace(/[:/#@-]?\d[\d.,:x-]*$/g, '').trim()
  const label = (o: any) => {
    const names: string[] = []
    for (let p = o; p && p !== root && !p.isScene; p = p.parent) if (p.name) names.unshift(tidy(p.name))
    const path = names.filter((n, i) => n && n !== names[i - 1])
    return path.slice(0, 2).join(' > ') || `(unnamed ${o.type}, ${o.material?.name || o.material?.type || 'no material'})`
  }
  const passOf = (call: any, o: any) => {
    if (!call) return 'other'
    if (o.isQuadMesh || call.scene?.isQuadMesh || o.geometry?.name === 'QuadGeometry') return 'screen'
    if (call.camera === camera) return 'main'
    const name = String(call.renderTarget?.texture?.name || call.renderTarget?.depthTexture?.name || '')
    return /shadow/i.test(name) || call.camera?.isOrthographicCamera ? 'shadow' : name || 'other'
  }
  const own = info.update
  info.update = function (this: unknown, o: any, count: number, instances: number) {
    // Plants know better themselves. The GPU decides how many there are.
    if (o.parent?.userData.census) return own.call(info, o, count, instances)
    const [what, pass] = [label(o), passOf(info.currentCall, o)]
    const key = `${what}|${pass}`
    let row = rows.get(key)
    if (!row) rows.set(key, (row = { what, pass, draws: 0, triangles: 0 }))
    row.draws++
    row.triangles += (count / 3) * instances
    return own.call(info, o, count, instances)
  }
  try {
    await w.__gfShow(1)
  } finally {
    info.update = own
  }
  const counted: Promise<DrawCount[]>[] = []
  scene.traverse((o: any) => o.userData.census && counted.push(o.userData.census()))
  return [...rows.values(), ...(await Promise.all(counted)).flat()]
}

const big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)))

/** A table of the heaviest things, with totals for each pass. */
export function formatCount(rows: readonly DrawCount[], most = 24): string {
  const sum = (list: readonly DrawCount[]) =>
    list.reduce((s, r) => ({ draws: s.draws + r.draws, triangles: s.triangles + r.triangles }), { draws: 0, triangles: 0 })
  const passes = [...new Set(rows.map((r) => r.pass))].map((pass) => ({ pass, ...sum(rows.filter((r) => r.pass === pass)) }))
  passes.sort((a, b) => b.triangles - a.triangles)
  const all = sum(rows)
  const line = (draws: number, triangles: number, text: string) =>
    `${big(draws).padStart(7)} draws ${big(triangles).padStart(7)} triangles  ${text}`
  const by = new Map<string, DrawCount[]>()
  for (const r of rows) by.set(r.what, [...(by.get(r.what) ?? []), r])
  const things = [...by].map(([what, list]) => ({ what, list, ...sum(list) })).sort((a, b) => b.triangles - a.triangles)
  return [
    line(all.draws, all.triangles, 'in all'),
    ...passes.map((p) => line(p.draws, p.triangles, `for ${p.pass}`)),
    '',
    ...things
      .slice(0, most)
      .map((t) => line(t.draws, t.triangles, `${t.what}  (${t.list.map((r) => `${r.pass} ${big(r.triangles)}`).join(', ')})`)),
    ...(things.length > most ? [`  ... and ${things.length - most} lighter things`] : []),
  ].join('\n')
}
