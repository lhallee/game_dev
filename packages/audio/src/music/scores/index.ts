import { registerScores } from '../score.ts'
import { hearthlight } from './hearthlight.ts'
import { ironTide } from './iron-tide.ts'
import { longRoad } from './long-road.ts'
import { moonGarden } from './moon-garden.ts'
import { sandAndStars } from './sand-and-stars.ts'
import { twelveBells } from './twelve-bells.ts'

registerScores(hearthlight, longRoad, ironTide, sandAndStars, moonGarden, twelveBells)

export { hearthlight, ironTide, longRoad, moonGarden, sandAndStars, twelveBells }
