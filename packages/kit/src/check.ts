import { bosses, type EnemyDef, enemies } from '@gf/ai'
import { folk } from '@gf/anim'
import { allScores, allSounds, findSound, readCue } from '@gf/audio'
import { movesets } from '@gf/combat'
import type { Game } from '@gf/core'
import type { Content } from '@gf/story'
import type { Cast } from './cast.ts'
import type { GameDef } from './define.ts'
import { looksOfPlaces } from './houses.ts'
import { roadId } from './ways.ts'

/** Everything that can fight in this story, by id: whoever a wave or a chance meeting names. */
export function foesIn(content: Content): Set<string> {
  const out = new Set<string>()
  for (const e of content.all('encounter')) for (const w of e.waves) for (const id of Object.keys(w.spawn)) out.add(id)
  for (const e of content.all('worldEvent')) for (const id of Object.keys(e.fight ?? {})) out.add(id)
  return out
}
export const foeNamed = (id: string): EnemyDef | undefined => enemies.get(id) ?? bosses.get(id)

/** ' Did you mean "x"?', or nothing if no name comes close. */
export function didYouMean(id: string, all: Iterable<string>): string {
  const close = [...all].filter((k) => k.includes(id) || id.includes(k) || distance(k, id) <= Math.max(1, id.length / 4))
  return close.length ? ` Did you mean ${close.slice(0, 3).map(quote).join(' or ')}?` : ''
}

/**
 * Reads a game's content against what the engine knows, and lists everything
 * it names that doesn't exist: enemies, bodies, movesets, spells, music, and
 * sounds. The story checks its own cross-references. This covers the rest, so
 * a typo shows up before the title screen instead of in the middle of a fight.
 */
export function checkGame(game: Game, def: GameDef, cast: Cast): string[] {
  const problems: string[] = []
  const { content } = game.service('story')
  const anim = game.maybe('anim')
  const hero = def.hero ?? {}

  const near = didYouMean
  const body = (look: string, who: string) => {
    if (anim && !anim.has(look))
      problems.push(`${who} looks like "${look}", and nothing by that name can be drawn. Make it with defineCharacter or defineCreature.`)
  }
  const fights = (id: string | undefined, who: string) => {
    if (id && !movesets.has(id)) problems.push(`${who} fights with "${id}", which isn't a moveset.${near(id, movesets.keys())}`)
  }

  if (!game.maybe('ai'))
    for (const [kind, what] of [
      ['person', 'people'],
      ['encounter', 'fights'],
    ] as const)
      if (content.all(kind).length) problems.push(`The story has ${what}, and they need the AI. Take 'ai' out of \`without\`.`)

  // Who is in it.
  body(hero.look ?? 'traveler', 'The hero')
  for (const id of foesIn(content)) {
    const foe = foeNamed(id)
    if (foe) body(def.roles?.[id]?.look ?? foe.look, `The enemy "${id}"`)
    else
      problems.push(
        `A fight sends "${id}", which is neither an enemy nor a boss.${near(id, enemies.keys()) || " If it's a ready-made one, import its file first, such as '@gf/ai/enemies/samples/beasts'."}`,
      )
  }
  for (const { id } of content.all('person')) {
    const { look, kind } = cast.appearance(id)
    if (!look) problems.push(`"${id}" has no body: nobody looks like "${kind.look}". Give them a \`look\`.`)
  }

  // Where they live, and who else does.
  const { towns } = def.world
  if (towns !== false) {
    const styles = looksOfPlaces()
    for (const p of content.all('place'))
      for (const look of [p.look ?? []].flat())
        if (!styles.has(look))
          problems.push(`The place "${p.id}" looks like "${look}", which isn't a style of building.${near(look, styles)}`)
    const { folk: who = {} } = towns ?? {}
    for (const id of typeof who === 'object' ? Object.values(who) : [who])
      if (typeof id === 'string' && !folk.has(id))
        problems.push(`Towns are full of "${id}", and nobody by that name exists. Describe them with defineFolk.${near(id, folk.keys())}`)
  }

  // How to get there.
  const spots = new Set(content.all('place').map((p) => p.id))
  const taken = new Set<string>()
  for (const [i, r] of (def.world.roads ?? []).entries()) {
    const id = roadId(r, i)
    if (taken.has(id)) problems.push(`Two roads are called "${id}". Give each an id of its own.`)
    taken.add(id)
    if (r.through.length < 2) problems.push(`The road "${id}" needs at least two points to lead anywhere.`)
    for (const at of r.through) {
      if (typeof at === 'string' && !spots.has(at))
        problems.push(`The road "${id}" passes "${at}", which isn't a place of the story.${near(at, spots)}`)
      if (typeof at === 'object' && 'lat' in at && !game.maybe('land')?.source.frame)
        problems.push(`The road "${id}" uses latitudes, but this land is invented. Give its points in meters: [x, z].`)
    }
  }

  // What they carry and know.
  for (const w of hero.weapons ?? []) fights(w, 'The hero')
  for (const i of content.all('item')) fights(i.moveset, `Whoever holds "${i.id}"`)
  const book = game.maybe('magic')?.book
  if (book)
    for (const s of [...(hero.spells ?? []), ...(hero.ultimate ? [hero.ultimate] : [])])
      if (!book.has(s)) problems.push(`The hero knows "${s}", which isn't in the spellbook.${near(s, book.keys())}`)

  // What is heard.
  if (!def.without?.includes('audio')) {
    const scores = new Set(allScores().map((s) => s.name))
    const heard = { music: new Set<string>(), sound: new Set<string>() }
    for (const kind of ['campaign', 'encounter', 'scene', 'dialogue', 'quest', 'worldEvent', 'place'] as const)
      for (const d of content.all(kind)) listen(d, heard)
    for (const m of heard.music)
      if (!readCue(m, (n) => scores.has(n)))
        problems.push(`Nothing plays for the music "${m}". Name a mood, "score/mood", or a cue made with defineCue.`)
    for (const s of heard.sound)
      if (!findSound(s))
        problems.push(
          `There is no sound called "${s}".${near(
            s,
            allSounds().map((x) => x.name),
          )}`,
        )
  }
  return problems
}

/** Collect every `music: '...'` and `sound: '...'` in a piece of content. */
function listen(d: unknown, into: { music: Set<string>; sound: Set<string> }, depth = 0) {
  if (typeof d !== 'object' || d === null || depth > 14) return
  if (Array.isArray(d)) {
    for (const x of d) listen(x, into, depth + 1)
    return
  }
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'string') {
      if (k === 'music' || k === 'sound') into[k].add(v)
    } else listen(v, into, depth + 1)
  }
}

const quote = (s: string) => `"${s}"`

/** How many letters to change, add, drop, or swap with their neighbor to turn one word into the other. */
function distance(a: string, b: string): number {
  let [before, row]: number[][] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)]
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    ;[before, row] = [row, next]
  }
  return row[b.length]
}
