/**
 * Print the frame data of every default weapon and write it to docs/COMBAT.md.
 *
 *   node packages/combat/tools/frames.ts            everything
 *   node packages/combat/tools/frames.ts spear      print one weapon and write nothing
 */
import '../../../tools/lib/help.ts'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  type Branch,
  chainDps,
  defaultMovesets,
  FRAME,
  framesOf,
  hammer,
  longsword,
  type Move,
  type Moveset,
  policies,
  projectiles,
  retime,
  rules,
  type Situation,
  simulateDuel,
} from '../src/index.ts'

const only = process.argv[2]
const target = fileURLToPath(new URL('../../../docs/COMBAT.md', import.meta.url))

const press: Record<Branch, string> = {
  light: 'light',
  heavy: 'heavy',
  'light:forward': 'forward + light',
  'light:back': 'back + light',
  'heavy:forward': 'forward + heavy',
  'heavy:back': 'back + heavy',
}
const when: Record<Situation, string> = {
  ground: '',
  sprint: 'sprinting',
  air: 'in the air',
  slide: 'sliding',
  dash: 'after a dash',
  wall: 'off a wall',
  riposte: 'after a parry',
  finisher: 'on a staggered enemy',
}

/** Every way to get a move, in words. */
function ways(set: Moveset, m: Move): string {
  const out: string[] = []
  for (const [situation, table] of Object.entries(set.starts) as [Situation, Partial<Record<Branch, string>>][]) {
    const presses = (Object.keys(table) as Branch[]).filter((b) => table[b] === m.id).map((b) => press[b])
    if (presses.length) out.push([when[situation], presses.join(' or ')].filter(Boolean).join(', '))
  }
  const from = new Map<string, string[]>()
  for (const other of Object.values(set.moves)) {
    for (const [b, id] of Object.entries(other.next) as [Branch, string][]) if (id === m.id) from.set(b, [...(from.get(b) ?? []), other.id])
    if (other.charge?.levels.some((l) => l.move === m.id)) out.push(`full charge of ${other.id}`)
  }
  for (const [b, ids] of from)
    out.push(ids.length > 3 ? `${press[b as Branch]} after ${ids.length} moves` : `${press[b as Branch]} after ${ids.join(', ')}`)
  return out.join('; ')
}

const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1))
const signed = (x: number) => (x > 0 ? `+${x}` : String(x))

function notes(m: Move): string {
  const out: string[] = []
  const launch = Math.max(m.hit.launch, ...m.volumes.map((v) => v.hit?.launch ?? Number.NEGATIVE_INFINITY))
  if (launch > 4) out.push('launches')
  else if (m.hit.launch < 0) out.push('spikes down')
  if (launch <= 4 && m.hit.knockback >= rules.throwSpeed) out.push('throws')
  if (m.volumes.some((v) => v.kind === 'burst')) out.push('shockwave')
  const swings = m.volumes.filter((v) => v.kind !== 'burst').length
  if (swings > 1) out.push(`${swings} hits`)
  for (const v of m.volumes) if (v.kind === 'shot') out.push(`${v.count > 1 ? `${v.count} × ` : ''}${v.projectile}`)
  if (m.volumes.some((v) => (v.kind === 'arc' || v.kind === 'thrust') && v.tip)) out.push('stronger at the tip')
  if (m.armor > 0) out.push(`armor ${m.armor}`)
  if (m.invulnerable) out.push(`safe ${m.invulnerable[0]} to ${m.invulnerable[1]}`)
  if (m.lunge && m.lunge.distance < 0) out.push(`leaps back ${-m.lunge.distance} m`)
  if (m.plunge) out.push(`stronger from higher up, to ×${m.plunge.most}`)
  if (m.charge) out.push(`charge ${m.charge.levels.map((l) => (l.move ? `${l.after}: ${l.move}` : `${l.after}: ×${l.damage}`)).join(', ')}`)
  if (m.rise) out.push('hold to follow')
  if (m.momentum >= 0.7) out.push('keeps speed')
  if (!m.hit.blockable) out.push("can't be blocked")
  return out.join(', ')
}

function rows(set: Moveset): string[][] {
  return Object.values(set.moves).map((m) => {
    const f = framesOf(m)
    const ranged = m.volumes.some((v) => v.kind === 'shot')
    return [
      m.id,
      ways(set, m),
      n(f.windup),
      n(f.active),
      n(f.recovery),
      n(f.total),
      n(f.link),
      n(Math.round(f.damage)),
      n(Math.round(f.poise)),
      ranged ? 'ranged' : `${f.range.toFixed(1)} m`,
      signed(f.onHit),
      signed(f.onBlock),
      notes(m),
    ]
  })
}

const HEAD = ['Move', 'How', 'Windup', 'Active', 'Recovery', 'Total', 'Next', 'Damage', 'Poise', 'Reach', 'Hit', 'Block', 'Notes']

function print(set: Moveset) {
  // The "how" and "notes" columns are for the document. A terminal is too narrow for them.
  const pick = (r: string[]) => [r[0], ...r.slice(2, 12)]
  const table = [pick(HEAD), ...rows(set).map(pick)]
  const widths = table[0].map((_, i) => Math.max(...table.map((r) => r[i].length)))
  console.log(`\n${set.name}`)
  for (const r of table) console.log(`  ${r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ')}`)
}

const markdown = (head: string[], body: string[][]) =>
  [
    `| ${head.join(' | ')} |`,
    `| ${head.map((_, i) => (i > 1 && i < head.length - 1 ? '---:' : '---')).join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n')

/** How long fights take, played out by the duel simulator. */
async function kills(): Promise<string[][]> {
  retime(longsword, 'docs-guard', { windup: 3.2, recovery: 1.7, damage: 0.8 })
  retime(hammer, 'docs-brute', { windup: 2.3, recovery: 1.5, damage: 0.9 })
  const common = { weapon: 'docs-guard', hp: 120 }
  const elite = { weapon: 'docs-brute', hp: 900, poise: 160, weight: 1.6 }
  const seeds = [1, 2, 3]
  const out: string[][] = []
  for (const s of defaultMovesets) {
    const hero = { weapon: s.id, player: true }
    const mean = async (
      foe: typeof common,
      policy: () => (typeof policies)['idle'] extends () => infer P ? P : never,
      pause: [number, number],
    ) => {
      let seconds = 0
      let taken = 0
      let won = 0
      for (const seed of seeds) {
        const r = await simulateDuel(hero, foe, policy(), policies.foe({ pause }), 90, { seed })
        seconds += r.seconds / seeds.length
        taken += r.a.hitsTaken / seeds.length
        if (r.winner === 'a') won++
      }
      return { seconds, taken, won }
    }
    const easy = await mean(common, policies.reader, [0.7, 1.6])
    const hard = await mean(elite, policies.reader, [0.3, 1])
    const mash = await mean(elite, policies.basher, [0.3, 1])
    const c = chainDps(s.moves, s.starts.ground?.light ?? '')
    out.push([
      s.name,
      `${c.hits} hits in ${c.seconds.toFixed(1)} s`,
      Math.round(c.dps).toString(),
      `${easy.seconds.toFixed(1)} s`,
      `${hard.seconds.toFixed(1)} s`,
      hard.taken.toFixed(1),
      `${mash.won} of ${seeds.length}`,
    ])
  }
  return out
}

const frames = (seconds: number) => Math.round(seconds / FRAME)

function document(times: string[][]): string {
  const weapons = defaultMovesets.map((s) => {
    const { angle, chip, strength, parry } = s.guard
    return `## ${s.name}

${s.about}

Guard: covers ${angle}° to each side, lets ${Math.round(chip * 100)}% through, breaks after ${strength} poise damage, and parries for its first ${parry} frames.

${markdown(HEAD, rows(s))}
`
  })
  const shots = [...projectiles.values()].filter((p) => !p.id.startsWith('test-'))
  return `# Combat reference

Written by \`node packages/combat/tools/frames.ts\`. Change the movesets, not this file.

Times are in frames of 1/60 second. In each table:

- **Windup** frames come before the attack can hit. This is what the defender gets to react to.
- **Active** frames can hit. **Recovery** frames are the price of using it.
- **Next** is the first frame a follow-up attack can start.
- **Damage** and **Poise** add up every hit of the move, without charge or criticals.
- **Reach** includes the step toward the target.
- **Back** and **forward** are away from and toward the opponent. Pushing toward a different enemy turns to face them instead.
- **Hit** and **Block** say how many frames sooner (+) or later (-) than the target the attacker can act again.

## The rules in numbers

| Rule | Value |
| --- | --- |
| Critical, from behind or on a staggered target | ×${rules.critical} damage |
| Hit reaction | ${frames(rules.stunLight)} to ${frames(rules.stunHeavy)} frames, by poise damage |
| Smallest blow that interrupts | ${Math.round(rules.flinchShare * 100)}% of the target's full poise |
| Stagger when poise runs out | ${rules.staggerTime} s |
| Poise comes back | after ${rules.poiseDelay} s without being hit |
| Parry | ${rules.parryPoise} poise damage to the attacker; if that breaks it, ${rules.parryStagger} s stagger and ${rules.riposteTime} s to riposte |
| Guard raised again within ${rules.guardSpam} s | half the parry window |
| Guard break | ${rules.guardBreakTime} s stagger |
| Perfect dodge | a blow reaches where you stood within ${frames(rules.perfectDodge)} frames of leaving; ${rules.counterTime} s to counter for ×${rules.counterDamage} |
| Thrown instead of pushed | knockback of ${rules.throwSpeed} m/s or more, or any launch |
| Juggle | up to ${rules.juggleMax} hits, each lifting ${Math.round((1 - rules.juggleFade) * 100)}% less |
| Down, then getting up | ${rules.downTime} s, then ${rules.riseTime} s with ${rules.riseSafety} s of safety |
| Into a wall | ${rules.wallDamage} damage for each m/s lost |
| Longest a player can be kept helpless | ${rules.helplessMax} s |
| Everyone else powers through | after ${rules.resolveAfter} s of unbroken hits, or a stagger; for ${rules.resolveTime} s nothing interrupts them |
| Press remembered | ${frames(rules.buffer)} frames; a combo is remembered for ${frames(rules.comboMemory)} |

Every number is a tunable under \`combat.rules\`, \`combat.assist\`, \`combat.crowd\`, or \`combat.feel\`.

## How long fights take

Played by bots. The reader watches for telegraphs and answers them. The masher only attacks.
The common enemy has 120 health. The elite has 900 health, 160 poise, and hits hard. Both telegraph their attacks.

${markdown(['Weapon', 'Light chain', 'Damage per second', 'Reader beats common', 'Reader beats elite', 'Hits taken', 'Masher beats elite'], times)}

${weapons.join('\n')}
## Projectiles

${markdown(
  ['Projectile', 'Speed', 'Drop', 'Damage', 'Poise', 'Passes through', 'Stays stuck'],
  shots.map((p) => [p.id, `${p.speed} m/s`, `${p.gravity} m/s²`, n(p.hit.damage), n(p.hit.poise), String(p.pierce), `${p.stick} s`]),
)}

A bow's moves scale these: a shot with 20 damage doubles the arrow's own 10.

## Enemies

Give enemies a player's moveset with longer windups, so their attacks can be read and answered:

\`\`\`ts
retime(longsword, 'guard-sword', { windup: 3.2, recovery: 1.7, damage: 0.8 })
\`\`\`

Aim for windups of 18 to 30 frames for light attacks, 35 to 55 for heavy ones, and 40 to 90 for bosses.
Then run \`simulateDuel\` with \`policies.reader()\` and \`policies.basher()\`. A good enemy loses to the first and beats the second.
`
}

if (only) {
  const set = defaultMovesets.find((s) => s.id === only)
  if (!set) throw new Error(`No weapon "${only}". Weapons: ${defaultMovesets.map((s) => s.id).join(', ')}`)
  print(set)
} else {
  for (const s of defaultMovesets) print(s)
  writeFileSync(target, document(await kills()))
  console.log(`\nWrote ${target}`)
}
