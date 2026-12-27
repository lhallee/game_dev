import { defineFacts, oneOf } from '@gf/story'

/** What the story remembers. Each fact starts at the value here; `oneOf` starts at its first option. */
export const facts = defineFacts({
  'met-maren': false,
  /** How many villagers have shared what they know about the river. */
  clues: 0,
  /** What became of the river. */
  river: oneOf(['low', 'shared', 'freed', 'abandoned']),
  /** Corin has been offered a fair hearing. */
  'corin-listened': false,
})
