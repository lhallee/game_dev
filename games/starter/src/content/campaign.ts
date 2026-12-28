import { giveSkillPoints } from '@gf/rpg'
import { any, defineAchievement, defineCampaign, defineCodex, giveItem, hasFound, objectiveDone, questIs, startQuest } from '@gf/story'
import { wardenFight } from './fights.ts'
import { bread, coin, roadSword } from './items.ts'
import { bellHill, hollowmere } from './places.ts'
import { facts, quietBell } from './quests.ts'
import { arrival, keptEnding, rungEnding } from './scenes.ts'

/** The shape of the whole story: acts hold chapters, chapters hold beats, and each beat waits for something to happen. */
export const campaign = defineCampaign({
  id: 'quiet-bell',
  name: 'The Quiet Bell',
  begin: { place: hollowmere, do: [giveItem(roadSword), giveItem(bread, 3), giveItem(coin, 20), giveSkillPoints(1)] },
  acts: [
    {
      id: 'morning',
      name: 'A Quiet Morning',
      color: 'morning',
      music: 'hearthlight/home',
      chapters: [
        {
          id: 'hollowmere',
          name: 'Hollowmere',
          beats: [
            { id: 'arrive', scene: arrival, checkpoint: true },
            { id: 'meet-edda', enter: startQuest(quietBell), until: objectiveDone(quietBell, 'ask', 'edda') },
          ],
        },
        {
          id: 'the-climb',
          name: 'The Climb',
          card: { title: 'The Climb', subtitle: 'The long way up' },
          beats: [
            { id: 'on-the-road', color: 'road', music: 'long-road/explore', until: hasFound(bellHill), checkpoint: true },
            { id: 'the-warden', color: 'dread', encounter: wardenFight, checkpoint: true },
            {
              id: 'the-way-down',
              color: 'relief',
              music: 'hearthlight/home',
              until: any(questIs(quietBell, 'rung'), questIs(quietBell, 'kept')),
            },
          ],
        },
      ],
    },
  ],
  endings: [
    { id: 'rung', name: 'Three Valleys Away', if: facts.is('bell', 'rung'), scene: rungEnding },
    { id: 'kept', name: 'A Later Start', scene: keptEnding },
  ],
})

export const wardenEntry = defineCodex({
  id: 'about-the-warden',
  title: 'The Warden',
  category: 'Creatures',
  text: 'Nobody carved it, and nobody admits to asking for it. It turned up the night after the longest winter anyone remembers, and it has been standing very still ever since.',
  when: hasFound(bellHill),
})
export const earlyRiser = defineAchievement({
  id: 'early-riser',
  name: 'Early Riser',
  about: 'Find out why the bell stopped.',
  when: any(questIs(quietBell, 'rung'), questIs(quietBell, 'kept')),
})
