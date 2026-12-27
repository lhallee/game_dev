import '@gf/world/eras/fuji-1700'
import '@gf/world/eras/nile-delta-1250-bc'
import { demo } from '../demo.ts'
import { el, type Place, THEN_AND_NOW, ThenAndNow } from './lib/then-and-now.ts'

const PLACES: Place[] = [
  {
    id: 'fuji',
    name: 'Mount Fuji',
    middle: { lat: 35.3, lon: 138.76 },
    size: 56_000,
    then: 1700,
    // Heights are the same in both years, so only one of the packs holds them.
    packs: { then: ['land/fuji-1700'], now: ['land/fuji-2021', 'land/fuji-1700'] },
    stops: [
      {
        at: [35.344, 138.7465],
        title: 'A crater that wasn’t there',
        text: 'The eruption of December 1707 tore this flank open. In 1700 the mountain is still a whole cone.',
      },
      {
        at: [35.1254, 138.795],
        title: 'The highway along the bay',
        text: 'Post towns of the Tōkaidō, from old records. The easiest ground between them decides where the road runs, which is a guess.',
      },
      {
        at: [35.302, 138.932],
        title: 'Fields before suburbs',
        text: 'Gotemba covers this valley today. Built-up land goes back to fields, meadow, and woods in shares that fit the time.',
      },
    ],
  },
  {
    id: 'nile',
    name: 'Nile delta',
    middle: { lat: 30.8, lon: 31.95 },
    size: 110_000,
    then: -1249,
    packs: { then: ['land/nile-1250-bc'], now: ['land/nile-2021', 'land/nile-1250-bc'] },
    stops: [
      {
        at: [30.8055, 31.8385],
        title: 'A capital under the fields',
        text: 'Pi-Ramesses, the city of Ramesses II. A village and its fields lie over it today.',
      },
      {
        at: [30.862, 32.09],
        title: 'A river that silted up',
        text: 'The Pelusiac branch of the Nile. Towns on its banks fix its course. The line between them is a guess.',
      },
      {
        at: [30.64, 32.3305],
        title: 'No canal yet',
        text: 'The Suez Canal opened in 1869. Before that year the desert here closes over it.',
      },
    ],
  },
]

export default demo({
  title: 'One place, two years',
  about:
    'The same ground today and in another century, worked out from surveys and an era pack. Point at either map to read both. Everything here is baked, so it works offline.',
  techniques: ['historical-eras'],
  render: { bare: true },
  shotAt: 0.1,
  async setup({ render }) {
    // This page covers the whole view, so don't spend the graphics card on what's behind it.
    render.canvas.style.cssText = 'width: 16px; height: 16px'
    document.head.append(el('style', {}, THEN_AND_NOW))
    const wanted = new URLSearchParams(location.search).get('place')
    const page = new ThenAndNow(PLACES)
    document.getElementById('ui')?.append(page.el)
    await page.show(PLACES.find((p) => p.id === wanted) ?? PLACES[0])
  },
})
