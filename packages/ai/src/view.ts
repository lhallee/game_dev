/**
 * Everything the AI shows on screen. Import it only where there is one: the
 * rest of `@gf/ai` runs without a renderer.
 */
import './view/fixtures.ts'

export * from './view/bodies.ts'
export { type CurtainOptions, curtain } from './view/curtain.ts'
export { AiDebug, type DebugLayers } from './view/debug.ts'
export * from './view/looks.ts'
export * from './view/module.ts'
export { Telegraphs, warningPalette } from './view/telegraphs.ts'
export { ArenaWalls } from './view/walls.ts'
export { type Shelter, type WarningOptions, warning } from './view/warning.ts'
