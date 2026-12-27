import { Rpg } from '@gf/rpg'
import { village } from '@gf/rpg/samples/village/index'
import {
  campaignGraph,
  dialogueGraph,
  extractStrings,
  formatSimulation,
  giveItem,
  questGraph,
  Story,
  simulateStory,
  statAtLeast,
  storyMap,
  validateContent,
} from '@gf/story'
import { describe, expect, test } from 'vitest'

/** Low Water, played by hand. */
class Playthrough {
  story: Story
  rpg: Rpg
  constructor(seed = 1) {
    this.story = new Story({ content: village, seed })
    this.rpg = new Rpg(this.story)
  }
  begin() {
    this.story.campaign.begin()
    this.story.scenes.skip()
    return this
  }
  get hero() {
    return this.rpg.hero
  }
  /** Talk to someone, giving these answers in order. */
  talk(person: string, ...answers: string[]) {
    const { dialogue } = this.story
    if (!dialogue.talkTo(person)) throw new Error(`${person} has nothing to say`)
    const left = [...answers]
    for (let i = 0; dialogue.active; i++) {
      if (i > 60) throw new Error(`The talk with ${person} never ends`)
      const { view } = dialogue
      if (!view?.choices.length) dialogue.next()
      else {
        const want = left.shift()
        const c = view.choices.find((x) => x.text === want)
        if (!c) throw new Error(`Can't say "${want}". Choices: ${view.choices.map((x) => x.text).join(' | ')}`)
        if (!c.available) throw new Error(`"${want}" is closed: ${c.because}`)
        dialogue.choose(c.index)
      }
    }
    expect(left, 'answers never asked for').toEqual([])
  }
  goTo(place: string) {
    const p = this.story.places.positionOf(place)
    this.story.places.movePlayer(p.x, p.z)
    this.story.settle()
  }
  defeat(what: string, n = 1) {
    for (let i = 0; i < n; i++) this.story.signal({ type: 'defeat', what, encounter: this.story.encounters.active[0] })
  }
  get beats() {
    return this.story.campaign
      .now()
      .filter((p) => p.kind === 'beat')
      .map((p) => p.id)
  }
  /** Stop here, and go on in a new game from the save file. */
  saveAndLoad() {
    const file = JSON.stringify(this.story.save())
    const next = new Playthrough()
    next.story.load(JSON.parse(file))
    expect(JSON.parse(JSON.stringify(next.story.save()))).toEqual(JSON.parse(file))
    return next
  }
}

describe('Low Water', () => {
  test('has nothing wrong with it', () => {
    expect(validateContent(village)).toEqual([])
  })

  test('can be settled by talking, across a save in the middle of a quest', () => {
    let p = new Playthrough().begin()
    expect([p.hero.count('ash-staff'), p.hero.count('barley-bread'), p.hero.count('coin'), p.hero.skills.points]).toEqual([1, 2, 15, 2])
    expect(p.beats).toEqual(['meet-maren'])
    // Two points in people instead of blows.
    p.hero.skills.learn('wayfarer', 'long-stride')
    p.hero.skills.learn('wayfarer', 'kind-words')
    p.hero.wearBest()
    p.talk('maren', 'How long has it been running?', 'I’ll ask around.')
    expect([p.story.quests.is('low-water', 'ask'), p.beats]).toEqual([true, ['ask-around']])
    p.talk('isla', 'You know more than frogs do.')
    p.talk('tobin')
    expect([p.story.quests.is('low-water', 'upstream'), p.story.facts.get('clues'), p.beats]).toEqual([true, 2, ['find-the-dam']])

    p.goTo('river-road')
    expect(p.story.encounters.active).toEqual(['road-boars'])
    p.defeat('bristleback', 2)

    // Halfway through a fight, on an optional objective, wounded, and carrying things.
    p.hero.body.hurt(30, 'physical', '', 0, null)
    p.hero.statuses.apply('bleed')
    p.rpg.tick(0.3)
    const before = { quest: p.story.quests.view('low-water'), attack: p.hero.sheet.get('attack'), hp: p.hero.body.hp, xp: p.hero.levels.xp }
    p = p.saveAndLoad()
    expect({
      quest: p.story.quests.view('low-water'),
      attack: p.hero.sheet.get('attack'),
      hp: p.hero.body.hp,
      xp: p.hero.levels.xp,
    }).toEqual(before)
    expect(before.quest.objectives.map((o) => [o.id, o.have])).toEqual([
      ['gorge', 0],
      ['road', 2],
      ['dam', 0],
    ])
    expect(p.story.encounters.active).toEqual(['road-boars'])

    p.defeat('bristleback', 2)
    expect(p.story.quests.view('low-water').objectives.find((o) => o.id === 'road')?.done).toBe(true)
    p.goTo('alder-gorge')
    p.goTo('dam')
    expect([p.story.quests.is('low-water', 'decide'), p.beats, p.story.journal.has('about-the-dam')]).toEqual([true, ['the-choice'], true])
    p.talk('corin', 'Isla’s sister lives up here, doesn’t she?', 'Day for the mill, night for your fields.')
    expect([p.story.facts.get('river'), p.hero.count('sluice-key'), p.beats]).toEqual(['shared', 1, ['settled']])

    p = p.saveAndLoad()
    p.goTo('hall')
    p.talk('maren')
    // The key is delivered, the reward is in the bag, and the river's thanks with it.
    expect([
      p.hero.count('sluice-key'),
      p.hero.count('coin') >= 95,
      p.hero.count('reed-coat'),
      p.hero.boons.stacks('river-blessing'),
    ]).toEqual([0, true, 1, 1])
    expect([p.story.scenes.playing, p.story.campaign.ended]).toEqual(['shared-ending', null])
    p.story.scenes.skip()
    expect(p.story.campaign.ended).toBe('half-a-river')
    expect(p.story.journal.hasEarned('peacemaker')).toBe(true)
  })

  test('or by breaking the dam, and then again from the start with what was earned', () => {
    const p = new Playthrough().begin()
    p.hero.skills.learn('wayfarer', 'long-stride')
    p.hero.skills.learn('wayfarer', 'steady-hands')
    p.talk('maren', 'That sounds like your problem.')
    p.talk('maren', 'I’ll ask around.')
    p.talk('tobin')
    p.goTo('dam')
    p.talk('corin', 'Open it, or I will.', 'I’ll take that chance.')
    expect([p.beats, p.story.encounters.active]).toEqual([['the-warden'], ['warden-fight']])
    // Falling leads back to the checkpoint, and the fight begins again.
    p.story.checkpoints.respawn()
    expect([p.beats, p.story.encounters.active]).toEqual([['the-warden'], ['warden-fight']])
    const { xp } = p.hero.levels
    p.defeat('the-warden')
    expect(p.hero.levels.total).toBeGreaterThan(xp + 160)
    expect(p.hero.inventory.stacks.some((s) => s.item === 'tusk-spear' || s.item === 'reed-coat')).toBe(true)
    expect(p.beats).toEqual(['last-word'])
    p.talk('maren')
    p.story.scenes.skip()
    expect(p.story.campaign.ended).toBe('full-spate')

    const { level } = p.hero
    expect(level).toBeGreaterThan(1)
    p.story.campaign.again()
    p.story.scenes.skip()
    expect([p.story.campaign.cycle, p.hero.level, p.hero.skills.rank('wayfarer', 'steady-hands'), p.story.facts.get('river')]).toEqual([
      1,
      level,
      1,
      'low',
    ])
    expect([p.story.quests.is('low-water', 'available'), p.beats, p.hero.boons.all()]).toEqual([true, ['meet-maren'], []])
  })

  test('or by walking away', () => {
    const p = new Playthrough().begin()
    p.talk('maren', 'Why did it stop?', 'I’ll ask around.')
    p.talk('tobin')
    p.goTo('dam')
    p.talk('corin', 'They’re losing the river. Do you know that?', 'This isn’t my river. Good luck.')
    p.talk('maren')
    p.story.scenes.skip()
    expect([p.story.campaign.ended, p.story.quests.is('low-water', 'failed')]).toEqual(['someone-elses-river', true])
  })

  test('simulated players reach every ending, see everything, and never get stuck', () => {
    const r = simulateStory(village, { runs: 8, setup: (s) => void new Rpg(s) })
    expect(formatSimulation(r)).toContain('No dead ends found.')
    expect(r).toMatchObject({ playthroughs: 24, unfinished: 0, errors: [], deadEnds: [] })
    for (const [ending, n] of Object.entries(r.endings)) expect(n, ending).toBeGreaterThan(0)
    expect(r.unseen).toEqual({ nodes: [], outcomes: [] })
  })
})

describe('a day in Reedwater', () => {
  test('people keep their hours, and a storm keeps them home', () => {
    const { story } = new Playthrough().begin()
    const day = (hour: number) => {
      story.clock.set(1, hour)
      return ['maren', 'tobin', 'isla'].map((id) => `${story.people.state(id).doing} at ${story.people.state(id).place}`)
    }
    expect(day(10)).toEqual(['work at hall', 'work at forge', 'work at herb-garden'])
    expect(day(12.5)).toEqual(['eat at heron-inn', 'eat at heron-inn', 'rest at isla-house'])
    expect(day(19.5)).toEqual(['socialize at heron-inn', 'socialize at heron-inn', 'socialize at heron-inn'])
    expect(day(23)).toEqual(['sleep at maren-house', 'sleep at forge', 'sleep at isla-house'])
    story.clock.setWeather('storm')
    expect(day(10)).toEqual(['rest at maren-house', 'rest at forge', 'work at herb-garden'])
  })

  test('the forge sells while Tobin is there, and more to a friend', () => {
    const { story, rpg, hero } = new Playthrough().begin()
    story.clock.set(1, 10)
    expect(rpg.shops.stock('forge-shop', hero).map((l) => l.item)).toEqual(['barley-bread', 'bar-iron', 'ash-staff'])
    story.people.changeBond('tobin', 40)
    expect(rpg.shops.stock('forge-shop', hero).map((l) => l.item)).toContain('wading-boots')
    expect(rpg.shops.priceToBuy('forge-shop', 1)).toBeLessThan(9)
    expect(rpg.shops.buy('forge-shop', 1, hero).ok).toBe(true)
    story.clock.set(1, 12.5)
    expect(rpg.shops.buy('forge-shop', 1, hero)).toEqual({ ok: false, because: 'Closed while Tobin is away' })
  })

  test('word gets around', () => {
    const { story } = new Playthrough().begin()
    const heard: string[] = []
    story.events.on('story:heard', (e) => heard.push(`${e.person} ${e.firsthand ? 'saw' : 'heard'}`))
    story.clock.set(1, 14)
    story.places.movePlayer(-6, -14)
    story.people.commit('broke-the-dam')
    expect(heard).toEqual(['maren saw'])
    // After an evening or two at the inn, everyone in the village knows. They're glad of the water, on balance.
    story.clock.advance(48)
    expect(heard.slice(1).sort()).toEqual(['isla heard', 'tobin heard'])
    expect(story.people.standing('reedwater-folk')).toBeGreaterThan(0)
    // What happens at the dam, the uplanders see for themselves.
    story.places.movePlayer(70, -960)
    story.people.commit('shared-the-river')
    expect(heard.at(-1)).toBe('corin saw')
    expect(story.people.standing('uplanders')).toBeGreaterThan(0)
  })

  test('mint grows back, and turns into tonic by a fire', () => {
    const { story, rpg, hero } = new Playthrough().begin()
    story.quests.start('mint-for-isla')
    for (let day = 0; day < 9 && hero.count('river-mint') < 7; day++) {
      rpg.gathering.gather('mint-patch', hero)
      expect(rpg.gathering.whyNot('mint-patch', hero)).toBe('Not grown back yet')
      story.clock.advance(24)
    }
    expect(story.quests.is('mint-for-isla', 'bring')).toBe(true)
    expect(rpg.crafting.craft('mint-tonic', hero, { station: 'hearth' }).ok).toBe(true)
    story.clock.set(20, 10)
    story.dialogue.talkTo('isla')
    while (story.dialogue.active) story.dialogue.next()
    expect([story.quests.outcome('mint-for-isla'), hero.count('mint-tonic')]).toEqual(['done-well', 3])
  })
})

describe('tools for writers', () => {
  test('graphs draw the branches', () => {
    const talk = dialogueGraph(village.get('dialogue', 'corin-talk'))
    expect(talk).toMatch(/^flowchart/)
    for (const node of ['meeting', 'sister', 'terms', 'deal', 'threat']) expect(talk).toContain(node)
    expect(questGraph(village.get('quest', 'low-water'))).toContain('agreement')
    expect(campaignGraph(village.get('campaign', 'low-water'))).toContain('Half a River')
    expect(storyMap(village)).toContain('low-water')
  })

  test('every line can be translated, and the words keep their keys', () => {
    const strings = extractStrings(village)
    expect(Object.keys(strings).length).toBeGreaterThan(150)
    expect(strings['item.ash-staff.name']).toBe('Ash staff')
    expect(Object.values(strings)).toContain('Sixty years.')
    const story = new Story({ content: village })
    const rpg = new Rpg(story)
    story.strings.add('de', {
      'currency.coin.plural': 'Münzen',
      'stat.insight.name': 'Gespür',
      'person.maren.name': 'Marlene',
      'item.ash-staff.name': 'Eschenstab',
      'skill.wayfarer.long-stride.name': 'Langer Schritt',
    })
    story.strings.language = 'de'
    expect([story.nameOf('maren'), story.nameOf('ash-staff'), rpg.hero.skills.view('wayfarer')[0].name]).toEqual([
      'Marlene',
      'Eschenstab',
      'Langer Schritt',
    ])
    expect(story.rewards(giveItem('coin', 80))).toEqual(['80 Münzen'])
    expect(story.describe(statAtLeast('insight', 3))).toContain('Gespür')
  })
})
