/**
 * Things that happen in play and that the story cares about. The story module
 * sends most of these by itself; game code sends the rest with `story.signal`.
 */
export type Signal =
  /** Something was defeated. `what` is its kind, such as 'wolf'. Tags such as 'boss' count too. */
  | { type: 'defeat'; what: string; tags?: readonly string[]; encounter?: string }
  /** A conversation with someone ended. */
  | { type: 'talk'; person: string }
  /** The number of an item the player carries changed. */
  | { type: 'item'; item: string }
  | { type: 'reach'; place: string }
  | { type: 'leave'; place: string }
  | { type: 'discover'; what: string }
  /** Someone under escort arrived. */
  | { type: 'escorted'; person: string; place: string }
  /** Someone or something the player had to protect is gone. */
  | { type: 'lost'; what: string }
  | { type: 'won'; encounter: string }
  | { type: 'custom'; name: string; amount?: number; data?: unknown }
