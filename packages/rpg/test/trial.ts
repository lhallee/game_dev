import { Rpg, type RpgOptions } from '@gf/rpg'
import { type Content, collectContent, Story } from '@gf/story'

/** A story with progression and no game around it. `log` collects events as short lines. */
export function start(content: Content | object = {}, o: RpgOptions & { seed?: number } = {}) {
  const story = new Story({ content: 'find' in content ? (content as Content) : collectContent({ ...content }), seed: o.seed ?? 1 })
  const rpg = new Rpg(story, o)
  return { story, rpg, hero: rpg.hero }
}

/** Everything a story said on one kind of event, from now on. */
export function hear<T>(story: Story, event: string): T[] {
  const heard: T[] = []
  story.events.on(event as 'story:fact', (e) => heard.push(e as T))
  return heard
}
