# Midnight Paper City: director's plan

Status: published 2026-12-29 with the owner's approval. The owner chose this direction, rejected the first code-drawn prototype as amateurish, and locked the courier and hover-scooter from the Festival Dusk painting.

## Promise
You are the evening courier. You leave at golden dusk, night falls, and the town goes dark. Ride beautifully and you light it again.

## Core skill: land level
The scooter already rotates on its own while airborne (one turn per 625 ms). A landing is **Perfect** when it touches down close to level, so hold and release decide *when* you land, not only *where*. There is no painted target: you read the ship.
- Perfect: rotation error within about 50 degrees of level after at least one full turn (or 0 turns on a short hop does not count). Tuned by playtest.
- Clean: any other safe landing. Never lethal, never punished beyond one chain step.
- Chain: Perfect +1, clean -1. Multiplier x1 / x2 / x3 / x5 at chain 0 / 2 / 5 / 9. Chain drives score, light, trail, scarf and music together.
- Near miss: genuine 0.05 to 0.25 unit hazard clearance, once per hazard.
- Touchdown rewards fire once per touchdown, not every grounded frame (existing bug).

## Unchanged
Boost 12.5, forward kick 4.5, gravity -32 / -8.5 / -58, 110 ms late-jump grace, 625 ms rotation, fuel cost 0.34, platform widths 2.4 to 8, gaps 1.8 to 5.5, height band, moving decks, drones and lasers. No loot, currency or random rewards.

## Run arc
0-15 s dusk, short readable hops. 15-35 s sunset to night, two roofs or one long skip. 35-60 s midnight, moving decks and terraces. 60-90 s hazards, long glides, tall climbs. Two forgiving roofs follow each demanding phrase. Phrases are composed and checked against the real jump arc.

## Look
Painted art, not code-drawn shapes. One dusk master per building; a mask isolates windows and lanterns, and a shader produces dusk, dark and lit states from the same pixels. Light spreads from each Perfect as a world-space wave. Depth from colour fog, real gaps in the skyline, cloud banks between layers, reflections, sparse foreground. Neon is reserved for rideable edges, propulsion and earned chain energy; red for danger.

## Motion
Layered rig: scooter body, two sprung hover pads, posed rider, simulated scarf. Anticipation, stretch, settle on every action. Continuous tapered light ribbon instead of dots; it changes with chain tier. Timing table in the Astra brief (boost, glide, dive, perfect, clean, chain up/down, near miss, crash, retry).

## UX
Bike always fully on screen, portrait included, with at least 8 units of road ahead. Tap retries at once; leaderboard and name entry sit behind a button. Dedicated HUD space at 360x640 and 640x360. Reduced-motion respected.

## Budget
Vanilla modules and three.js. First-load art under 4 MB. DPR and bloom tiers. No per-frame allocation in hot paths. A real phone still has to be measured.

## Files
| File | Owner | Purpose |
| --- | --- | --- |
| `flow.mjs`, `phrases.mjs` + tests | Astra | Pure landing, chain, scoring and composed terrain rules |
| `courier.js` | Astra | Rig, scarf, ribbon trail, particles, headlight |
| `city.js`, `decks.js` | Claude | Relit painted city, clouds, wave, platforms |
| `game.js`, `index.html`, `highscore.js`, `audio.js` | Claude | Integration, camera, HUD, retry, sound |
| `tools/build-art.py` | Claude | Key out backgrounds, mask lights, pack WebP |

Scores run far higher than before, so the leaderboard shows a new season from launch. Older rows are kept.

## As built (2026-12-29)

These notes replace the matching parts of the plan above.

- **Sky:** a run opens at the player's local hour, with the real moon phase. It moves to night by 40 s and reaches sunrise at 150 s. Add `?hour=18.2` to the address to preview a time of day.
- **Spin:** `spin.mjs` gives the scooter angular momentum. A boost kicks it, it winds up to 3.1π rad/s, holding brakes it to 0.7π, and it hangs near level and whips through upside down. A higher roof ahead gives a backflip, a lower one a front flip, and level ground cycles through barrel roll, backflip, whirl and front flip. The Perfect window is 0.32 rad.
- **Trail:** `trail.js` draws a painted ribbon with flowers. Each chain tier has its own painting; it is cosmetic and never random loot.
- **Roof edges:** every roof carries two neon circuits in a contrasting pair, cut from painted sign hardware. Some sections stutter or stay dark, never the two ends. A Perfect relights the whole roof. Reduced motion stops the flicker.
- **Type:** Josefin Sans (OFL) beside the painted title, on soft shade instead of boxes.
- **Trail:** follows the ride's path rather than the tailpipe, so a flip draws one arc. Points are laid at a fixed 60 per second. Colour follows the multiplier: cyan, rose, amber, gold.
- **Score text:** Perfects are stamped below the roof just landed on. Letters and near misses float above the rider.
- **Camera:** follows the rider but keeps the roofs ahead in frame, which matters most on landscape phones.
- **Reduced motion:** no shake, camera dip, hit-stop or field-of-view change.

### Rules added in the second pass

- **Glide fades.** Holding gives full lift for .42 s, none after .66 s. Before, one hold could float for almost 3 s and skip whole stretches.
- **Tap buffer** of .12 s before a landing or a lantern.
- **One combo.** Lanterns, air hops, wires and koi since the last roof are links; the landing pays its points times links + 1, up to 9 links.
- **Extras stay above proven roofs.** Lanterns bounce, lamp wires grind, the koi carries. No route needs them.
- **Roofs** lift up to 1.0 either way, or sink up to .95 after touchdown.
- **Upgrades** last one run and come in a fixed order, two at a time. No drops, currency or saved power.
- **Director** (`director.mjs`): one skill number sets speed (9 to 20), terrain, hazards and motion, with a 26 s tension wave. Recent form is kept in `localStorage` under `neondrift_form`.
- **Hazards** (`hazards.mjs`): 2.35 tall at most, on roofs that hold still, with two clear roofs between them and no lantern, wire or koi overhead. One is placed only where a flight from the roof before can clear it and land beyond, judged from the lowest that roof can be. `tests/hazards.test.mjs` flies every allowed layout. The sweeping laser's hitbox used to be the mirror image of its drawing; it now follows the beam.
- **Fall**: freeze, startled hop, tumble, parasol. Results at 1.25 s, retry from .45 s.
- **Menu**: "Ride" is a neon sign hung under the first roof (`marquee.js`). It flares as the courier hops, swings as he lands and rolls away with the town. The courier uses live physics. Still with reduced motion. Buttons are plain line glyphs; no plaques, medallions or key captions.

Robot runs of the real game code (8 to 20 per level, stopped at 235 s) are noisy: with 80 ms timing error medians ranged from 18 to 34 s, with 35 ms from 31 to 235 s, with 8 ms from 177 to 235 s, across small rule changes. Use them to catch broken builds. How hard it feels needs people.
