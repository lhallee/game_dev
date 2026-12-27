/** How the world map is drawn. Each theme has its own cartographer. */
export interface MapStyle {
  /**
   * `engraved` draws hills with hachures and forests as little trees.
   * `carved` cuts white lines out of a dark block. `flat` uses bold shapes.
   * `survey` draws contour lines and a grid.
   */
  hand: 'engraved' | 'carved' | 'flat' | 'survey'
  land: string
  high: string
  water: string
  deep: string
  ink: string
  forest: string
  road: string
  /** Areas not yet visited. */
  fog: string
  route: string
  label: string
}
