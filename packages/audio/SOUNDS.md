# Sounds

Written by `node tools/lib/audio-report.ts --names`. Change the definitions in `src/sounds`, not this file.

495 sounds, named `group/thing-detail`. A name with a detail that doesn't exist plays the plain one.
Sounds marked with * are loops: keep the handle from `play` and stop it.

| Group | Sounds |
| --- | --- |
| `move/` | jump, airjump, walljump, dash, dodge, roll, climb, mantle, wallrun*, glide-open, glide*, grapple-throw, grapple-hit, grapple-reel*, swim, splash, splash-big, updraft, plunge, speed |
| `cloth/` | rustle, flap |
| `armor/` | rattle, chain |
| `swing/` | light, heavy, thrust, blunt, staff, fist, spin, giant |
| `sword/` | draw, sheath, clash, scrape |
| `hit/` | flesh, flesh-heavy, metal, metal-heavy, wood, wood-heavy, stone, stone-heavy, bone, bone-heavy, leather, leather-heavy, ice, ice-heavy, earth, earth-heavy, water, water-heavy, glass, glass-heavy, cloth, cloth-heavy, spirit, spirit-heavy |
| `guard/` | raise, break |
| `block/` | metal, wood |
| `parry/` | ring, deflect |
| `shield/` | bash |
| `bow/` | draw, release |
| `arrow/` | fly, hit, ricochet |
| `combat/` | critical, stagger, finisher, lock-on, lock-off |
| `fire/` | cast, loop*, release, impact, impact-big, ignite, extinguish, pop |
| `frost/` | cast, loop*, release, impact, impact-big |
| `lightning/` | cast, loop*, release, impact, impact-big |
| `wind/` | cast, loop*, release, impact, impact-big |
| `water/` | cast, loop*, release, impact, impact-big |
| `earth/` | cast, loop*, release, impact, impact-big |
| `nature/` | cast, loop*, release, impact, impact-big |
| `light/` | cast, loop*, release, impact, impact-big |
| `void/` | cast, loop*, release, impact, impact-big |
| `arcane/` | cast, loop*, release, impact, impact-big |
| `magic/` | gather*, rune, circle, charged, fizzle, dispel, beam*, teleport, summon, slow, resume, bless, curse |
| `ward/` | up, hold*, hit, break, down |
| `heal/` | small, big |
| `thunder/` | near, far |
| `blackhole/` | drone*, open, collapse |
| `meteor/` | fall |
| `tornado/` | loop* |
| `explosion/` | small, medium, large, huge |
| `ice/` | crackle, grow, groan |
| `status/` | burn, freeze, shock, poison, bleed, end |
| `warn/` | move, dodge, parry, jump, interrupt, ward |
| `ui/` | focus, select, confirm, back, open, close, tab, toggle, slide, error, hold*, type, page, toast, equip, unlock, purchase, craft, level-up, quest-start, quest-complete, quest-update, title, area, save, countdown, denied |
| `pickup/` | item, coin, coins, gem, herb, ore, wood, potion, scroll, key, weapon, food, health, mana, rare, soul |
| `blip/` | low, mid, high, soft, bell |
| `creature/` | growl, growl-big, snarl, bark, bleat, snort, whimper, howl, howl-pack, roar, roar-big, screech, hiss, chitter, hurt, death, moan, laugh, breath-big |
| `wing/` | flap, flap-big, flutter |
| `hoof/` | dirt, stone, snow, wood |
| `horse/` | neigh, snort |
| `bird/` | robin, sparrow, chickadee, thrush, wren, warbler, dove, crow, raven, gull, hawk, owl, owl-screech, woodpecker, duck, goose, rooster, hen |
| `heart/` | beat |
| `voice/` | effort-low, effort-high, hurt-low, hurt-high, shout-low, shout-high, death-low, death-high, breath |
| `eat/` | bite, gulp |
| `break/` | wood, wood-big, stone, stone-big, brick, brick-big, plaster, plaster-big, tile, tile-big, metal, metal-big, glass, glass-big, ice, ice-big, thatch, thatch-big, earth, earth-big, cloth, cloth-big, pot, pot-big, bone, bone-big |
| `collapse/` | rumble, creak, dust |
| `tree/` | crack, fall |
| `door/` | open, close, slam, creak, locked, stone |
| `gate/` | iron |
| `chest/` | open, close |
| `lever/` | pull |
| `switch/` | click |
| `anvil/` | hit |
| `axe/` | chop |
| `pick/` | hit |
| `hammer/` | wood |
| `saw/` | wood |
| `forge/` | quench |
| `rope/` | creak |
| `chain/` | rattle |
| `bell/` | large, small |
| `gong/` | hit |
| `glass/` | clink |
| `cart/` | wheels* |
| `mill/` | wheel* |
| `amb/` | wind-light*, wind-strong*, wind-howl*, wind-trees*, wind-pines*, grass*, rain-light*, rain-heavy*, rain-leaves*, rain-roof*, snow*, blizzard*, stream*, river*, waterfall*, sea*, lake*, crickets*, katydids*, cicadas*, frogs*, insects*, hearth*, cave*, room*, underwater*, murmur*, crowd*, battle*, magic*, dread* |
| `wave/` | crash, lap |
| `drip/` | cave |
| `branch/` | creak, snap |
| `gust/` | pass |
| `dog/` | far |
| `rockfall/` | small |
| `quake/` | rumble* |
| `crowd/` | cheer, gasp |
| `splash/` | small |
| `drum/` | taiko, odaiko, taiko-rim, tom, doum, tek, ka, slap, frame, frame-tip, hand-low, hand-open, hand-high, hand-slap, snare, roll, kick, brush, heart, shaker, tambourine, clap, clave, block, bell-high, bell-low, anvil, crash, swell, gong |
| `step/` | grass-sneak, grass-walk, grass-run, leaves-sneak, leaves-walk, leaves-run, moss-sneak, moss-walk, moss-run, dirt-sneak, dirt-walk, dirt-run, mud-sneak, mud-walk, mud-run, sand-sneak, sand-walk, sand-run, gravel-sneak, gravel-walk, gravel-run, stone-sneak, stone-walk, stone-run, snow-sneak, snow-walk, snow-run, ice-sneak, ice-walk, ice-run, wood-sneak, wood-walk, wood-run, metal-sneak, metal-walk, metal-run, water-sneak, water-walk, water-run, cloth-sneak, cloth-walk, cloth-run |
| `land/` | grass-light, grass-heavy, leaves-light, leaves-heavy, moss-light, moss-heavy, dirt-light, dirt-heavy, mud-light, mud-heavy, sand-light, sand-heavy, gravel-light, gravel-heavy, stone-light, stone-heavy, snow-light, snow-heavy, ice-light, ice-heavy, wood-light, wood-heavy, metal-light, metal-heavy, water-light, water-heavy, cloth-light, cloth-heavy |
| `slide/` | grass*, leaves*, moss*, dirt*, mud*, sand*, gravel*, stone*, snow*, ice*, wood*, metal*, water*, cloth* |
