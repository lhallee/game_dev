# Writing a story

Campaigns, quests, conversations, scenes, people, and fights are data. You describe what can happen, and the engine keeps track of it, saves it, draws it, and checks it for mistakes.

Two complete examples to copy from:

- `games/starter/src/content/`: "The Quiet Bell". One quest, two endings, about ten minutes.
- `packages/rpg/src/samples/village/`: "Low Water". Three acts, three endings, shops, crafting, and a side quest.

```bash
pnpm story my-game            # find mistakes, then play it hundreds of times on paper
```

```bash
pnpm playtest my-game story   # a bot plays the real thing: it walks, talks, and fights
```

## Files

One file for each kind of thing, collected at the end:

```ts
export const content = collectContent(places, people, items, growth, fights, quests, talk, scenes, campaign)
```

`collectContent` takes modules, so everything a file exports is part of the game. Refer to things by importing them (`at: reedwater`) rather than by typing ids. Then a typo is a type error.

## Facts

What the story remembers. Each one starts at the value written here, and `oneOf` starts at its first option.

```ts
export const facts = defineFacts({
  'met-maren': false,
  clues: 0,
  river: oneOf(['low', 'shared', 'freed', 'abandoned']),
})
```

Ask with `facts.has('met-maren')`, `not`, `is('river', 'freed')`, `isNot`, `atLeast('clues', 2)`, `below`. Change with `facts.set(...)` and `facts.add('clues')`.

Prefer one fact with several options over several booleans that must never be true together. Don't write a fact for something the engine already knows: whether a quest is done, a place was found, a line was heard, or a fight was won.

## Conditions and effects

The same two small languages work everywhere: in choices, quests, beats, scenes, barks, shops, and schedules.

| Ask (`if`, `until`, `only`, `needs`) | |
| --- | --- |
| Logic | `all(...)`, `any(...)`, `not(...)`, `chance(0.3)` |
| Story | `questIs(quest, 'active' or a stage or an outcome)`, `objectiveDone(quest, stage, objective)`, `beatIs(beat, 'done')`, `hasSeen(dialogue, node)`, `hasWon(encounter)`, `cycleAtLeast(1)` |
| Place and time | `inside(place)`, `near(place, 40)`, `hasFound(place or codex)`, `during(18, 21.5)`, `weatherIs('storm')` |
| People | `npcIs(person, 'met', 'alive', 'work', ...)`, `bondAtLeast(person, 20)`, `standingAtLeast(faction, 10)`, `knowsOf(person, deed)` |
| The player | `hasItem(item, 3)`, `levelAtLeast(5)`, `statAtLeast('insight', 3)` |

| Do (`do`, `enter`, `leave`, `rewards`) | |
| --- | --- |
| Give and take | `giveItem(item, 2)`, `takeItem`, `giveXp(60)`, `giveSkillPoints(1)`, `giveBoon`, `heal`, `applyStatus`, `openShop(shop)` |
| Quests | `startQuest(quest)`, `advanceQuest(quest, stage)`, `completeObjective`, `finishQuest(quest, outcome)` |
| People | `changeBond(person, 10)`, `changeStanding(faction, -5)`, `commitDeed(deed)`, `movePerson(person, home, work)`, `killPerson`, `sayBark(person, 'greet')` |
| Stage | `playScene`, `startTalk`, `startFight`, `startJourney`, `startRun`, `playSound`, `setWeather`, `passHours`, `reveal(place or codex)`, `setCheckpoint`, `endStory(ending)` |
| Combine | `[one, two]`, `when(condition, then, otherwise)`, `doOneOf(...)` |

Reward lists write themselves for the player ("80 Coins", "Reed-woven coat"). For something only this game has, use `sendSignal('gate-opened')` and listen for `story:signal`, or teach the language a new word with `effectKind` or `conditionKind`.

## Places

```ts
export const reedwater = definePlace({ id: 'reedwater', name: 'Reedwater', kind: 'settlement', at: [0, 0], radius: 140, look: 'cottage', people: 90, safe: true, known: true })
export const inn = definePlace({ id: 'heron-inn', name: 'The Heron', kind: 'building', within: reedwater, at: [22, -8], radius: 9, look: 'inn' })
```

- `at` is meters east and south of the world's origin, or of the place in `within`. On real land, write `at: { lat: 62.1, lon: 7.09 }`.
- Kinds: `settlement`, `building`, `landmark`, `wild`, `camp`, `dungeon`, `road`, `arena`. Trees are kept off settlements, buildings, camps, arenas, and the ground where fights happen. Tag a place `wooded` to keep its trees, or `clear` to lose them.
- `safe` places stop chance encounters. `known` ones are on the map from the start; others appear when found.

**A settlement with a `look` becomes a town**, with streets, homes, yards, wells, and fields, laid out to fit the ground. `look` is the style of its homes, and `people` decides how many there are. A tag such as `farm`, `port`, `castle`, `temple`, or `ruin` changes the kind of town it is. Without a `look`, it stays an open place, unless the game sets a style for all of them:

```ts
defineGame({ world: { land, towns: { style: ['cottage', 'log-cabin'] } } })   // or `towns: false` for a world without houses
```

**Buildings of the story stand exactly where you put them**, and the town grows around them.

| `look` | Gives |
|---|---|
| `inn` `forge` `hall` `chapel` `temple` `barn` `mill` `keep` `watch` `stable` `stall` `shed` | Whatever serves that purpose in the style of the town |
| `cottage` `log-cabin` `plank-house` `longhall` `turf-house` `townhouses` `paper-house` `adobe-house` `stilt-house` `villa` `bark-longhouse` `round-tower` `watchtower` `bell-tower` ... | That style of building. See them all in the gallery under modular facades. |

- `facing: 90` turns the front east. Left out, it faces the nearest street.
- A landmark with a `look` stands alone in the country: a mill by a stream, a tower on a hill.
- People wait at the door, and go in to sleep. `story.places.standAt(inn)` is where someone stands to knock.
- Give towns flat ground. The console says so when most people wouldn't find room for a house.

## People

```ts
export const maren = defineNpc({
  id: 'maren',
  name: 'Maren',
  title: 'Elder of Reedwater',
  role: 'elder',
  faction: villagers,
  home: marenHouse,
  work: hall,
  schedule: villageDay,
  bonds: { tobin: 40, isla: 25 },
})
```

A schedule is a list of `[hour, activity, 'home' | 'work' | place]`, with `except` for storms, holidays, or anything else a condition can say. People walk between those places by themselves. Only those near the player have a body, so a country full of them costs nothing.

**Who they look like** comes from `look`, then a character with their own id, then one with their role. The kit fits everyone with a body, a voice, and a way of moving. Change any of it in `defineGame({ roles: { maren: { look: 'elder', kind: 'villager' } } })`.

**Word gets around.** `commitDeed(brokeTheDam)` is seen by whoever is there and retold to their friends. Each person judges it by their faction's `values`, and that moves bonds and standing. Ask `knowsOf(maren, brokeTheDam)` to have her bring it up.

**Remarks** are what people say without being asked. Each is tied to a moment, and whoever it suits speaks up when the moment comes.

```ts
export const streetTalk = defineBarks({
  id: 'street-talk',
  who: { role: 'townsfolk' }, // or [maren, tobin], { faction: villagers }, or 'anyone'
  lines: [
    { on: 'greet', say: ['Morning. I think.', 'Mind the goats.'] },
    { on: 'greet', if: questIs(lowWater, 'agreement'), priority: 1, say: 'Hear that? That’s the mill.' },
    { on: 'rain', say: 'Good for the beans, at least.' },
  ],
})
```

| Moment | When |
| --- | --- |
| `greet` | The player comes close, or talks to someone who has no conversation |
| `idle`, and the weather by name: `rain` `snow` `fog` `storm` ... | Now and then, while the player is near |
| `chat`, `play` | Among themselves. `play` is for children. |
| `marvel` `startled` `scared` | They see magic, jump, or run |
| `excuse` | Someone is in their way |
| `victory` | A fight close by has just been won |
| `follow` `stay` `attack` `down` `thanks` | Companions, when they get an order, fall, or are helped up |
| A word of your own | `sayBark(maren, 'word')` in any effect |

**Nobody writes every person in a town.** The kit fills the streets with people who have homes, work, and habits, but no part in the story. Remarks are all they say, so write a handful for each group. Everyone counts as `townsfolk`, and as `child`, `grown`, or `old`, and those who work outdoors also by their trade: `smith`, `farmer`, `woodcutter`, `fisher`, `cook`, or `washer`. Raise the `priority` of what they say after something big has happened, and the whole town seems to have heard.

## Conversations

```ts
export const marenTalk = defineDialogue({
  id: 'maren-talk',
  with: maren,
  cast: { maren },
  // The first entry that fits is where the conversation opens.
  start: [{ if: facts.not('met-maren'), go: 'welcome' }, { if: questIs(lowWater, 'available'), go: 'offer' }, 'waiting'],
  nodes: {
    welcome: [
      ['maren', 'You picked a strange week to visit.', { mood: 'tired', camera: 'close' }],
      { do: facts.set('met-maren') },
      {
        choose: [
          { say: 'Why did it stop?', go: 'offer' },
          { say: 'That sounds like your problem.', tone: 'cold', do: changeBond(maren, -10), go: 'cold' },
        ],
      },
    ],
    waiting: [['maren', ['Any word from upstream?', 'I keep listening for the wheel.', 'It dropped again last night.']]],
    // ...
  },
})
```

A line is `[who, what, how]`. `'you'` is the player, and `'narrator'` is always available. Give several texts and they take turns, so nobody repeats themselves word for word.

| How | |
| --- | --- |
| `mood` | Changes the face, the posture, and the voice: `warm`, `wry`, `tired`, `grim`, `wary`, `afraid`, ... |
| `camera` | `close`, `over-shoulder`, `two-shot`, `wide`, `low`, or a setup the game defines |
| `gesture`, `look` | An animation to play, and whom to look at |
| `if`, `once`, `do` | Say it only when this holds, or only the first time; something that happens as it's said |
| `interrupt` | `{ say, go }` lets the player cut in while the line plays |

| Choice | |
| --- | --- |
| `go`, `then` | Where it leads, or steps to play right here. Without either, the talk continues below the choices. |
| `if` | Hidden unless this holds |
| `needs`, `because` | Visible but locked, with the reason. Shows the player that another way exists. |
| `check`, `pass`, `fail` | Tests a stat. Certain either way, unless `roll` adds a die. |
| `once`, `tone`, `do` | Gone after it's picked; a hint of how it lands; what it changes |

`seconds` with `silence` puts a choice on a clock and makes saying nothing an answer. `interrupted: { left: 'watched', attacked: 'betrayed' }` says what happens when the player walks away or a fight breaks out. `ambient: true` makes a conversation between other people that the player can overhear. `priority: 10` puts a story moment ahead of small talk.

**Writing that works:** give each person something they want from this talk. Let them dodge the question. Keep lines under about 25 words, because they're read over a moving picture. Every choice should tell the player something about who they're being, and at least one line later on should remember it.

## Quests

```ts
export const lowWater = defineQuest({
  id: 'low-water',
  name: 'Low Water',
  kind: 'main',
  giver: maren,
  start: 'ask',
  stages: {
    ask: {
      journal: 'The mill at Reedwater has stopped. Maren thinks somebody here must have noticed something.',
      objectives: {
        tobin: talk(tobin, 'Ask Tobin at the forge'),
        isla: talk(isla, 'Ask Isla about the river', { optional: true }),
      },
      next: 'decide',
    },
    decide: {
      journal: 'Upland families built a dam to save their own fields.',
      objectives: { choice: decide('river', 'Decide what happens to the dam') },
      next: [{ if: facts.is('river', 'shared'), go: 'agreement' }, 'walked-away'],
    },
  },
  outcomes: {
    agreement: { journal: 'Water for the mill by day and the uplands by night.', rewards: [giveXp(300), giveItem(coin, 80)] },
    'walked-away': { journal: 'You left the river to the people who live beside it.', failed: true },
  },
})
```

Objectives finish by themselves when the thing happens: `talk`, `reach`, `defeat`, `collect`, `deliver`, `discover`, `decide`, `escort`, `protect`, `survive`, `until(condition, text)`, and `signal(name, count, text)` for anything else.

- Options: `optional`, `unmarked` (keeps it off the compass when finding the way is the point), `if`, `do`, `at` for `defeat` and `survive`, and `before` for `reach`, which also counts an earlier visit.
- Players do things out of order. Enemies that can't come back count if they were beaten before the quest asked, so nobody is stuck. Make the way there optional, too: `reach(road, '…', { optional: true })`.
- A stage can ask for only some of them with `need`, or put a clock on it with `seconds` and `late`.
- A quest with `auto: true` starts by itself, `repeat: 72` comes back after 72 hours, and `fails` can end it from any stage.

## Scenes

Cues read from top to bottom. Lines and `wait` take time. Everything else starts and lets the next cue begin at once, unless it says `hold`.

```ts
export const arrival = defineScene({
  id: 'arrival',
  cast: { maren },
  at: reedwater,
  cues: [
    { fade: 'in', seconds: 2 },
    { shot: 'wide', look: mill, from: [30, 14, 40], to: [10, 9, 30], seconds: 7 },
    { wait: 2.5 },
    { title: 'Reedwater', subtitle: 'The first dry morning', seconds: 3 },
    { move: 'maren', to: hall, pace: 'walk' },
    { shot: 'close', look: 'maren', seconds: 4 },
    ['maren', 'Sixty years.', { mood: 'tired' }],
  ],
})
```

Also: `face`, `play` (an animation), `effect`, `sound`, `music`, `color`, `do`, `together: [...]`, `if`/`then`/`else`, and `choose`. `from` and `to` are meters from whatever the camera looks at: right, up, and toward the south. The player can skip any scene, and everything in it still ends up where it belongs. Set `skippable: false` only for a moment they must see.

If a tree or a house would hide the subject, the camera turns around it until the view is free, so shots don’t have to know what grows there. After dark, and in the shade, whoever the shot is about gets a warm light from the front and a cool one from behind (tunables `kit.filmLight`). Still, look at every one: `pnpm playtest my-game story --browser` photographs each scene, conversation, and fight.

## Fights

```ts
export const roadBoars = defineEncounter({
  id: 'road-boars',
  name: 'Bristlebacks on the road',
  at: riverRoad,
  level: 'player',
  waves: [
    { spawn: { bristleback: 2 } },
    // The next wave arrives when one is left standing, so there's never a lull.
    { spawn: { bristleback: 2 }, when: { left: 1 }, from: 'behind' },
  ],
})
```

It starts when the player arrives. Give it `trigger: 'manual'` and a beat or `startFight` decides instead. `arena: { radius: 26, lock: true }` keeps everyone in until it's over. A boss is an enemy like any other here: `spawn: { 'the-warden': 1 }`. A fight in a saved game starts again at the wave the player had reached.

`defineWorldEvent` makes small things that can happen anywhere they fit: a stray animal, a baker on the road, a sudden storm. Enemies and bosses themselves are described in `packages/ai/README.md`, and what they're worth in `docs/PROGRESSION.md`.

## Campaigns

Acts hold chapters, chapters hold beats, and a beat is one thing that happens.

```ts
export const campaign = defineCampaign({
  id: 'low-water',
  name: 'Low Water',
  begin: { place: reedwater, hour: 7, do: [giveItem(ashStaff), giveItem(coin, 15)] },
  acts: [
    {
      id: 'dry-morning',
      name: 'A Dry Morning',
      color: 'pale-morning',
      music: 'village',
      chapters: [
        {
          id: 'reedwater',
          card: { title: 'Act One', subtitle: 'A Dry Morning' },
          beats: [
            { id: 'arrive', scene: arrival, checkpoint: true },
            { id: 'meet-maren', until: facts.has('met-maren') },
            { id: 'ask-around', until: objectiveDone(lowWater, 'ask', 'tobin') },
          ],
        },
      ],
    },
  ],
  endings: [
    { id: 'half-a-river', name: 'Half a River', if: facts.is('river', 'shared'), scene: sharedEnding },
    { id: 'someone-elses-river', name: 'Someone Else’s River', scene: leftEnding },
  ],
  again: { keep: ['level', 'skills', 'items'] },
})
```

A beat can play a `scene` or a `talk`, wait for an `encounter`, `route`, or `run`, or simply wait `until` something is true. Every part can wait to begin (`if`), be skipped (`only`), set the `color`, `music`, and `weather`, show a `card`, and save a `checkpoint`. The first ending that fits is the one the player gets, so put the default last.

| Shape | How |
| --- | --- |
| Linear | List the beats. |
| Hub | Give a chapter `order: 'free'`. Its beats open together; `need: 3` moves on after any three. |
| Open world | Give the acts `order: 'free'` and gate them with `if`. |
| Journey | Put a `route` in a beat. |
| Roguelike | Put a `run` in a beat. |
| New game plus | `again.keep`, and `cycleAtLeast(1)` for what changes the second time. |

### Journeys

```ts
export const coastRoad = defineRoute({
  id: 'coast-road',
  name: 'The coast road',
  path: [harbor, { lat: 62.12, lon: 7.15 }, ferry],
  stops: [
    { at: chapel, enter: playScene(shelter) },
    // The road is closed beyond here until this holds.
    { at: ferry, until: facts.has('ferry-runs') },
  ],
  pace: 4,
  weather: [
    { weather: 'snow', weight: 3, along: [0.4, 1] },
    { weather: 'overcast', weight: 2 },
  ],
  events: [strayBoar, travelingBaker],
  eventsPerDay: 3,
})
```

The player can walk all of it, or cover ground with `story.journey.travel(hours)`. Both pass the same time, meet the same stops, and run into the same events.

### Runs

`defineRun` shuffles rooms behind doors: `rooms` with a `kind`, `weight`, and `depth`, `fixed: { 5: 'shop', 10: 'boss' }` for the ones that always come, and `rewards` that the doors promise. `win` and `lose` say what a run leaves behind.

## Checking

`pnpm story my-game` prints two reports and fails if the story can break for a player.

1. **Mistakes in the writing:** ids that don't exist, dialogue nobody can reach, conditions that can never hold, quests that can't be finished, items with no source, missing translations.
2. **Playthroughs on paper:** three kinds of players take turns. One does anything at all, one follows the quests, and one tries whatever nobody has tried. You see how often each ending comes up, every dead end with the steps that led to it, and the lines nobody ever heard.

Fights count as won there. `pnpm playtest my-game story` finds the rest, such as a place nobody can walk to or a boss nobody can beat.

| | |
| --- | --- |
| `--map` | Diagrams of the campaign, each quest, and each conversation, in one Markdown file |
| `--text` | Every line the player can read, by key, for translators |
| `--balance` | How long fights last at each level |
| `--runs 200` | More playthroughs of each kind |

To see one moment without playing up to it, begin there: `?from=the-warden` in the address of the page, `pnpm shot --game my-game --from the-warden`, or `pnpm playtest my-game story --from the-warden`. It takes an act, a chapter, or a beat, and decides everything before it the way a player might have. In a running game, the console has `story` for how far things are and `jump the-warden`.

Put a test next to the content, too. `games/starter/test/story.test.ts` plays the important moments with `headless(game)`, which runs the whole game in Node.

## In code

`game.service('story')` has everything: `facts`, `quests`, `dialogue`, `scenes`, `people`, `places`, `encounters`, `journey`, `campaign`, `clock`, `journal`, `checkpoints`. `story.check(condition)` answers a condition, `story.apply(effect)` does what an effect says, and `story.when(condition, fn)` waits for one to come true. Listen with `game.events.on('story:quest', ...)`; the events are `story:beat`, `story:scene`, `story:dialogue`, `story:line`, `story:encounter`, `story:place`, `story:person`, `story:mood`, `story:ending`, and `story:signal`.

The kit already connects all of this to cameras, animation, sound, music, light, and menus. Reach for code when the game does something no other game does.
