import { collectContent } from '@gf/story'
// Importing these adds the ready-made wolf and warden to the enemies the game knows.
import '@gf/ai/enemies/samples/beasts'
import '@gf/ai/bosses/samples/the-warden'
import * as campaign from './campaign.ts'
import * as fights from './fights.ts'
import * as growth from './growth.ts'
import * as items from './items.ts'
import * as people from './people.ts'
import * as places from './places.ts'
import * as quests from './quests.ts'
import * as scenes from './scenes.ts'
import * as talk from './talk.ts'

/** Everything written for this game. Mistakes such as a misspelled id are reported when it loads. */
export const content = collectContent(places, people, items, growth, fights, quests, talk, scenes, campaign)
