---
name: ship-game
description: Prepare a game for release and publish it to the web, including final checks, build, hosting, page text, and credits. Use when a game or demo is ready for other people to play.
argument-hint: "[slug]"
disable-model-invocation: true
---

# Ship a game

## 1. Decide if it's ready

Have `playtester` play from a fresh save, start to finish, and fix anything that blocks progress. Then:

- [ ] `pnpm check` and `pnpm playtest <slug>` pass.
- [ ] The first 60 seconds: something beautiful, something to do, no wall of text.
- [ ] Works with keyboard and mouse, gamepad, and touch if you're claiming it.
- [ ] Pause, settings, save, quit to title, and continue all work.
- [ ] Reduced motion, reduced flashing, subtitles, and text size work.
- [ ] Someone with a real graphics card has opened it with `?perf` and it holds 60 frames per second at the default quality. Headless tests can't tell you this.
- [ ] A clear message appears in browsers without WebGPU.
- [ ] `pnpm assets list --game <slug>` shows a license for every outside asset, and the credits screen includes them, the map data attributions, and the fonts.
- [ ] Every real person, culture, and history shown was checked by `historian`.

## 2. Build

```bash
pnpm build <slug>
```

Aim for under 10 MB before the title screen appears. Large map tiles, music, and models should load afterward, behind progress the player can see.

Test the build itself, not the dev server:

```bash
pnpm shot --game <slug> --built --at 3
pnpm playtest <slug> --built story
pnpm exec vite preview --outDir dist games/<slug>     # to play it yourself
```

## 3. Publish

The output in `games/<slug>/dist` is plain static files. Any host works if it serves HTTPS, since browsers allow WebGPU only on secure pages.

| Host | How |
|---|---|
| itch.io | Zip the contents of `dist`, upload as an HTML5 game, and turn on full screen |
| GitHub Pages | Build with `--base /<repository>/`, and publish `dist` |
| Cloudflare Pages, Netlify, Vercel | Point them at `dist`. Cache `assets/` for a year and `index.html` not at all |

Publishing puts it in front of the public. Confirm the destination, the name, and the visibility with the person before doing it.

## 4. The page

- One sentence that says what it feels like to play.
- Three to five screenshots from real play, the best first, and a short clip of the most impressive ten seconds.
- Controls, what hardware and browser it needs, and roughly how long it takes.
- Content warnings where they apply.
- Credits.

## 5. Afterward

Tag the release. Write down what players say in `games/<slug>/GAME.md` under Decisions, along with what you'll do about it.
