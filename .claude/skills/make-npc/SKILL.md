---
name: make-npc
description: Make a person who lives in the world, with a look, a voice, a home, a daily routine, and things to say. Use for villagers, quest givers, shopkeepers, companions, and anyone the player can talk to.
argument-hint: "[who]"
---

# Make a person

The test: a player who has met them once could describe them to a friend without using their job.

## 1. Know them first

Six lines, before any data:

1. What do they want this week?
2. What are they afraid of losing?
3. What won't they talk about?
4. How do they talk? Short or long, blunt or sideways, and one subject they always return to.
5. What are they doing when nobody's looking?
6. Who else in this place do they love, owe, or avoid?

## 2. Write them down as data

In `games/<slug>/src/content/people.ts`:

```ts
export const ada = defineNpc({
  id: 'ada',
  name: 'Ada',
  title: 'Ferrywoman',
  faction: villagers,
  home: adasHouse,
  work: landing,
  schedule: day, // or her own: [[5, 'work', landing], [12, 'eat', inn], [19, 'socialize', inn], [22, 'sleep', 'home']]
})
```

A routine should bring her past the player at least once a day, and give a reason to find her somewhere else at night. In a place that's a town, `look: 'cottage'` on a home puts up a real house with a door she uses.

## 3. Give them a body

One shape, one color, one thing to remember. A tall hat, a bad knee, a coat that's too big.

```ts
export const looks = [defineCharacter({ id: 'ferrywoman', body: { age: 44, weight: 0.4 }, /* hair, outfit */ manner: 'heavy' })]
```

Give them to the game with `looks`, and say who wears what with `roles` if the ids differ. `/make-character` covers this properly. For someone met once, a member of the cast in other colors is enough.

## 4. Give them something to say

At least three conversations, chosen by conditions: meeting for the first time, seeing them again, and after something important happened. Add two or three `barks`, short lines said to nobody in particular, for work, weather, and danger. Formats are in `docs/STORY.md`, and how to write them well is in `/write-campaign`.

Everyone else in a town is there already: people who live, work, and shop, without names or stories. They need remarks, too, chosen by role with `defineBarks({ who: [{ role: 'smith' }], ... })` or `who: 'anyone'`. How a whole town dresses comes from `defineFolk` in `@gf/anim`, named in the world's `towns.folk`.

Their voice is made from their name. `defineVoice('ada', { pitch: 190, breath: 0.1, lilt: 0.8 })` changes it.

## 5. Let them live

These work by themselves: walking to what they're doing, sitting on benches, chatting, getting out of the way, watching magic, running from a fight, going in when it storms. Give them places to do it, with benches, a well, a forge, and a table.

Someone whose trade has a motion of its own gets a clip for it, and the tool in their hand comes from `tools` in `@gf/anim`: whoever sweeps has a broom. `packages/anim/README.md` shows how to add one.

To see it, open the console in the game with the backquote key and type `minds`, then `hour 21` and so on. Or print a whole day:

```ts
const kit = await headless(game) // from '@gf/kit/headless'
const story = kit.game.service('story')
for (let h = 0; h < 24; h++) {
  story.clock.set(1, h)
  kit.game.advance(20)
  console.log(h, story.people.planned('ada'), story.people.position('ada'))
}
```

## Check

- They're where the schedule says, awake and asleep, and nobody walks through a wall.
- You can talk to them at any hour, or it's obvious why not.
- They react when something big happens in front of them.
- Every line would be wrong in someone else's mouth.
- If they belong to a real people, `historian` has checked the name, the clothes, and the words.
