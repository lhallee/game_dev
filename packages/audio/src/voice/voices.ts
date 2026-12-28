import { defineComponent, hashString, Rng } from '@gf/core'

/**
 * How someone sounds. People speak in invented syllables timed to their text;
 * creatures have cries. Anyone without a voice of their own gets one worked
 * out from their id, so every villager sounds a little different.
 */
export interface VoiceDef {
  /** Speaking pitch in Hz: 95 is deep, 140 in the middle, 210 high, 290 a child. */
  pitch: number
  /** Size of the body, which darkens the voice: 1 is an average adult, 0.75 a child, 1.6 a giant. */
  size?: number
  /** Most syllables per second. */
  speed?: number
  /** How much the pitch moves while talking: 0 is flat, 1 lively. */
  lilt?: number
  /** Air in the voice, 0..1. */
  breath?: number
  /** Roughness, 0..1. */
  rasp?: number
  /**
   * `babble` speaks in syllables. `blip` ticks like an old adventure game.
   * `hum` keeps the mouth closed. `none` stays silent, for narrators.
   */
  style?: 'babble' | 'blip' | 'hum' | 'none'
  /** The sound a `blip` voice makes. */
  blip?: string
  /** Pitch multiplier for cries and shouts. */
  cry?: number
  /** Sounds for things it does, by word: `{ spotted: 'creature/growl', hurt: 'creature/hurt' }`. `'any'` covers the rest. */
  cries?: Readonly<Record<string, string>>
}

/**
 * What an entity sounds like: the name of its voice, and what a blow to its
 * body hits, such as 'flesh', 'metal', 'bone', 'stone', or 'spirit'. Without
 * it, both are guessed from what the entity is.
 */
export const Voice = defineComponent('Voice', () => ({ name: '', body: '' }))

const voices = new Map<string, VoiceDef>()
export function defineVoice(name: string, v: VoiceDef): VoiceDef {
  voices.set(name, v)
  return v
}
export const allVoices = () => [...voices.keys()]
export const hasVoice = (name: string) => voices.has(name)

/** Find a voice, or make one up that will always be the same for this name. */
export function findVoice(name: string): VoiceDef {
  const known = voices.get(name)
  if (known) return known
  const rng = new Rng(hashString(`voice:${name}`))
  const low = rng.chance(0.5)
  const v: VoiceDef = {
    pitch: low ? rng.range(88, 138) : rng.range(168, 242),
    size: low ? rng.range(0.98, 1.16) : rng.range(0.82, 0.95),
    speed: rng.range(8, 11),
    lilt: rng.range(0.55, 1.25),
    breath: rng.range(0.05, 0.4),
    rasp: rng.range(0, 0.35),
  }
  voices.set(name, v)
  return v
}

/** True when this voice sits in the lower range. Shouts and pain come in both. */
export const isLow = (v: VoiceDef) => v.pitch * (v.size ?? 1) ** -0.5 < 155

/** The sound a voice makes for a word such as 'hurt' or 'spotted', with the pitch to play it at. */
export function cryOf(v: VoiceDef, word: string): { sound: string; pitch: number } | null {
  const own = v.cries?.[word] ?? v.cries?.any
  if (own) return own === 'none' ? null : { sound: own, pitch: v.cry ?? 1 }
  if (v.cries || v.style === 'none') return null
  const base = isLow(v) ? 'low' : 'high'
  const kind = shouts[word] ?? null
  // The recordings sit at about these pitches; lean toward the voice's own.
  const lean = Math.min(1.25, Math.max(0.8, (v.pitch / (base === 'low' ? 118 : 205)) ** 0.7))
  return kind ? { sound: `voice/${kind}-${base}`, pitch: (v.cry ?? 1) * lean } : null
}

/** Which human noise suits each moment. */
const shouts: Record<string, string> = {
  attack: 'effort',
  effort: 'effort',
  heavy: 'shout',
  hurt: 'hurt',
  death: 'death',
  spotted: 'shout',
  'who-goes-there': 'shout',
  'what-was-that': 'effort',
  'friend-fallen': 'shout',
  'leader-fallen': 'shout',
  flee: 'hurt',
  rally: 'shout',
  ignite: 'shout',
  summon: 'shout',
  punish: 'effort',
  'hold-on': 'shout',
  'cover-me': 'shout',
}

// People.
defineVoice('narrator', { pitch: 120, style: 'none' })
defineVoice('hero', { pitch: 165, size: 0.96, lilt: 0.8, breath: 0.2 })
defineVoice('elder', { pitch: 118, size: 1.02, speed: 7, lilt: 0.7, breath: 0.45, rasp: 0.4 })
defineVoice('child', { pitch: 288, size: 0.74, speed: 12, lilt: 1.4, breath: 0.15 })
defineVoice('giant', { pitch: 62, size: 1.7, speed: 5.5, lilt: 0.6, rasp: 0.45 })
defineVoice('spirit', { pitch: 205, size: 0.9, speed: 6.5, lilt: 0.9, breath: 0.85 })
defineVoice('machine', { pitch: 150, style: 'blip', blip: 'blip/bell', speed: 9, lilt: 1 })
defineVoice('text', { pitch: 150, style: 'blip', blip: 'blip/soft', speed: 14, lilt: 0.3 })
// Creatures, under the names games tend to use.
const beast = (cries: Record<string, string>, cry = 1): VoiceDef => ({
  pitch: 100,
  style: 'none',
  cry,
  cries: { hurt: 'creature/hurt', death: 'creature/death', ...cries },
})
defineVoice(
  'wolf',
  beast({
    spotted: 'creature/growl',
    attack: 'creature/snarl',
    hurt: 'creature/whimper',
    'gave-up': 'creature/bark',
    lost: 'creature/howl',
    howl: 'creature/howl',
    summon: 'creature/howl',
    'friend-fallen': 'creature/howl',
  }),
)
defineVoice('boar', beast({ spotted: 'creature/growl-big', attack: 'creature/snarl' }, 0.86))
defineVoice('bear', beast({ spotted: 'creature/roar-big', attack: 'creature/roar' }, 0.8))
defineVoice('beast', beast({ spotted: 'creature/roar', attack: 'creature/snarl' }))
defineVoice('vermin', beast({ spotted: 'creature/chitter', attack: 'creature/hiss', any: 'creature/chitter' }, 1.3))
defineVoice('bat', beast({ spotted: 'creature/screech', attack: 'creature/screech', any: 'creature/chitter' }, 1.4))
defineVoice('worm', beast({ spotted: 'creature/roar-big', attack: 'creature/roar', any: 'quake/rumble' }, 0.75))
defineVoice('beetle', beast({ spotted: 'creature/chitter', attack: 'creature/chitter', any: 'creature/hiss' }, 0.7))
defineVoice('clutcher', beast({ spotted: 'creature/hiss', attack: 'creature/screech', any: 'creature/chitter' }, 0.8))
defineVoice(
  'ghost',
  beast({ spotted: 'creature/moan', attack: 'creature/screech', hurt: 'creature/moan', death: 'creature/moan', any: 'creature/laugh' }, 1),
)
// Animals of the field. They have little to say until something frightens them.
defineVoice(
  'sheep',
  beast({ hurt: 'creature/bleat', death: 'creature/bleat', scared: 'creature/bleat', startled: 'creature/bleat', any: 'none' }),
)
defineVoice(
  'goat',
  beast({ hurt: 'creature/bleat', death: 'creature/bleat', scared: 'creature/bleat', startled: 'creature/bleat', any: 'none' }, 1.2),
)
defineVoice(
  'deer',
  beast({ hurt: 'creature/bleat', death: 'creature/whimper', scared: 'creature/snort', startled: 'creature/snort', any: 'none' }, 1.3),
)
defineVoice(
  'stag',
  beast({ hurt: 'creature/snort', death: 'creature/moan', scared: 'creature/snort', startled: 'creature/snort', any: 'none' }, 0.8),
)
defineVoice('hare', beast({ hurt: 'creature/whimper', death: 'creature/whimper', any: 'none' }, 1.7))
defineVoice('crow', beast({ hurt: 'bird/crow', death: 'bird/crow', scared: 'bird/crow', startled: 'bird/crow', any: 'none' }))
/** Any animal without a voice of its own. */
defineVoice(
  'wildlife',
  beast({ hurt: 'creature/whimper', death: 'creature/whimper', scared: 'creature/snort', startled: 'creature/snort', any: 'none' }),
)
defineVoice('demon', beast({ spotted: 'creature/laugh', attack: 'creature/roar', any: 'creature/growl-big' }, 0.8))
defineVoice('dragon', beast({ spotted: 'creature/roar-big', attack: 'creature/roar-big', any: 'creature/growl-big' }, 0.7))
defineVoice(
  'stone',
  beast({ spotted: 'collapse/creak', attack: 'rockfall/small', hurt: 'hit/stone', death: 'collapse/rumble', any: 'quake/rumble' }),
)
defineVoice(
  'warden',
  beast({ spotted: 'collapse/creak', attack: 'rockfall/small', hurt: 'hit/stone', death: 'collapse/rumble', any: 'quake/rumble' }, 0.8),
)
defineVoice(
  'orrery',
  beast({ spotted: 'bell/large', attack: 'magic/circle', hurt: 'hit/metal', death: 'gong/hit', any: 'bell/large' }, 0.8),
)
defineVoice('fencer', { pitch: 172, size: 0.98, lilt: 0.9, breath: 0.3 })
