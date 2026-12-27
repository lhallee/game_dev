import { giveBoon, giveSkillPoints } from '@gf/rpg'
import { any, defineAchievement, defineCampaign, defineCodex, giveItem, hasFound, hasSeen, objectiveDone, questIs } from '@gf/story'
import { marenTalk } from './dialogue.ts'
import { wardenFight } from './encounters.ts'
import { facts } from './facts.ts'
import { ashStaff, bread, coin } from './items.ts'
import { dam, reedwater } from './places.ts'
import { riverBlessing } from './progression.ts'
import { lowWater } from './quests.ts'
import { arrival, freedEnding, leftEnding, sharedEnding } from './scenes.ts'

export const campaign = defineCampaign({
  id: 'low-water',
  name: 'Low Water',
  // Two points to spend before anything else happens. Someone who spends them on people hears more from people.
  begin: { place: reedwater, hour: 7, do: [giveItem(ashStaff), giveItem(bread, 2), giveItem(coin, 15), giveSkillPoints(2)] },
  acts: [
    {
      id: 'dry-morning',
      name: 'A Dry Morning',
      color: 'pale-morning',
      music: 'village',
      chapters: [
        {
          id: 'reedwater',
          name: 'Reedwater',
          card: { title: 'Act One', subtitle: 'A Dry Morning' },
          beats: [
            { id: 'arrive', scene: arrival, checkpoint: true },
            { id: 'meet-maren', until: facts.has('met-maren') },
            { id: 'ask-around', until: objectiveDone(lowWater, 'ask', 'tobin') },
          ],
        },
      ],
    },
    {
      id: 'upstream',
      name: 'Upstream',
      color: 'green-noon',
      music: 'road',
      chapters: [
        {
          id: 'river-road',
          name: 'The River Road',
          card: { title: 'Act Two', subtitle: 'Upstream' },
          beats: [
            { id: 'find-the-dam', until: hasFound(dam), checkpoint: true },
            { id: 'the-choice', music: 'tension', until: facts.isNot('river', 'low') },
          ],
        },
      ],
    },
    {
      id: 'the-gate',
      name: 'The Gate',
      color: 'red-dusk',
      chapters: [
        {
          id: 'after',
          name: 'The Gate',
          card: { title: 'Act Three', subtitle: 'The Gate' },
          beats: [
            {
              id: 'the-warden',
              // Skipped unless the player chose to break the dam.
              only: facts.is('river', 'freed'),
              color: 'storm-night',
              encounter: wardenFight,
              checkpoint: true,
            },
            { id: 'settled', until: questIs(lowWater, 'ended'), leave: giveBoon(riverBlessing) },
            // Whatever the player chose, they have to look Maren in the eye before it's over.
            { id: 'last-word', until: any(hasSeen(marenTalk, 'thanks'), hasSeen(marenTalk, 'uneasy'), hasSeen(marenTalk, 'silence')) },
          ],
        },
      ],
    },
  ],
  endings: [
    { id: 'half-a-river', name: 'Half a River', if: facts.is('river', 'shared'), scene: sharedEnding },
    { id: 'full-spate', name: 'Full Spate', if: facts.is('river', 'freed'), scene: freedEnding },
    { id: 'someone-elses-river', name: 'Someone Else’s River', scene: leftEnding },
  ],
  again: { keep: ['level', 'skills', 'items'] },
})

export const damEntry = defineCodex({
  id: 'about-the-dam',
  title: 'The upland dam',
  category: 'Places',
  text: 'Forty feet of green timber, pegged and packed with clay. The uplanders built it in eleven nights.',
  when: hasFound(dam),
})

export const peacemaker = defineAchievement({
  id: 'peacemaker',
  name: 'Both Banks',
  about: 'Settle the river without a fight.',
  when: questIs(lowWater, 'agreement'),
})
