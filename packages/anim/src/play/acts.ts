import { type Clip, findClip, Warp } from '../clip/clip.ts'
import { type Hold, holdOf } from '../clip/swing.ts'

/**
 * What to play for the names that gameplay uses. AI, combat, and quests say
 * what is happening ("roar", "strike", "tend"); this finds the clip that shows
 * it for someone holding a certain weapon.
 *
 * Add your own with `acts.set('salute', 'salute')`. A function may choose by weapon.
 */
export type ActClip = string | ((h: Hold, weapon: string) => string)

/** The named attacks that belong to a kind of weapon. */
export function attackSet(weapon: string): string {
  const h = holdOf(weapon)
  if (h.grip === 'fists' || h.grip === 'bow') return 'unarmed'
  if (h.grip === 'dual') return 'dual'
  if (h.grip === 'pole') return h.length > 1.2 ? 'spear' : 'staff'
  if (h.grip === 'two') return h.weight > 0.7 ? 'greatsword' : 'longsword'
  return 'sword'
}
/** An attack from the weapon's own set, or the nearest thing it has. */
const attack =
  (...names: string[]): ActClip =>
  (_, weapon) => {
    const set = attackSet(weapon)
    for (const n of names) if (findClip(`${set}-${n}`)) return `${set}-${n}`
    return `${set}-${set === 'unarmed' ? 'cross' : 'light-1'}`
  }
const byStaff =
  (name: string): ActClip =>
  (h) =>
    h.grip === 'pole' && findClip(`staff-${name}`) ? `staff-${name}` : `cast-${name}`
const byShield =
  (name: string, otherwise: ActClip): ActClip =>
  (h, w) =>
    h.shield ? name : typeof otherwise === 'function' ? otherwise(h, w) : otherwise
const guard: ActClip = (h) => `guard-${typeof h.stance === 'string' ? h.stance : 'sword'}`

export const acts = new Map<string, ActClip>([
  // --- blows ---
  ['strike', attack('light-1', 'cross')],
  ['slash', attack('light-1', 'hook')],
  ['cut', attack('light-1', 'hook')],
  ['combo', attack('light-3', 'hook')],
  ['heavy', attack('heavy', 'uppercut')],
  ['overhead', attack('heavy', 'axe-kick')],
  ['smash', attack('heavy', 'slam')],
  ['cleave', attack('heavy', 'axe-kick')],
  ['gore', attack('thrust', 'palm')],
  ['lunge', attack('thrust', 'palm')],
  ['thrust', attack('thrust', 'heavy', 'cross')],
  ['pierce', attack('thrust', 'heavy', 'cross')],
  ['stab', attack('thrust', 'light-1', 'cross')],
  ['push', byShield('shield-bash', attack('shove', 'palm'))],
  ['shove', byShield('shield-bash', attack('shove', 'thrust', 'palm'))],
  ['bash', byShield('shield-bash', attack('shove', 'thrust', 'palm'))],
  // Without a weapon, someone sweeping has a broom.
  ['sweep', (h, w) => (h.grip === 'fists' ? 'sweep' : (attack('sweep', 'light-4', 'spin') as (h: Hold, w: string) => string)(h, w))],
  ['thrash', attack('spin', 'light-3', 'hook')],
  ['spin', attack('spin', 'whirl', 'roundhouse')],
  ['whirl', attack('spin', 'whirl', 'roundhouse')],
  ['spin-cut', attack('spin', 'whirl', 'roundhouse')],
  ['cross-cut', attack('heavy')],
  ['moon-left', attack('light-3', 'sweep')],
  ['moon-right', attack('light-2')],
  ['launch', attack('launch', 'uppercut')],
  ['uppercut', attack('launch', 'uppercut')],
  ['claw', 'unarmed-hook~'],
  ['claw-right', 'unarmed-hook~'],
  ['claw-left', 'unarmed-hook'],
  ['swipe', 'unarmed-hook~'],
  ['bite', 'unarmed-palm'],
  ['slap', 'unarmed-hook~'],
  ['kick', 'unarmed-sidekick'],
  ['stomp', 'unarmed-stomp'],
  ['quake', 'unarmed-stomp'],
  ['slam', 'unarmed-slam'],
  ['heave', 'unarmed-slam'],
  ['slam-hold', 'cast-slam'],
  ['plunge', 'leap'],
  ['dive', 'leap'],
  ['leap', 'leap'],
  ['pounce', 'leap'],
  // --- running at someone ---
  ['charge-ready', 'power-up'],
  ['gore-ready', 'power-up'],
  // Running is the legs' business. This is what the arms do meanwhile.
  ['charge', guard],
  ['rush', guard],
  // --- defense and nerves ---
  ['guard', guard],
  ['block', guard],
  ['stance', guard],
  ['parry', (h) => `parry-${typeof h.stance === 'string' && findClip(`parry-${h.stance}`) ? h.stance : 'sword'}`],
  ['en-garde', (h) => `ready-${typeof h.stance === 'string' ? h.stance : 'sword'}`],
  ['held', 'stagger'],
  ['held-breath', (h) => `ready-${typeof h.stance === 'string' ? h.stance : 'sword'}`],
  ['stagger', 'stagger'],
  ['dazed', 'dazed'],
  ['spent', 'spent'],
  ['collapse', 'death'],
  ['fall-apart', 'death'],
  ['shatter', 'guard-break'],
  ['unwind', 'dazed'],
  // --- voice and presence ---
  ['shriek', 'roar'],
  ['howl', 'roar'],
  ['shout', 'roar'],
  ['awaken', 'roar'],
  ['rear', 'roar'],
  ['taunt', 'beckon'],
  ['cheer', 'cheer'],
  ['salute', 'salute'],
  ['wait', 'idle'],
  ['alert', 'notice'],
  ['look-up', 'idle-look'],
  ['pant', 'idle-tired'],
  ['crack', 'guard-break'],
  ['last-figure', 'salute'],
  // --- magic ---
  ['cast', byStaff('point')],
  ['cast-gather', byStaff('gather')],
  ['cast-hold', byStaff('hold')],
  ['cast-point', byStaff('point')],
  ['cast-channel', byStaff('channel')],
  ['cast-sky', byStaff('sky')],
  ['cast-slam', byStaff('slam')],
  ['channel', byStaff('channel')],
  ['summon', byStaff('sky')],
  ['conduct', 'cast-circle'],
  ['spray', 'cast-wave'],
  ['spit', 'cast-wave'],
  ['tide', 'cast-wave'],
  ['swell', 'cast-gather'],
  ['comets', byStaff('sky')],
  ['zodiac', 'cast-circle'],
  ['clock', 'cast-circle'],
  ['eclipse', byStaff('sky')],
  ['raise', byStaff('sky')],
  ['supernova', byStaff('sky')],
  ['appear', 'cast-ward'],
  ['vanish', 'cast-wave'],
  ['emerge', 'get-up'],
  ['burrow', 'crouch'],
  ['underground', 'crouch'],
  ['hide', 'crouch'],
  // --- hands and tools ---
  ['shoot', (h) => (h.grip === 'bow' ? 'bow-shoot' : 'throw')],
  ['bow', 'bow-shoot'],
  ['aim', (h) => (h.grip === 'bow' ? 'bow-aim' : 'cast-hold')],
  ['tend', 'gather'],
  ['reach', 'offer'],
  ['give', 'offer'],
  ['take', 'pick-up'],
  ['hop-back', 'dodge-back'],
  ['hop-left', 'dodge-left'],
  ['hop-right', 'dodge-left~'],
  ['hop-forward', 'dash'],
])

/** Words inside an unknown name that hint at what it is. Checked in order. */
const HINTS: readonly [RegExp, string][] = [
  [/roar|scream|howl|cry|shriek/, 'roar'],
  [/slam|quake|smash|pound|crush/, 'slam'],
  [/sweep|spin|whirl|twirl/, 'sweep'],
  [/thrust|lunge|pierce|stab|impale|gore/, 'thrust'],
  [/kick|stomp/, 'kick'],
  [/claw|swipe|rake/, 'claw'],
  [/leap|jump|pounce|dive|plunge/, 'leap'],
  [/cut|slash|cleave|strike|hit|swing|blade/, 'strike'],
  [/throw|toss|lob|hurl/, 'throw'],
  [/shoot|fire|arrow|volley/, 'shoot'],
  [/ready|coil|wind-?up|charge/, 'charge-ready'],
  [/summon|raise|call|invoke/, 'summon'],
  [/cast|spell|beam|bolt|orb|nova|storm/, 'cast'],
  [/guard|block|shield|ward/, 'guard'],
  [/hold|channel/, 'cast-hold'],
  [/fall|die|death/, 'collapse'],
  [/idle|stand|wait|rest/, 'wait'],
]

/**
 * Find the clip for a name used by gameplay. Tries, in order: a clip made for
 * this character (`<look>/<name>`), a clip by that name, the table above, and
 * finally a guess from the words in it. Gives null when nothing fits.
 */
export function findAct(name: string, weapon = 'unarmed', look = ''): Clip | null {
  if (look) {
    const own = findClip(`${look}/${name}`)
    if (own) return own
  }
  const h = holdOf(weapon)
  const known = acts.get(name)
  // The table comes first where a word means something different per weapon.
  if (typeof known === 'function') return findClip(known(h, weapon)) ?? findClip(name) ?? null
  const direct = findClip(name)
  if (direct) return direct
  if (known) return findClip(known) ?? null
  if (name.endsWith('~')) return findAct(name.slice(0, -1), weapon, look)?.mirror ?? null
  for (const [re, to] of HINTS)
    if (re.test(name) && to !== name) {
      const c = findAct(to, weapon, look)
      if (c) return c
    }
  return null
}

/**
 * How to fit a clip into `seconds` before its blow lands. A clip with markers
 * reaches the first one exactly then and plays the rest at its own pace; one
 * without is stretched to end then.
 */
export function phasesFor(c: Clip, seconds: number): number[] | null {
  const marks = Object.values(c.markers).sort((a, b) => a - b)
  if (marks.length === 0) return null
  return [seconds, ...marks.slice(1).map((m, i) => m - marks[i]), Math.max(1e-3, c.length - marks[marks.length - 1])]
}

/**
 * Fit a blow with a short windup into a long warning. The body winds up at a
 * natural pace, holds there, tense, and strikes at full speed: slowing the
 * whole motion down would only look slow.
 */
export function drawnOut(c: Clip, seconds: number): Warp {
  const hit = c.markers.hit ?? c.markers.release ?? c.length
  const rest = c.length - hit
  if (seconds <= hit * 1.3)
    return Warp.through(c, [
      [seconds, hit],
      [seconds + rest, c.length],
    ])
  const coil = hit * 0.62
  const strike = Math.min((hit - coil) * 0.9, seconds * 0.4)
  const raise = Math.min(coil * 1.8, seconds - strike - 0.05)
  return Warp.through(c, [
    [raise, coil],
    [seconds - strike, coil + (hit - coil) * 0.14],
    [seconds, hit],
    [seconds + rest, c.length],
  ])
}

/** What to hold while waiting for a quick gesture, when its warning is long. */
export const REST_OF: Record<string, string> = {
  'cast-point': 'cast-gather',
  'cast-flick': 'cast-hold',
  'cast-wave': 'cast-gather',
  'cast-sky': 'cast-gather',
  'staff-point': 'staff-gather',
  'staff-sky': 'staff-gather',
  'bow-shoot': 'bow-aim',
}
