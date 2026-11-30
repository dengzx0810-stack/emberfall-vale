[![make.fun · best-survival-game-20261130-2200](https://make.fun/badge/best-survival-game-20261130-2200.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![rank](https://make.fun/badge/best-survival-game-20261130-2200/dengzx0810-stack/emberfall-vale/rank.svg)](https://make.fun/bounty/best-survival-game-20261130-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)
[![reward](https://make.fun/badge/best-survival-game-20261130-2200/dengzx0810-stack/emberfall-vale/reward.svg)](https://make.fun/bounty/best-survival-game-20261130-2200?utm_source=github&utm_medium=readme&utm_campaign=best-survival-game-20261130-2200)

# Emberfall Vale

**Emberfall Vale** is an offline 2D top-down wilderness survival game built with vanilla HTML5 Canvas, ES modules, and WebAudio (zero external libraries or network requests).

## Gameplay

- **Explore & Gather**: Roam a seeded 64×48 tile valley with forests, boulders, wildberry bushes, dirt clearings, and a lily-pad pond. Move with `WASD` / Arrow keys, hold `Shift` to sprint, aim with the mouse, and Click (or press `E`) to chop trees, mine stone, forage berries, and fight.
- **Survive**: Monitor **Health**, **Hunger**, and **Stamina**. Press `F` (or click the Berries slot) to eat wildberries. Stand near a lit Campfire with Hunger above half to slowly regenerate Health.
- **Craft & Build (`1`–`4`)**:
  - `1` **Stone Axe** (3 Wood, 2 Stone) — 2× gathering speed and higher combat damage.
  - `2` **Campfire** (5 Wood, 3 Stone) — pierces night darkness, heals nearby, and keeps Gloomhounds at bay.
  - `3` **Wooden Wall** (2 Wood) — timber barrier that blocks Gloomhounds.
  - `4` **Torch** (2 Wood, 1 Fiber) — carried flame for night exploration.
  - Toggle the craft panel with `B`; cancel placement with Right-Click or `Esc`; pause with `P` or `Esc`.
- **Day/Night Cycle & Threat**: Daytime brings peaceful woodland rabbits. At night, **Gloomhounds** prowl out of the dark from the edges of the vale. Survive across days and gather resources to build your score.

## Running Locally

### Play in a browser

Serve `game/` with any static HTTP server:

```bash
python3 -m http.server 8080 --directory game
```

Then open `http://localhost:8080/` in desktop Chrome. Optional deterministic preview scenes are available via `?shot=night`, `?shot=day`, `?shot=dusk`, or `?shot=title` (with optional `&seed=4217`).

### Build the competition dossier

```bash
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` into `out/` and writes a deterministic `out/dossier.json` using `vendor/makefun-game.ts`.
