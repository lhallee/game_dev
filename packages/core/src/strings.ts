export type StringTable = Record<string, string>

/** Player-facing text by key, so a game can be translated without touching code. */
export class Strings {
  language = 'en'
  private readonly tables = new Map<string, StringTable>()

  add(language: string, table: StringTable) {
    this.tables.set(language, { ...this.tables.get(language), ...table })
  }
  get languages() {
    return [...this.tables.keys()]
  }
  /** Look up a key and fill in `{name}` placeholders. Falls back to English, then to the key. */
  t(key: string, vars?: Record<string, string | number>): string {
    const text = this.tables.get(this.language)?.[key] ?? this.tables.get('en')?.[key] ?? key
    return vars ? text.replace(/\{(\w+)\}/g, (all, name) => String(vars[name] ?? all)) : text
  }
}
