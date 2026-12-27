import type { Demo } from './demo.ts'
import { type TechniqueId, techniques } from './techniques.ts'

/** Sections of the front page, in reading order. A demo appears under the first section that claims one of its techniques. */
const sections: { title: string; about: string; ids: TechniqueId[] }[] = [
  {
    title: 'Worlds',
    about: 'Real places at true scale, and everything that grows, flows, and blows there.',
    ids: ['real-world-terrain', 'historical-eras', 'water', 'vegetation', 'procedural-wind', 'procedural-instancing', 'gpu-instancing'],
  },
  {
    title: 'Play',
    about: 'How it feels to move, fight, and cast.',
    ids: ['movement', 'melee', 'hit-stop', 'boss-fights', 'magic', 'element-interplay'],
  },
  {
    title: 'Effects and destruction',
    about: 'Spectacle, and what it leaves behind.',
    ids: ['particle-systems', 'voronoi-fracture', 'rigid-body-physics'],
  },
  {
    title: 'Characters',
    about: 'People and creatures made from data, and how they move.',
    ids: ['rigged-characters', 'inverse-kinematics', 'secondary-motion', 'squash-stretch', 'motion-capture'],
  },
  {
    title: 'Light and air',
    about: 'Sky, sun, fog, and shadow.',
    ids: ['atmospheric-scattering', 'volumetric-lighting', 'atmospheric-perspective', 'hdri-sky', 'soft-shadows', 'rim-lighting'],
  },
  {
    title: 'Surfaces',
    about: 'What things are made of.',
    ids: [
      'pbr-textures',
      'normal-maps',
      'roughness-maps',
      'displacement-mapping',
      'subsurface-scattering',
      'anisotropic-reflections',
      'planar-reflections',
      'ambient-occlusion',
      'screen-space',
      'procedural-noise',
      'modular-facades',
      'greebling',
    ],
  },
  {
    title: 'Picture',
    about: 'The camera, the grade, and the story told in color.',
    ids: ['color-script', 'color-grading', 'emissive-bloom', 'bloom', 'motion-blur', 'parallax-layers'],
  },
  { title: 'Interface, story, and sound', about: 'Menus, words, and music.', ids: ['ui', 'dialogue', 'audio'] },
]

const style = `
.g { position: absolute; inset: 0; overflow: auto; background: #12110f; color: #ece6da; font: 15px/1.5 "Iowan Old Style", Palatino, "Palatino Linotype", Georgia, serif; }
.g-in { max-width: 1240px; margin: 0 auto; padding: 56px 32px 96px; }
.g h1 { font-size: 40px; font-weight: 500; letter-spacing: -.01em; margin: 0; }
.g .lead { color: #b3aa99; max-width: 62ch; margin: 8px 0 20px; font-size: 17px; }
.g input { font: 15px/1 ui-sans-serif, system-ui, sans-serif; color: inherit; background: #1c1a17; border: 1px solid #3a352d; padding: 11px 13px; width: min(360px, 100%); box-sizing: border-box; }
.g input:focus { outline: 2px solid #d9a441; outline-offset: 1px; }
.g section { margin-top: 48px; }
.g h2 { font-size: 23px; font-weight: 500; margin: 0; }
.g section > p { color: #978e7e; margin: 2px 0 16px; }
.g .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 26px 20px; }
.g a { color: inherit; text-decoration: none; display: block; }
.g .pic { aspect-ratio: 16 / 9; background: #1c1a17 center / cover; }
.g a:hover .pic, .g a:focus-visible .pic { outline: 2px solid #d9a441; outline-offset: 3px; }
.g a:focus-visible { outline: none; }
.g h3 { font-size: 17px; font-weight: 600; margin: 10px 0 2px; }
.g a p { color: #a49b8a; font-size: 14px; line-height: 1.45; margin: 0; }
.g .none { color: #978e7e; }
`

/** The gallery's front page: every demo with its picture, grouped and searchable. */
export async function showIndex(root: HTMLElement, load: Record<string, () => Promise<{ default: Demo }>>) {
  root.innerHTML = `<style>${style}</style><div class="g"><div class="g-in">
    <h1>Technique gallery</h1>
    <p class="lead">Each page isolates one thing the engine can do, so it can be judged by eye and tested on its own. Drag to look around.</p>
    <input type="search" placeholder="Search techniques" aria-label="Search techniques" />
    <div class="out"></div>
  </div></div>`
  const out = root.querySelector('.out') as HTMLElement
  const input = root.querySelector('input') as HTMLInputElement
  const loaded = await Promise.all(
    Object.entries(load).map(async ([name, get]) => {
      try {
        return { name, demo: (await get()).default }
      } catch (err) {
        console.error(`Couldn't load the "${name}" demo`, err)
        return null
      }
    }),
  )
  const demos = loaded.filter((d) => d !== null)

  const draw = () => {
    const words = input.value.toLowerCase().split(/\s+/).filter(Boolean)
    const left = demos.filter(({ name, demo }) => {
      const text = `${name} ${demo.title} ${demo.about} ${demo.techniques.map((t) => techniques[t]).join(' ')}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
    out.replaceChildren()
    const add = (title: string, about: string, items: typeof demos) => {
      if (!items.length) return
      const s = document.createElement('section')
      s.append(el('h2', title), el('p', about))
      const grid = el('div', '', 'grid')
      for (const { name, demo } of items) {
        const a = document.createElement('a')
        a.href = `?demo=${name}`
        const pic = el('div', '', 'pic')
        pic.style.backgroundImage = `url("thumbs/${name}.webp")`
        a.append(pic, el('h3', demo.title), el('p', demo.about))
        grid.append(a)
      }
      s.append(grid)
      out.append(s)
    }
    for (const sec of sections) {
      const mine = left.filter((d) => sec.ids.some((id) => d.demo.techniques[0] === id))
      for (const m of mine) left.splice(left.indexOf(m), 1)
      add(sec.title, sec.about, mine)
    }
    add('More', 'Everything else.', left)
    if (!out.childElementCount) out.append(el('p', `Nothing matches "${input.value}".`, 'none'))
  }
  input.addEventListener('input', draw)
  draw()
}

function el(tag: string, text: string, cls = ''): HTMLElement {
  const e = document.createElement(tag)
  e.textContent = text
  if (cls) e.className = cls
  return e
}
