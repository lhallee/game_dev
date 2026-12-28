/**
 * Check a game's story without playing it.
 *
 *   pnpm story starter                 mistakes in the writing, then hundreds of playthroughs on paper
 *   pnpm story starter --map           also diagrams of the campaign, quests, and conversations
 *   pnpm story starter --text          also every line the player can read, for translators
 *   pnpm story starter --balance       also how long fights last at each level
 *   pnpm story starter --runs 200      more playthroughs for each kind of player
 *
 * Three kinds of players take turns: one does anything at all, one follows
 * the quests, and one tries what nobody has tried. Fights count as won, so
 * this finds dead ends in the story. `pnpm playtest` finds the ones in the
 * world: places nobody can reach, and fights nobody can win.
 *
 * Fails if the story can break for a player. Diagrams and text go to .shots/.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { bosses, enemies } from '../packages/ai/src/index.ts'
import type { GameDef } from '../packages/kit/src/define.ts'
import { formatTable, Rpg, timeToKill } from '../packages/rpg/src/index.ts'
import { extractStrings, formatIssues, formatSimulation, simulateStory, storyMap, validateContent } from '../packages/story/src/index.ts'
import { main, pickGame, root, UserError } from './lib/games.ts'

main(async () => {
  const { values: o, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      map: { type: 'boolean' },
      text: { type: 'boolean' },
      balance: { type: 'boolean' },
      runs: { type: 'string', default: '60' },
      seed: { type: 'string', default: '1' },
      levels: { type: 'string', default: '1,3,5,10' },
    },
  })
  const game = pickGame(positionals[0])
  const { default: def } = (await import(pathToFileURL(join(game.dir, 'src/game.ts')).href)) as { default: GameDef }
  const { content } = def
  if (!content) throw new UserError(`${def.title} has no story yet. Give defineGame a \`content\`; see docs/STORY.md.`)

  const save = (name: string, text: string) => {
    mkdirSync(join(root, '.shots'), { recursive: true })
    const path = join(root, '.shots', `story-${game.slug}${name}`)
    writeFileSync(path, text)
    return relative(process.cwd(), path)
  }

  const counts = (['campaign', 'quest', 'dialogue', 'scene', 'encounter', 'person', 'place', 'item'] as const)
    .map((kind) => [content.all(kind).length, kind] as const)
    .filter(([n]) => n > 0)
  console.log(`${def.title}: ${counts.map(([n, kind]) => `${n} ${n === 1 ? kind : plural(kind)}`).join(', ')}\n`)

  const issues = validateContent(content, { languages: def.strings })
  console.log(issues.length ? formatIssues(issues) : 'No mistakes in the writing.')
  let broken = issues.some((i) => i.level === 'error')

  if (content.all('campaign').length) {
    const report = simulateStory(content, {
      runs: Number(o.runs),
      seed: Number(o.seed),
      setup: (story) => void (def.without?.includes('rpg') || new Rpg(story, def.rpg)),
    })
    console.log(`\n${formatSimulation(report)}`)
    broken ||= report.deadEnds.length > 0 || report.errors.length > 0
  }
  if (o.balance) {
    const levels = o.levels.split(',').map(Number)
    console.log(`\n${formatTable(timeToKill(content, { levels }))}`)
    for (const foe of content.all('foe')) {
      const enemy = enemies.get(foe.id) ?? bosses.get(foe.id)
      if (enemy && Math.abs(enemy.hp / foe.hp - 1) > 0.02)
        console.log(`Wrong for ${foe.name}: it has ${enemy.hp} health in the game, not ${foe.hp}. Make it with foeFor(enemy, { ... }).`)
    }
  }
  if (o.map) console.log(`\nDiagrams: ${save('.md', storyMap(content))}`)
  if (o.text) {
    const text = extractStrings(content)
    console.log(`\nText: ${save('-text.json', `${JSON.stringify(text, null, 2)}\n`)} (${words(text).toLocaleString('en')} words)`)
  }
  return broken ? 1 : 0
})

const plural = (kind: string) => (kind === 'person' ? 'people' : `${kind}s`)
const words = (text: object) =>
  Object.values(text)
    .flat()
    .map(String)
    .reduce((n, line) => n + line.split(/\s+/).filter(Boolean).length, 0)
