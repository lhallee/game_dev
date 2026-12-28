import { readFileSync } from 'node:fs'
import type { Browser } from 'playwright-core'

/** Lay pictures out in a labelled grid, so many moments or pages can be judged in one look. */
export async function contactSheet(
  browser: Browser,
  items: { path: string; label: string }[],
  out: string,
  o: { columns?: number; width?: number } = {},
) {
  const columns = o.columns ?? Math.min(items.length, items.length <= 4 ? 2 : 3)
  const width = o.width ?? 1500
  const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 })
  const cells = items.map(({ path, label }) => {
    const src = `data:image/png;base64,${readFileSync(path).toString('base64')}`
    return `<figure><img src="${src}"><figcaption>${label.replace(/[<&]/g, '')}</figcaption></figure>`
  })
  await page.setContent(`<!doctype html><style>
    body { margin: 0; padding: 6px; background: #161616; display: grid; grid-template-columns: repeat(${columns}, 1fr); gap: 6px; font: 600 15px system-ui; color: #fff }
    figure { margin: 0; position: relative } img { width: 100%; display: block }
    figcaption { position: absolute; left: 0; bottom: 0; background: #000a; padding: 3px 8px }
  </style>${cells.join('')}`)
  const height = await page.evaluate(async () => {
    await Promise.all([...document.images].map((i) => i.decode()))
    return Math.ceil(document.body.getBoundingClientRect().height)
  })
  await page.setViewportSize({ width, height })
  await page.screenshot({ path: out })
  await page.close()
}
