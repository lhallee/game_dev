/**
 * Who fights whom. A team is only a name, and different teams are enemies
 * unless told otherwise. Two names are special: nobody fights `neutral`, and
 * anyone can break an `object`, though no one goes looking for a fight with it.
 */
export class Relations {
  private readonly table = new Map<string, boolean>()

  /** Decide how two teams treat each other. Applies both ways. */
  set(a: string, b: string, hostile: boolean) {
    this.table.set(pair(a, b), hostile)
  }

  hostile(a: string, b: string): boolean {
    const known = this.table.get(pair(a, b))
    if (known !== undefined) return known
    if (a === b) return false
    return a !== 'neutral' && b !== 'neutral' && a !== 'object' && b !== 'object'
  }

  /** Can a blow from one team land on the other at all? */
  hurts(from: string, to: string): boolean {
    return from === 'object' || to === 'object' || this.hostile(from, to)
  }
}

const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
