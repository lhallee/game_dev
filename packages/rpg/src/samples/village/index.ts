import { collectContent } from '@gf/story'
import * as campaign from './campaign.ts'
import * as dialogue from './dialogue.ts'
import * as encounters from './encounters.ts'
import * as facts from './facts.ts'
import * as items from './items.ts'
import * as people from './people.ts'
import * as places from './places.ts'
import * as progression from './progression.ts'
import * as quests from './quests.ts'
import * as scenes from './scenes.ts'

/**
 * Low Water: one village, three neighbors, a branching quest, and three endings.
 * It exists to show how content is written and to give tests something real to
 * play. Nothing in the engine depends on it.
 */
export const village = collectContent(facts, places, people, items, progression, quests, dialogue, scenes, encounters, campaign)

export { campaign, dialogue, encounters, facts, items, people, places, progression, quests, scenes }
