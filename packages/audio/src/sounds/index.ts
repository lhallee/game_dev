import { creatureSounds } from './creatures.ts'
import { drumSounds } from './drums.ts'
import { magicSounds } from './magic.ts'
import { moveSounds } from './moves.ts'
import { natureSounds } from './nature.ts'
import { aliasSound, registerSounds } from './registry.ts'
import { spellSounds } from './spells.ts'
import { groundSounds, stepSounds, stepSurfaces } from './steps.ts'
import { uiSounds } from './ui.ts'
import { weaponSounds } from './weapons.ts'
import { worldSounds } from './world.ts'

registerSounds(
  ...moveSounds,
  ...weaponSounds,
  ...magicSounds,
  ...spellSounds,
  ...uiSounds,
  ...creatureSounds,
  ...worldSounds,
  ...natureSounds,
  ...drumSounds,
)

for (const [name, s] of Object.entries(stepSurfaces)) {
  registerSounds(...stepSounds(name, s))
  aliasSound(`step/${name}`, `step/${name}-walk`)
  aliasSound(`step/${name}-sprint`, `step/${name}-run`)
  aliasSound(`land/${name}`, `land/${name}-light`)
}
for (const [kind, sound] of Object.entries(groundSounds)) {
  for (const group of ['step', 'land']) {
    aliasSound(`${group}/${kind}`, `${group}/${sound}`)
    aliasSound(`${group}/${kind}-*`, `${group}/${sound}-*`)
  }
  aliasSound(`slide/${kind}`, `slide/${sound}`)
}

/** Other words people reach for. Later names win, and games can add their own with `aliasSound`. */
const synonyms: Record<string, string> = {
  // Weapons and plain force share the sounds of pure magic.
  'physical/*': 'arcane/*',
  'holy/*': 'light/*',
  'dark/*': 'void/*',
  'shadow/*': 'void/*',
  'air/*': 'wind/*',
  'storm/*': 'lightning/*',
  'plant/*': 'nature/*',
  'ice/cast': 'frost/cast',
  'ice/loop': 'frost/loop',
  'ice/release': 'frost/release',
  'ice/impact': 'frost/impact',
  'ice/impact-big': 'frost/impact-big',
  'sword/swing*': 'swing/light',
  'sword/whoosh-*': 'swing/*',
  'sword/hit': 'hit/flesh',
  'sword/parry': 'parry/ring',
  'sword/block': 'block/metal',
  'hit/brick*': 'hit/stone*',
  'hit/tile*': 'hit/stone*',
  'hit/plaster*': 'hit/earth*',
  'hit/thatch*': 'hit/cloth*',
  'hit/dirt*': 'hit/earth*',
  'hit/grass*': 'hit/earth*',
  'hit/mud*': 'hit/earth*',
  'hit/snow': 'land/snow-light',
  'hit/snow-heavy': 'land/snow-heavy',
  'hit/sand': 'land/sand-light',
  'hit/sand-heavy': 'land/sand-heavy',
  'hit/armor*': 'hit/metal*',
  'hit/ghost*': 'hit/spirit*',
  'ui/move': 'ui/focus',
  'ui/hover': 'ui/focus',
  'ui/click': 'ui/select',
  'ui/cancel': 'ui/back',
  'ui/levelup': 'ui/level-up',
  'ui/quest': 'ui/quest-start',
  'ui/reward': 'pickup/rare',
  'ui/pickup': 'pickup/item',
  'river/thin': 'amb/stream',
  'river/full': 'amb/river',
  'river/*': 'amb/river',
  'wind/howl': 'amb/wind-howl',
  'rain/*': 'amb/rain-*',
  'fire/crackle': 'amb/hearth',
  'bird/song': 'bird/robin',
  'creature/wing': 'wing/flap',
  'explosion/*': 'explosion/medium',
  'thunder/*': 'thunder/far',
  'pickup/*': 'pickup/item',
}
for (const [from, to] of Object.entries(synonyms)) aliasSound(from, to)

export * from './registry.ts'
export { groundSounds, type StepSurface, stepSounds, stepSurfaces } from './steps.ts'
