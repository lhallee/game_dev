/**
 * Pack the brightest stars into `src/geo/star-catalog.ts`. Run once, with the
 * npm package d3-celestial unpacked somewhere:
 *   node packages/world/data/bake-stars.ts <path to d3-celestial/data>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const COUNT = 512
const dir = process.argv[2]
if (!dir) throw new Error('Pass the path to the data folder of the npm package d3-celestial')
const read = (name: string) => JSON.parse(readFileSync(`${dir}/${name}`, 'utf8'))
const names = read('starnames.json') as Record<string, { name: string; bayer: string; c: string }>
const stars = (
  read('stars.6.json').features as { id: number; properties: { mag: number; bv: string }; geometry: { coordinates: [number, number] } }[]
)
  .filter((f) => f.id > 0)
  .sort((a, b) => a.properties.mag - b.properties.mag)
  .slice(0, COUNT)

const bytes = new Uint8Array(COUNT * 6)
const v = new DataView(bytes.buffer)
const labels: string[] = []
stars.forEach((s, i) => {
  const [ra, dec] = s.geometry.coordinates
  v.setUint16(i * 6, Math.round((((ra + 360) % 360) / 360) * 65535))
  v.setInt16(i * 6 + 2, Math.round((dec / 90) * 32767))
  v.setUint8(i * 6 + 4, Math.round((s.properties.mag + 2) * 32))
  v.setInt8(i * 6 + 5, Math.max(-127, Math.min(127, Math.round(Number(s.properties.bv || 0) * 50))))
  const n = names[s.id]
  labels.push(`${n?.name ?? ''}/${n?.bayer ? `${n.bayer.replace('undefined', '')} ` : ''}${n?.c ?? ''}`)
})
const lines = (s: string) => (s.match(/.{1,120}/g) as string[]).map((l) => `  '${l}'`).join(' +\n')
writeFileSync(
  new URL('../src/geo/star-catalog.ts', import.meta.url),
  `// Written by data/bake-stars.ts. Positions from the Hipparcos catalogue by way of d3-celestial
// (BSD-3-Clause, © 2015 Olaf Frohn). Six bytes per star, brightest first.
export const STARS =
${lines(Buffer.from(bytes).toString('base64'))}

/** Common name and Bayer letter with constellation, in the same order. */
export const STAR_NAMES =
${lines(labels.join('|').replace(/'/g, "\\'"))}
`,
)
console.log(`Wrote ${COUNT} stars down to magnitude ${stars[COUNT - 1].properties.mag}`)
