import { lookId } from '../looks.ts'
import type { Ending } from '../play/performer.ts'
import type { HeadShape, HornDef } from './head.ts'

/** Hide, fur, scales, or stone. */
export interface CoatDef {
  color: string
  back: string
  belly: string
  /** Muzzle, lower legs, and ear tips. */
  points: string
  surface: 'fur' | 'scale' | 'skin' | 'leather' | 'bone' | 'stone' | 'shell' | 'plain'
  marks: {
    kind: 'spots' | 'stripes' | 'patches' | 'cracks'
    color: string
    amount: number
    size: number /** Light in the marks. */
    glow: number
  } | null
  rough: number
}

/** Four legs and a spine. Lengths are shares of the height at the shoulder. */
export interface BeastShape {
  /** Shoulder to hip. */
  length: number
  /** Half width and half height. */
  chest: readonly [number, number]
  waist: readonly [number, number]
  hips: readonly [number, number]
  hump: number
  /** Raises the middle of the back; below 0 it sags. */
  arch: number
  legs: {
    /** Heights of the joints. */
    elbow: number
    wrist: number
    hock: number
    thick: number
    /** Half the distance between left and right feet. */
    stance: number
    foot: 'paw' | 'hoof' | 'cloven' | 'claw' | 'pad'
    size: number
    muscle: number
  }
  neck: { length: number /** Degrees up from level. */; rise: number /** Radius at the base and top. */; thick: readonly [number, number] }
  tail: {
    length: number
    thick: number /** Degrees above level at the root. */
    lift: number
    tip: 'bush' | 'tuft' | 'scut' | 'hair' | 'bare' | 'spikes' | 'club' | 'taper'
  }
  mane: { kind: 'none' | 'ruff' | 'crest' | 'hang' | 'spines' | 'crystals'; length: number; color: string; glow: number }
  /** Loose hair at the elbows, chest, and haunches, 0..1. */
  shag: number
  /** Fleece, 0..1. */
  wool: number
}

export interface WingShape {
  style: 'membrane' | 'feather' | 'insect'
  /** Tip to tip, as a multiple of the body's length without neck and tail. */
  span: number
  chord: number
  color: string
  tip: string
  /** Holes and rags, 0..1. */
  torn: number
  glow: number
}

/** Long bodies: snakes, worms, and wyrms. Shares of `size`, which is the length. */
export interface SerpentShape {
  /** Radius at the thickest, and where that is along the body (0 head, 1 tail). */
  thick: number
  middle: number
  neck: number
  /** How much of the body it holds off the ground at rest. */
  raise: number
  /** The rest of it stays under the ground. */
  buried: boolean
  /** Plates along the back. */
  ridge: 'none' | 'fin' | 'spines' | 'plates' | 'rings'
  ridgeColor: string
  glow: number
  /** A round mouth full of teeth instead of a head. */
  maw: boolean
}

/** Bodies carried on many legs. Shares of `size`, which is the length of the body. */
export interface CrawlerShape {
  legs: number
  /** Knee height, reach of the feet, and thickness. */
  knee: number
  reach: number
  thick: number
  /** Half width and half height of the front and rear parts. */
  front: readonly [number, number, number]
  rear: readonly [number, number, number]
  /** How high the body hangs above the ground. */
  ride: number
  shell: 'none' | 'dome' | 'split' | 'plates'
  shellColor: string
  jaws: number
  feelers: number
  /** Swollen, glowing sacs on its back. */
  sacs: number
  sacColor: string
  glow: number
}

/** Birds and bats. Shares of `size`, which is the height at rest. Leave the beak at length 0 to give it a beast's head. */
export interface BirdShape {
  /** Half width, half height, and half length. */
  body: readonly [number, number, number]
  legs: number
  neck: number
  head: number
  beak: { length: number; hook: number; color: string; thick: number }
  tail: number
  crest: number
}

/** Two legs, two arms, and nothing else you would want to meet. Uses the human skeleton and its clips. */
export interface FiendShape {
  /** Height in heads: fewer is squat, more is towering. */
  heads: number
  /** Arm and leg length, where 1 is human. */
  arms: number
  legs: number
  shoulders: number
  waist: number
  hips: number
  /** Thickness of limbs, 1 is human. */
  bulk: number
  /** Ribs and spine showing, 0..1. */
  gaunt: number
  /** Degrees the back is bent. Pushes the head forward and down. */
  hunch: number
  /** Size of the hands, where 1 is human. */
  hands: number
  /** Length of the claws. 0 leaves blunt fingers. */
  claws: number
  /** Leave the legs out for things that float. */
  feet: 'foot' | 'hoof' | 'claw' | 'none'
  /** What to do with `head`: cover it in flesh, or bare the bone, or go without. */
  face: 'beast' | 'skull' | 'none'
  cloth: { kind: 'none' | 'rags' | 'shroud' | 'loincloth' | 'mantle'; color: string /** Torn edges, 0..1. */; tatter: number }
  /** Moss, weed, or hair hanging from the shoulders, back, and forearms, 0..1. */
  shag: number
  shagColor: string
  /** Length of the hair on its head, in skull radii. */
  hair: number
  hairColor: string
  /** Blocks of rock with a light inside, instead of flesh. */
  stone: boolean
}

export interface CoreDef {
  /** Where it shines: in the chest, the brow, the back, or the belly. */
  at: 'chest' | 'brow' | 'back' | 'belly'
  color: string
  size: number
  glow: number
}

type Loose<T> = T extends readonly unknown[] | string | number | boolean | null | undefined ? T : { [K in keyof T]?: Loose<T[K]> }

/**
 * An animal or monster, described as data. Start from something close with
 * `like` and push it until it is yours.
 */
export interface CreatureDef {
  /** What entities ask for in their `Look`. Defaults to the name. */
  id?: string
  name?: string
  seed?: number | string
  /** Another creature to start from, by id: 'wolf', 'stag', 'boar'... */
  like?: string
  /** How the body is laid out. Comes with `like`. `none` draws nothing. */
  plan?: 'beast' | 'bird' | 'serpent' | 'crawler' | 'fiend' | 'none'
  /** Meters: height at the shoulder for beasts, total height for birds and fiends, length for serpents and crawlers. */
  size?: number
  coat?: Loose<CoatDef>
  head?: Loose<HeadShape>
  /** Added to whatever grows on its head already. */
  horns?: HornDef[]
  beast?: Loose<BeastShape>
  bird?: Loose<BirdShape>
  serpent?: Loose<SerpentShape>
  crawler?: Loose<CrawlerShape>
  fiend?: Loose<FiendShape>
  wings?: Loose<WingShape> | null
  core?: Loose<CoreDef> | null
  /** How it carries itself: a name from `MOVE_STYLES` for fiends, or `heavy`, `nervous`, `prowling`, `stiff` for the rest. */
  manner?: string
  /** How its legs take turns when it hurries. Most animals trot; hares and other long-legged leapers bound. */
  gait?: 'trot' | 'bound'
  /** How it dies, unless gameplay says otherwise. */
  death?: Ending
  /** A service that draws this look by itself. While it is running, no body is built here. */
  drawnBy?: string
}

/** Describe a creature. With an `id` or a `name`, entities can wear it. */
export function defineCreature(def: CreatureDef): CreatureDef {
  const who = `Creature "${def.id ?? def.name ?? '?'}"`
  if (!def.like && !def.plan)
    throw new Error(`${who} needs a body: say what it is \`like\` ('wolf', 'stag', 'serpent'...) or give it a \`plan\``)
  if (def.size !== undefined && !(def.size > 0.01 && def.size < 200))
    throw new Error(`${who} has size ${def.size}. It is in meters, between 0.01 and 200.`)
  if (def.id ?? def.name) lookId(def)
  return def
}
