import { expect } from 'vitest'

// A game's tests run in Node, where its baked land has no address. Read it from the game's own folder.
const game = expect.getState().testPath?.match(/^(.*[\\/]games[\\/][^\\/]+)[\\/]/)?.[1]
if (game) (await import('./geo-node.ts')).useGameLand(game)
