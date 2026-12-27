// The module: bodies for everyone in a game.

// Skeletons, solvers, and things that swing.
export { B, HUMAN_BONES, MIRROR } from './bones.ts'
// People and creatures, described as data.
export { CAST, type CastName } from './cast.ts'
export { type Clip, type ClipDef, clip, clips, defineClip, findClip, Warp } from './clip/clip.ts'
export { cycleTime, type GaitStyle, gaitPose, MOVE_STYLES } from './clip/gait.ts'
export { type ArmPose, type LegPose, makePose, mergePose, type PoseDef } from './clip/posing.ts'
export { defineSwing, type Hold, holds, type SwingShape, swingClip } from './clip/swing.ts'
// Motion.
export { type BeastPose, beastActs, CH, defineMotion, findMotion, type Motion, type MotionDef, motions } from './creature/acts.ts'
export { type BeastAsset, type CreatureAsset, creatureAsset } from './creature/asset.ts'
export {
  type BeastShape,
  type BirdShape,
  type CoatDef,
  type CrawlerShape,
  type CreatureDef,
  defineCreature,
  type FiendShape,
  type SerpentShape,
  type WingShape,
} from './creature/define.ts'
export type { HeadShape, HornDef } from './creature/head.ts'
export { PRESETS } from './creature/presets.ts'
export { type LookDef, looks } from './looks.ts'
export type { BodyDef } from './model/body.ts'
export { type CharacterDef, defineCharacter } from './model/character.ts'
export { EXPRESSIONS, type ExpressionName, type FaceDef, SKIN, type SkinTone } from './model/face.ts'
export type { HairDef } from './model/hair.ts'
export type { Garment } from './model/outfit.ts'
export { type AnimOptions, type AnimService, animModule } from './module.ts'
export { Actor } from './play/actor.ts'
export { type ActClip, acts, findAct } from './play/acts.ts'
export { Animator, type Layer, Playing, type PlayOptions } from './play/animator.ts'
export { Beast } from './play/beast.ts'
export { FaceDriver } from './play/expression.ts'
export { gaitBank, Locomotion, type MoveState, moveState } from './play/locomotion.ts'
export type { AttackCue, CastCue, Ending, Entrance, Performer, ReactionKind, Surroundings } from './play/performer.ts'
export type { ActorOptions, HandGoal } from './play/puppet.ts'
export { Stepper } from './play/stepper.ts'
export { Stretch, stretchTuning } from './play/stretch.ts'
export { Cloth, type WindAt } from './rig/cloth.ts'
export { aimSpine, Feet, fabrik, fitChain, Gaze, type GroundAt, type GroundHit, gripHand, reachArm, reachLeg, twoBone } from './rig/ik.ts'
export { type Pose, restPose } from './rig/pose.ts'
export { Rig, type SkeletonShape, type SocketName } from './rig/skeleton.ts'
export { Look, type LookData } from './stage/look.ts'
export { buildAll, perform } from './stage/make.ts'
export { detail, nerves } from './stage/stage.ts'
