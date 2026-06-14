# CLAUDE.md

Guidance for Claude Code when working in this repo.

## What this is

Ball Battle — a 2D browser arena-fighting game (Pixi.js + Matter.js + TF.js DQN
agents) where two balls fight to the death. Balls **never control their own
movement** — they're pure physics objects (gravity, collisions, wall bounces).
The only decision a ball/AI ever makes is **when and where to fire its
ability**; positioning is emergent from physics, not intent.

Full design docs — read the relevant one before touching that area:
[specs/start.md](specs/start.md) (architecture), [specs/dqn.md](specs/dqn.md)
(AI/training pipeline, reward shaping), [specs/starter_balls.md](specs/starter_balls.md)
(Sword/Shield/Dagger mechanics). [README.md](README.md) has the full project
structure map and current-status notes (known simplifications, WIP pieces).

## Commands

| Task | Command |
| --- | --- |
| Dev server | `npm run dev` |
| Run all tests once | `npm test` |
| Watch tests | `npm run test:watch` |
| Single test file | `npx vitest run tests/Match.test.ts` |
| Typecheck only | `npm run typecheck` |
| Build | `npm run build` (tsc + vite build → `dist/`) |
| Train self-play | `npm run train -- sword 2000` (or `shield`/`dagger`/`all`) |
| Train cross-play | `npm run train -- cross 2000` |
| Wipe weights | `npm run wipe-weights [-- --ball sword]` |

## Hard architecture rules — do not violate

These are load-bearing invariants. Breaking them breaks the controller
abstraction or invalidates already-trained weights:

1. **Movement is physics-only.** No controller, ability, or AI code ever sets
   ball velocity/position as a direct "input" — Matter.js owns movement.
   Abilities affect the world via damage/effects/physics impulses, never by
   assigning position/velocity directly.
2. **All input flows through `BallController`**
   ([src/controllers/BallController.ts](src/controllers/BallController.ts)):
   `getAction(state) -> Action`. Never wire keyboard/scripted/DQN logic
   directly into `Ball`/`Match` — go through a controller implementation.
3. **`StateVector` is a fixed 18-value tuple** ([src/types.ts](src/types.ts)).
   Never resize or reorder it — existing trained weights in `weights/` and
   `public/weights/` depend on this exact shape. Changing it invalidates all
   trained models and requires a full retrain; treat as a last resort.
4. **All tunables live in [src/config/BallConfig.ts](src/config/BallConfig.ts)**
   — no magic numbers inline in game/AI/controller/renderer code.
5. **Train headless, deploy weights — never train during live gameplay.**
   Training (`DQNAgent.train`) only happens under `src/train/`; the live
   `DQNController` only does inference.
6. **Pixi.js initialises before TF.js** — both claim a WebGL context (see
   [src/main.ts](src/main.ts)); Pixi must get the primary one first. Don't
   reorder init in the browser entrypoint.

## Code map

- `src/game/` — sim core: `Match` (per-tick loop: execute → passives → bleeds
  → win check), `Ball` (health/bonus stats/blockCount/bleeds), `Ability`
  (facing/arc/cooldown/shield math), `Physics` (Matter.js wrapper),
  `BleedInstance`, `Reward` (dense per-ball + terminal shaping), `Arena`.
- `src/ai/` — `DQNAgent` (online+target nets, replay training, save/load),
  `ReplayBuffer`, `StateEncoder` (game state → 18-value vector), `ActionMask`
  (per-ball/per-mode masking), `ActionDecoder` (action index → ability + aim).
- `src/controllers/` — `BallController` interface, `DQNController` (TF.js
  inference only), `ScriptedController` (deterministic proximity-based
  opponent / live-game fallback when weights are missing).
- `src/renderer/` — Pixi.js views: `Renderer`, `ArenaView`, `BallView`
  (sprite + weapon hitbox overlays), `BleedView`.
- `src/train/` — headless training: `cli.ts` entry (`npm run train`),
  `selfPlay`/`crossPlay` stages, shared `headless.ts` loop, `nodeFileIO`
  (fs save/load for TF.js weights + `metadata.json`), `epsilon` decay.
- `src/app/` — `Game.ts` (live-game state machine: setup → loading → running
  → setup), `aiControllerFactory.ts` (builds DQN-with-scripted-fallback).
- `src/config/BallConfig.ts` — every tunable constant + per-ball params,
  action-space sizes, DQN hyperparameters.

## Testing

TDD (RED-GREEN-REFACTOR) — one Vitest suite per module under `tests/`,
mirroring `src/` (e.g. `src/game/Ball.ts` ↔ `tests/Ball.test.ts`). Even though
`globals: true` is set in [vite.config.ts](vite.config.ts), existing test
files explicitly `import { describe, it, expect } from "vitest"` — match that
style for consistency. Build helpers like `makeBall(type)` locally per file
rather than sharing fixtures across suites (existing convention).

## Weights

`weights/<type>-agent-v{1,2}/` holds trained TF.js models + `metadata.json`
sidecars; they're also copied to `public/weights/` so the live game can load
them without a rebuild. `weights/` is gitignored. Don't hand-edit these —
regenerate via `npm run train` / clear via `npm run wipe-weights`.
