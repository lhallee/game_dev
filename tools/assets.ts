/**
 * Bring outside assets into a game, with their licenses recorded.
 *
 *   pnpm assets search polyhaven "mossy rock"         find textures, models, or HDRIs
 *   pnpm assets get polyhaven mossy_rock --game x      download into games/x/public/assets
 *   pnpm assets get ambientcg Rock035 --game x --res 2k
 *   pnpm assets add ~/Downloads/hero.vrm --game x --license CC-BY-4.0 --author "Name" --source https://...
 *   pnpm assets list --game x                         what's in use and under which license
 *
 * Poly Haven and ambientCG publish everything as CC0. Anything else needs
 * --license, so a game can always show where its assets came from.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { unzipSync } from 'fflate'
import { main, pickGame, UserError } from './lib/games.ts'

interface Credit {
  id: string
  kind: 'material' | 'model' | 'sky' | 'character' | 'motion' | 'sound' | 'image' | 'other'
  title: string
  author: string
  license: string
  source: string
  files: string[]
}

// Poly Haven asks API users to identify the tool making requests.
const headers = { 'User-Agent': 'game-factory-assets/1.0' }

async function get(url: string): Promise<Response> {
  let r: Response
  try {
    r = await fetch(url, { headers, signal: AbortSignal.timeout(60_000) })
  } catch (err) {
    throw new UserError(
      `Couldn't reach ${new URL(url).host} (${(err as Error).message}). In a cloud session, add it to the environment's allowed hosts.`,
    )
  }
  if (r.status === 403)
    throw new UserError(`${new URL(url).host} refused the request. In a cloud session, add it to the environment's allowed hosts.`)
  if (!r.ok) throw new UserError(`${url} answered ${r.status}`)
  return r
}
const json = async (url: string) => (await get(url)).json() as Promise<any>
const bytes = async (url: string) => new Uint8Array(await (await get(url)).arrayBuffer())

const libraries = {
  polyhaven: {
    async search(words: string) {
      const all = await json('https://api.polyhaven.com/assets')
      const want = words.toLowerCase().split(/\s+/).filter(Boolean)
      return Object.entries<any>(all)
        .map(([id, a]) => ({ id, a, text: `${id} ${a.name} ${(a.tags ?? []).join(' ')} ${(a.categories ?? []).join(' ')}`.toLowerCase() }))
        .filter((x) => want.every((w) => x.text.includes(w)))
        .sort((x, y) => (y.a.download_count ?? 0) - (x.a.download_count ?? 0))
        .slice(0, 25)
        .map((x) => `${x.id.padEnd(34)} ${['sky', 'material', 'model'][x.a.type].padEnd(9)} ${x.a.name}`)
    },
    async get(id: string, res: string): Promise<{ credit: Omit<Credit, 'files'>; files: [string, Uint8Array][] }> {
      const [info, files] = await Promise.all([json(`https://api.polyhaven.com/info/${id}`), json(`https://api.polyhaven.com/files/${id}`)])
      const credit = {
        id,
        kind: (['sky', 'material', 'model'] as const)[info.type as 0],
        title: info.name,
        author: Object.keys(info.authors ?? {}).join(', '),
        license: 'CC0-1.0',
        source: `https://polyhaven.com/a/${id}`,
      }
      const at = (o: any) => o?.[res] ?? o?.['2k'] ?? o?.['1k']
      const out: [string, Uint8Array][] = []
      if (credit.kind === 'sky') out.push(['sky.hdr', await bytes(at(files.hdri).hdr.url)])
      else if (credit.kind === 'model') {
        const g = at(files.gltf).gltf
        out.push([`${id}.gltf`, await bytes(g.url)])
        for (const [path, f] of Object.entries<any>(g.include ?? {})) out.push([path, await bytes(f.url)])
      } else {
        const maps: [string, string][] = [
          ['Diffuse', 'albedo.jpg'],
          ['nor_gl', 'normal.jpg'],
          ['arm', 'arm.jpg'],
          ['Displacement', 'height.jpg'],
        ]
        for (const [key, name] of maps) {
          const f = at(files[key])?.jpg ?? at(files[key])?.png
          if (f) out.push([name, await bytes(f.url)])
        }
      }
      return { credit, files: out }
    },
  },
  ambientcg: {
    async search(words: string) {
      const r = await json(`https://ambientcg.com/api/v2/full_json?limit=25&sort=popular&q=${encodeURIComponent(words)}`)
      return (r.foundAssets ?? []).map(
        (a: any) => `${a.assetId.padEnd(34)} ${String(a.dataType).toLowerCase().padEnd(9)} ${a.displayName ?? ''}`,
      )
    },
    async get(id: string, res: string): Promise<{ credit: Omit<Credit, 'files'>; files: [string, Uint8Array][] }> {
      const zip = unzipSync(await bytes(`https://ambientcg.com/get?file=${id}_${res.toUpperCase()}-JPG.zip`))
      const names: [RegExp, string][] = [
        [/_Color\.jpg$/, 'albedo.jpg'],
        [/_NormalGL\.jpg$/, 'normal.jpg'],
        [/_Roughness\.jpg$/, 'roughness.jpg'],
        [/_AmbientOcclusion\.jpg$/, 'ao.jpg'],
        [/_Metalness\.jpg$/, 'metalness.jpg'],
        [/_Displacement\.jpg$/, 'height.jpg'],
      ]
      const files: [string, Uint8Array][] = []
      for (const [name, data] of Object.entries(zip)) {
        const hit = names.find(([re]) => re.test(name))
        if (hit) files.push([hit[1], data])
      }
      return {
        credit: { id, kind: 'material', title: id, author: 'ambientCG', license: 'CC0-1.0', source: `https://ambientcg.com/a/${id}` },
        files,
      }
    },
  },
}

const kinds: Record<string, Credit['kind']> = {
  '.glb': 'model',
  '.gltf': 'model',
  '.fbx': 'model',
  '.vrm': 'character',
  '.bvh': 'motion',
  '.hdr': 'sky',
  '.exr': 'sky',
  '.ogg': 'sound',
  '.mp3': 'sound',
  '.wav': 'sound',
  '.webp': 'image',
  '.png': 'image',
  '.jpg': 'image',
}

main(async () => {
  const { values: o, positionals: p } = parseArgs({
    allowPositionals: true,
    options: {
      game: { type: 'string' },
      res: { type: 'string', default: '2k' },
      license: { type: 'string' },
      author: { type: 'string' },
      source: { type: 'string' },
      name: { type: 'string' },
    },
  })
  const [command, ...rest] = p
  const library = (name: string | undefined) => {
    const l = libraries[name as keyof typeof libraries]
    if (!l) throw new UserError(`Pick a library: ${Object.keys(libraries).join(' or ')}`)
    return l
  }
  if (command === 'search') {
    const found = await library(rest[0]).search(rest.slice(1).join(' '))
    console.log(found.length ? found.join('\n') : 'Nothing matched. Try fewer or broader words.')
    return
  }

  const game = pickGame(o.game)
  const dir = join(game.dir, 'public/assets')
  const creditsFile = join(dir, 'credits.json')
  const credits: Credit[] = existsSync(creditsFile) ? JSON.parse(readFileSync(creditsFile, 'utf8')) : []
  const save = (c: Credit) => {
    const next = [...credits.filter((x) => x.id !== c.id), c].sort((a, b) => a.id.localeCompare(b.id))
    writeFileSync(creditsFile, `${JSON.stringify(next, null, 2)}\n`)
  }

  if (command === 'get') {
    const id = rest[1]
    if (!id) throw new UserError('Which asset? Find ids with: pnpm assets search <library> <words>')
    const { credit, files } = await library(rest[0]).get(id, o.res)
    if (!files.length) throw new UserError(`${id} has no files at ${o.res}.`)
    let size = 0
    for (const [name, data] of files) {
      const path = join(dir, id, name)
      if (!path.startsWith(join(dir, id))) throw new Error(`Unsafe path in download: ${name}`)
      mkdirSync(join(path, '..'), { recursive: true })
      writeFileSync(path, data)
      size += data.length
    }
    save({ ...credit, files: files.map(([n]) => `${id}/${n}`) })
    console.log(
      `${credit.title} (${credit.kind}, ${credit.license}): ${files.length} files, ${(size / 1e6).toFixed(1)} MB, in ${join(dir, id)}`,
    )
    return
  }
  if (command === 'add') {
    const file = rest[0]
    if (!file || !existsSync(file)) throw new UserError(`No file at ${file ?? '(nothing given)'}`)
    if (!o.license) throw new UserError("Say what license it's under with --license, for example CC0-1.0, CC-BY-4.0, or Owned.")
    const id = (o.name ?? basename(file, extname(file))).toLowerCase().replace(/[^a-z0-9]+/g, '-')
    const name = `${id}${extname(file).toLowerCase()}`
    mkdirSync(join(dir, id), { recursive: true })
    copyFileSync(file, join(dir, id, name))
    save({
      id,
      kind: kinds[extname(file).toLowerCase()] ?? 'other',
      title: o.name ?? basename(file),
      author: o.author ?? '',
      license: o.license,
      source: o.source ?? '',
      files: [`${id}/${name}`],
    })
    console.log(`Added ${id}/${name} (${(statSync(file).size / 1e6).toFixed(1)} MB)`)
    return
  }
  if (command === 'list') {
    if (!credits.length) console.log(`${game.title} uses no outside assets. Everything is generated.`)
    for (const c of credits) console.log(`${c.id.padEnd(30)} ${c.kind.padEnd(10)} ${c.license.padEnd(12)} ${c.author}  ${c.source}`)
    return
  }
  throw new UserError('Commands: search, get, add, list. See the top of tools/assets.ts for examples.')
})
