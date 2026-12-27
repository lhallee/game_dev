# Interface

Menus, HUD, map, settings, dialogue, touch controls, and developer tools, drawn over the game with Preact.

```ts
const pointer = game.attachInput(canvas) // lets the interface take and release the mouse
await game.use(uiModule({ theme: folio, root: document.getElementById('ui'), pointer }))
const ui = game.service('ui')

ui.hud.health.value = { value: 80, max: 100 }
ui.hud.toast.emit({ icon: 'herb', title: 'Salt Thyme', count: 3 })
if (await ui.confirm({ title: 'Leave the harbor?' })) ui.screens.open('map')
```

The package knows nothing about combat, magic, or quests. It draws plain models made of signals, and the game (or
`@gf/kit`) fills them: `ui.hud`, `ui.map`, and `ui.menus`. Changing a signal redraws only what shows it, and nothing
runs while nothing changes. `fillSample(ui)` from `@gf/ui/sample` fills everything with a made-up game, which is a good
way to see what each model expects. Browse the results on the gallery's `ui-menus` page.

If the canvas is attached after the modules start, set it then: `ui.pointer = game.attachInput(canvas)`. Without it, the
mouse stays free during play.

## Screens

`title`, `new-game`, `load`, `save`, `settings`, `pause`, `inventory`, `character`, `skills`, `spellbook`, `journal`,
`codex`, `map`, `shop`, `craft`, `dialogue`, `cutscene`, `lesson`, `photo`, `loading`, `death`, `victory`, `credits`,
`confirm`, and the title cards `chapter` and `boss-intro`.

`ui.screens.open(id, props)` takes over input, pauses if the screen asks for it, and resolves when the screen closes.
Add or replace one with `ui.screens.define({ id: 'fishing', view: Fishing, title: 'fishing.title' })`. Build it from
`@gf/ui/components`, so it works with every device and theme. The HUD hides behind screens. `hud.subtitle` stays visible
over cutscenes. Take out what a game doesn't need with `ui.screens.remove('spellbook', 'photo')`, and the tabs, menu
entries, and shortcuts that lead there disappear too. Without `new-game`, the title starts a game at once.

## Themes

`folio` (ink and gold leaf), `strike` (stencil and signal red), `broadside` (carved woodcut), and `meridian` (clean
instrument). A theme holds colors by job, fonts, a type scale, motion, a map style, sounds, drawn ornament, and CSS.
Start from one and change what differs:

```ts
export const frost = defineTheme({ id: 'frost', name: 'Frost', color: { accent: '#7fd6ff' } }, folio)
```

The new theme keeps the shapes of the old one, and its ornament is redrawn in the new colors. `contrastReport(theme)`
lists text and background pairs with the contrast each needs. The tests hold all four themes to it, in high contrast and
with every color vision setting.

Sizes in CSS are `24u` for layout and `20t` for type. Both scale with the screen, and type also follows the player's text
size. Use `inset-inline-start` instead of `left`, so right-to-left languages work. In the HUD, write `.part:dir(rtl)`
instead of `[dir="rtl"] .part`: with touch controls up, the HUD keeps its sides and only its text turns.

## What the game connects

Each setting is sent as a `settings:change` event with its `id` and `value`: once at the start, then on every change.

| Setting ids | Who acts on them |
| --- | --- |
| `controls.*`, `accessibility.*` except the row below, and `gameplay.minimap`, `.objectives`, `.enemyHealth`, `.damageNumbers`, `.tutorials` | This package |
| `audio.*` | `@gf/audio`, without help |
| `graphics.*`, `camera.*`, and the rest of `gameplay.*` | The game or `@gf/kit` |
| `accessibility.reduceMotion`, `.reduceFlashes`, `.toggleSprint`, `.toggleGuard`, `.toggleSlide` | The game. The interface also obeys the first two for its own effects |

- **Photo mode:** fill `ui.menus.photo.settings`, and set its `set`, `capture`, and `reset` actions.
- **Touch:** controls appear by themselves on touch screens. Change `ui.touch.value` when the buttons should differ.
- **Sound:** the interface emits `sound` events named `ui/focus`, `ui/select`, and so on.
- **World positions:** markers use the render service's `toScreen`. Replace `ui.project` if there is another camera.

## Text

All text goes through `ui.t(key, vars)`. English lives in `strings/en.ts`, and a game's own table wins over it. Set the
language to `pseudo` to find text that was never translated and layouts that break when words get longer.

## Fonts

Every font is licensed under the SIL Open Font License 1.1 and is served with the game. Nothing is fetched from elsewhere.

| Theme | Fonts |
| --- | --- |
| Folio | Goudy Bookletter 1911, Alegreya, Alegreya Sans |
| Strike | Sofia Sans Condensed, Sofia Sans Extra Condensed |
| Broadside | Grenze Gotisch, Grenze, IM Fell DW Pica |
| Meridian | Michroma, Saira |

The license texts are in each `@fontsource` package. Ship them with a game's credits.
