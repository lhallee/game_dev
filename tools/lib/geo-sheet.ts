import { writeFileSync } from 'node:fs'
import { type MapLabel, placeLabels } from '../../packages/world/src/geo/index.ts'
import { launchBrowser } from './browser.ts'

export interface MapLine {
  points: { x: number; y: number }[]
  color: string
  width: number
  dashed?: boolean
}
export interface MapSheet {
  title: string
  subtitle: string
  maps: {
    image: Uint8Array
    width: number
    height: number
    metersPerPixel: number
    caption?: string
    labels: MapLabel[]
    lines: MapLine[]
  }[]
  legend: { color: string; text: string }[]
  notes: string[]
}

const safe = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Put titles, names, a scale, and a legend around maps and save the page as one picture. */
export async function saveMapSheet(s: MapSheet, out: string) {
  const width = s.maps.reduce((sum, m) => sum + m.width + 16, 16)
  let browser: Awaited<ReturnType<typeof launchBrowser>>
  try {
    browser = await launchBrowser()
  } catch (err) {
    writeFileSync(out, s.maps[0].image)
    console.warn(`Saved the bare map without names or a legend. ${(err as Error).message}`)
    return
  }
  try {
    const page = await browser.newPage({ viewport: { width: Math.max(560, width), height: 400 }, deviceScaleFactor: 1 })
    await page.setContent(html(s))
    await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
    await page.screenshot({ path: out, fullPage: true })
  } finally {
    await browser.close()
  }
}

function html(s: MapSheet): string {
  return `<style>
  body { margin: 0; padding: 14px 16px; background: #f4efe3; color: #2c261d; font: 14px/1.45 Georgia, 'DejaVu Serif', serif }
  h1 { margin: 0; font-size: 24px; font-weight: 600 } header p { margin: 2px 0 10px; color: #6b6150 }
  .maps { display: flex; gap: 16px } figure { margin: 0; position: relative } figure > div { position: relative; overflow: hidden; outline: 1px solid #5b4f3c }
  img { display: block } svg { position: absolute; inset: 0 } figcaption { padding: 5px 0 0; color: #4c4333 }
  text { paint-order: stroke; stroke: #fbf8f0; stroke-width: 3px; stroke-linejoin: round; font: 13px Georgia, 'DejaVu Serif', serif; fill: #2c261d }
  text.water { fill: #234f7a; font-style: italic } text.mountain, text.landmark, text.region { font-style: italic } text.major { font-size: 16px; font-weight: 600 }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 9px } .legend i { display: inline-block; width: 13px; height: 13px; margin-right: 5px; vertical-align: -2px; outline: 1px solid #0004 }
  .notes { margin: 8px 0 0; padding: 0; list-style: none; color: #5d5342; font-size: 12.5px }
</style><header><h1>${safe(s.title)}</h1><p>${safe(s.subtitle)}</p></header>
<div class="maps">${s.maps.map(figure).join('')}</div>
<div class="legend">${s.legend.map((l) => `<span><i style="background:${l.color}"></i>${safe(l.text)}</span>`).join('')}</div>
<ul class="notes">${s.notes.map((n) => `<li>${safe(n)}</li>`).join('')}</ul>`
}

function figure(m: MapSheet['maps'][number]): string {
  // A round number of meters about a fifth of the map wide.
  const room = m.width * 0.22 * m.metersPerPixel
  const unit = 10 ** Math.floor(Math.log10(room))
  const length = [5, 2, 1].map((k) => k * unit).find((v) => v <= room) as number
  const bar = length / m.metersPerPixel
  const by = m.height - 18
  const lines = m.lines.map(
    (l) =>
      `<polyline points="${l.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${l.color}" stroke-width="${l.width}" stroke-linejoin="round" ${l.dashed ? 'stroke-dasharray="5 4"' : ''}/>`,
  )
  return `<figure><div><img width="${m.width}" height="${m.height}" src="data:image/png;base64,${Buffer.from(m.image).toString('base64')}">
<svg width="${m.width}" height="${m.height}">${lines.join('')}${place(m.labels, m.width, m.height)}
<path d="M14 ${by}h${bar.toFixed(1)}m0-5v5M14 ${by - 5}v5" stroke="#fbf8f0" stroke-width="5" fill="none"/><path d="M14 ${by}h${bar.toFixed(1)}m0-5v5M14 ${by - 5}v5" stroke="#2c261d" stroke-width="2" fill="none"/>
<text x="${(18 + bar).toFixed(1)}" y="${by + 4}">${length >= 1000 ? `${length / 1000} km` : `${length} m`}</text>
</svg></div>${m.caption ? `<figcaption>${safe(m.caption)}</figcaption>` : ''}</figure>`
}

/** Write names beside their marks. */
function place(labels: MapLabel[], width: number, height: number): string {
  const out: string[] = []
  for (const l of placeLabels(labels, width, height, (n) => n.text.length * (n.major ? 8.6 : 7))) {
    const ink = 'stroke="#fbf8f0" stroke-width="1"'
    if (l.kind === 'town') {
      const [r, colors] = [l.major ? 4.5 : 3, l.guess ? 'fill="#fbf8f0" stroke="#a8321f"' : 'fill="#a8321f" stroke="#fbf8f0"']
      out.push(`<circle cx="${l.x}" cy="${l.y}" r="${r}" ${colors} stroke-width="1.5"/>`)
    }
    if (l.kind === 'mountain') out.push(`<path d="M${l.x} ${l.y - 5}l5 9h-10z" fill="#4a4036" ${ink}/>`)
    if (l.kind === 'landmark') out.push(`<path d="M${l.x} ${l.y - 4}l4 4-4 4-4-4z" fill="#4a4036" ${ink}/>`)
    out.push(
      `<text x="${l.left.toFixed(1)}" y="${l.baseline.toFixed(1)}" class="${l.kind}${l.major ? ' major' : ''}">${safe(l.text)}</text>`,
    )
  }
  return out.join('')
}
