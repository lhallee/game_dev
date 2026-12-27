import { defineComponent } from '@gf/core'

export interface LookData {
  /** Who or what to draw: an id from `looks`. */
  id: string
  /** Size, where 1 is as designed. Bigger bodies move more slowly. */
  scale: number
  /** Liveliness of squash and stretch: 0 is realistic, 1 is an anime hero, 2 is rubber. */
  squash: number
  /** Not drawn, but still there: for first person and cutscenes. */
  hidden: boolean
}

/** Which body an entity has. The module builds it when this is added and removes it with the entity. */
export const Look = defineComponent<LookData>('Look', () => ({ id: 'traveler', scale: 1, squash: 1, hidden: false }))
