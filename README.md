# EMPTYHELL

Browser-first 3D virtual world for the ESCIE universe — a grounded
Montréal winter slice around Parc-Extension, built with Three.js and Vite.
No CDN at runtime; the game runs from a static build.

**Live:** https://esciemusic.github.io/emptyhell/

## Visual language

Same concept as the EVERYBODY animated series: black, concrete gray, blue,
purple, amber. Grounded Montréal government-housing streets, graphic-novel
grade, not glossy. See `VISUAL-DIRECTION.md`.

**Reality first. ESCIE second. Distortion last.**

## What is playable now

LOAD → SPAWN → MOVE → LOOK → OBSERVE → PAUSE/MAP

- Third-person movement and camera with collision, desktop pointer lock
  and mobile touch controls (stick, look, observe, map, pause).
- A verified Parc-Extension slice: municipal road centrelines, the
  Parc du Centenaire polygon, 128 source buildings, and the railway layer.
  Decorative detail never alters verified footprints or colliders.
- A living world clock (first visit starts 08:00), day/night lighting,
  winter snow, street lights, and a routine NPC with bounded awareness.
- A signal progression chain — discovery signals, route, transmission,
  encounter, fragment, trail, restored power, powered access, chamber,
  descent, the lower signal, then through the gate into the building:
  stairwell, meter-room breaker, rooftop door — persisted in
  `localStorage`, so progress survives reloads. An always-visible
  objective HUD names the current beat; the pause screen reports the
  current stage.
- A procedural Montréal-winter soundscape (wind, snow hush, city hum,
  traffic, far train, footsteps, UI tones) synthesized with WebAudio —
  no audio files. Starts on first input; mute/volume in pause, persisted.
- Map overlay of the active slice, interaction panels, and pause that
  freezes world simulation (clock, snow, NPC, movement).
- Procedural surface textures (brick, concrete, asphalt, snow) generated
  at boot — no texture downloads. Render quality is guarded by a
  total-pixel budget so phones stay sharp without melting.

The geometry beyond the verified slice is intentionally provisional. This
is **not yet a verified reconstruction of all of Parc-Extension**; real
map/terrain/street data must be verified before production world-building.

## Controls

| Input | Action |
|---|---|
| WASD | Move |
| Mouse | Look (click the game to pointer-lock) |
| E | Observe / interact |
| M | Map |
| N | Sound on/off |
| Escape | Pause / close modal |
| Touch stick + drag | Move / look on mobile |
| OBS · M · Ⅱ | Observe · map · pause on mobile |

## Development

```sh
npm ci
npm run dev          # Vite dev server
npm run test:unit    # Node unit tests (tests/unit/)
npm run build        # production build to dist/
npm run test:browser # Playwright smoke tests (dev server on 4173)
npm test             # unit + build + browser
```

Three.js is a pinned dependency (`three` in `package.json`) bundled by
Vite. GitHub Actions builds and tests pushes and pull requests to `main`;
GitHub Pages deploys `main` via `.github/workflows/pages.yml`.

## Layout

- `src/main.js` — world construction, progression, input, render loop
- `src/audio/` — procedural WebAudio soundscape (no audio assets)
- `src/player/` — movement, camera, interaction, input capabilities, trace
- `src/world/` — clock, lighting, routine, perception, knowledge,
  missions/objective chain, performance budget, aesthetic palette,
  surfaces, procedural textures, frame-state (pause/modal freeze,
  colliders, DOM-write caching)
- `src/contracts/` — global identity contract
- `data/` — verified geometry inputs
- `tests/unit/` — Node tests; `tests/smoke.spec.js` — Playwright smoke

## Development rule

Do not scale the world until a small vertical slice looks and feels correct.
