---
name: make-menu
description: Design and build a menu screen, HUD element, theme, or tutorial prompt that works with mouse, keyboard, gamepad, and touch. Use for new screens, restyling the interface to fit a game's world, and prompts that players miss.
argument-hint: "[screen or element]"
---

# Make a menu

Players open a menu because they want something. Give it to them in one look and one press.

`packages/ui/README.md` has the 25 screens that already exist, the themes, and what each needs from the game. Look at one:

```bash
pnpm shot ui-menus --query "screen=inventory&theme=folio"      # or strike, broadside, meridian
pnpm shot ui-hud
```

## 1. Decide what it's for

- **The question** the player has when they open it. One screen answers one question.
- **The one thing** they'll do most. It gets the focus when the screen opens and the strongest color.
- **What they need to see** to decide. List it, order it, and remove the last third.

Would it be better in the world? A glow on the blade beats a widget, and a sign beats a prompt.

## 2. A look of its own

Every game gets its own theme. Start from the closest and change what differs, in `games/<slug>/src/theme.ts`:

```ts
export const frost = defineTheme({ id: 'frost', name: 'Frost', color: { accent: '#7fd6ff' } }, folio)
```

Take type, ornament, and texture from the setting: what do people there carve, print, stitch, or stamp? If the result would suit any other game, keep going. Avoid the look of a web app: rounded cards, purple gradients, frosted glass, emoji. In `contrastReport(theme)`, every `ratio` has to reach what it `needs`.

## 3. Build it

```tsx
import type { ScreenDef } from '@gf/ui'
import { Button, Page, SectionHead, useT, useUi } from '@gf/ui/components'

function Fishing({ water }: { water: string }) {
  const ui = useUi()
  const t = useT()
  return (
    <Page title={water}>
      <SectionHead>{t('fishing.tonight')}</SectionHead>
      <Button primary onPress={() => ui.screens.close('fishing', 'cast')}>{t('fishing.cast')}</Button>
    </Page>
  )
}
export const fishing: ScreenDef = { id: 'fishing', view: Fishing, title: 'fishing.title' }
```

Add it with `kit.game.service('ui').screens.define(fishing)` in the game's `setup`, and open it with `await ui.screens.open('fishing', { water })`, which returns what the player chose.

- Use the ready components. They bring focus, sounds, controller support, and every theme.
- Numbers that change live are signals, read inside the smallest component that shows them.
- Sizes in `24u` (layout) and `20t` (type). `inset-inline-start`, not `left`.
- Every word goes through `t()`, with English in the game's `strings`.

## 4. Look at it five ways

```bash
pnpm shot ui-menus --query "screen=fishing&with=games/<slug>/src/fishing.tsx"
pnpm shot ui-menus --query "screen=fishing&with=…&device=gamepad" --width 1920 --height 1080
pnpm shot ui-menus --query "screen=fishing&with=…&text=1.4&lang=pseudo"
pnpm shot ui-menus --query "screen=fishing&with=…&device=touch" --width 844 --height 390
pnpm shot ui-menus --query "screen=fishing&with=…&contrast=1"
```

Nothing overlaps, nothing is cut off, and the eye lands on the one thing first. Then `/look-and-improve` for the design itself.

## 5. Use it without a mouse

Only arrows, Enter, and Escape. Then only a gamepad. Can you reach everything, always see where you are, and always get out? Opening takes under 150 ms, and no animation makes the player wait.

## Teaching

Teach one idea at the moment it's needed, let the player do it, and never show it again. A short note beside the action is `ui.menus.tutorial.hint.value = { id, title, text }`, where `{action:jump}` in the text becomes the right key or button. Only what truly needs a picture gets a `lesson`.

## Hand over

Pictures at desktop and phone size, what you left out and why, and anything you couldn't try on a real controller, phone, or screen reader.
