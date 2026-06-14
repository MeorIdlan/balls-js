# Ball Battle

A 2D browser-based arena fighting game where two balls fight until one is
destroyed. The twist: **balls never control their own movement.** They receive a
random initial velocity at spawn and are then entirely subject to physics —
gravity, ball-to-ball collision, and arena boundary bouncing. The only decision a
ball (or its AI) ever makes is **when and where to use its ability.**

Strategy is purely about ability timing; positioning is emergent from physics.

See [`specs/`](./specs) for the full design: [`start.md`](./specs/start.md)
(game + architecture), [`dqn.md`](./specs/dqn.md) (AI), and
[`starter_balls.md`](./specs/starter_balls.md) (the Sword, Shield, and Dagger).

---

## Tech stack

| Layer      | Choice                             |
| ---------- | ---------------------------------- |
| Language   | TypeScript                         |
| Build tool | Vite                               |
| Renderer   | Pixi.js (WebGL)                    |
| Physics    | Matter.js                          |
| AI         | TensorFlow.js (`@tensorflow/tfjs`) |
| Audio      | Howler.js                          |
| Tests      | Vitest                             |

> **Init order matters:** Pixi.js is initialised **first** so it claims the
> primary WebGL context. TF.js uses a secondary context for GPU compute.

---

## Prerequisites

- **Node.js ≥ 18** (developed and verified on Node 24)
- **npm ≥ 9**

Check your versions:

```bash
node --version
npm --version
```

---

## Install

```bash
npm install
```

This installs both runtime deps (Pixi, Matter, TF.js, Howler) and dev tooling
(Vite, Vitest, TypeScript).

---

## Run the live game (dev server)

```bash
npm run dev
```

Vite prints a local URL (default <http://localhost:5173>). Open it in a
WebGL-capable browser.

The UI is a single responsive screen:

- **Left panel** — select a ball type for each slot (Sword / Shield / Dagger,
  duplicates allowed), then click **Start Match**. Click **Stop Match** to clear
  the arena at any time. Expand **Training Details** to inspect the architecture,
  hyperparameters, and training metadata for each ball's loaded weights.
- **Centre** — the arena. The Pixi canvas scales uniformly to fill the available
  space at any window size. Weapon hitboxes are rendered for each ball type:
  sword arc/thrust flash on combo fire, dagger orbit rectangles and a thrown-fan
  flash. When a match ends, a winner banner is shown and the arena clears
  automatically after 5 seconds.
- **Right panel** — live stats for both balls (health bar, position, velocity,
  ability cooldown, type-specific bonuses like sword combo damage or dagger bleed
  DPS, and active debuff/buff tags). Populated once a match starts.

Both balls are driven by their AI (a trained `DQNController`, falling back to
a scripted AI if weights are unavailable). Balls never control their own movement
— movement is always physics-driven; the AI only decides ability timing.

---

## Build for production

```bash
npm run build      # tsc typecheck + vite build → dist/
npm run preview    # serve the built dist/ locally
```

---

## Run the tests

The game logic is built test-first (TDD, RED-GREEN-REFACTOR).

```bash
npm test           # run the full Vitest suite once
npm run test:watch # watch mode
npm run typecheck  # tsc --noEmit (no tests, types only)
```

Run a single test file:

```bash
npx vitest run tests/Match.test.ts
```

---

## Train the DQN agents (headless)

Training runs the **same game loop with no renderer**, as fast as the CPU
allows. **Training only ever happens headless — the live game never trains.**

```bash
# Full pipeline (recommended): self-play → cross-play → self-play fine-tune.
npm run train:full               # 2000 episodes per stage, all ball types
npm run train:full -- 1000       # 1000 episodes per stage
npm run train:full -- 2000 500   # 2000 self-play episodes, 500 cross-play per matchup

# Train a single ball type through the full pipeline.
# Stage 1: sword vs sword  →  Stage 2: sword vs others  →  Stage 3: sword vs sword
npm run train:full -- --ball sword
npm run train:full -- 2000 1000 --ball sword   # with custom episode counts

# Self-play (Stage 1) only: a ball type vs. a copy of itself.
npm run train -- sword 2000      # ball type, episodes
npm run train -- all 2000        # train sword, shield and dagger in turn

# Cross-play (Stage 2) only: every matchup, starting from Stage 1 weights.
npm run train -- cross 2000      # episodes per matchup
```

`npm run train:full` runs the complete three-stage pipeline via
[`src/train/fullPipeline.ts`](./src/train/fullPipeline.ts):

| Stage | Script | Output |
|---|---|---|
| 1 — Self-play | `selfPlay.ts` | `weights/<type>-agent-v1` |
| 2 — Cross-play | `crossPlay.ts` | `weights/<type>-agent-v2` |
| 3 — Fine-tune | `selfPlay.ts` (warm-start from v2) | `weights/<type>-agent-v3` |

`npm run train` invokes [`src/train/cli.ts`](./src/train/cli.ts) for running
stages individually. Weights are saved to `weights/<type>-agent-v{1,2,3}/` and
also copied to `public/weights/` so the live game can fetch them without a rebuild.

After each training run a `metadata.json` sidecar is written alongside the
weights containing `{ trained, episodes, steps, finalEpsilon, stage, type }`.
The Training Details panel in the UI reads this file.

**Crash recovery:** cross-play checkpoints all agents after every matchup and
writes `weights/crossplay-v2-progress.json` tracking how many matchups have
completed. If the process is killed mid-run, restart `npm run train:full` (or
`train:full -- --ball <type>`) — it loads the v2 checkpoint weights and skips
already-finished matchups automatically. Only the in-progress matchup is replayed
from episode 0. The progress file is deleted when all matchups finish cleanly.

**Training logs** are written to `./logs/<tag>-<timestamp>.log` and survive a
WSL session disconnect. Check the log file to see exactly which episode and
matchup was running when a crash occurred.

The shared loop lives in [`src/train/headless.ts`](./src/train/headless.ts).

### Wipe trained weights

```bash
npm run wipe-weights               # wipe all ball types
npm run wipe-weights -- --ball sword   # wipe a single type
```

Removes matching directories from both `weights/` and `public/weights/` (v1 and
v2 stages). Use before a full retrain to start from scratch.

### Using trained weights in the live game

Weights in `public/weights/<type>-agent-v2/` are loaded automatically at match
start via `DQNController`. To reference a specific path manually:

```ts
import { DQNController } from "./controllers/DQNController";
import { getBallConfig } from "./config/BallConfig";

const ai = await DQNController.load(
  getBallConfig("dagger"),
  "/weights/dagger-agent-v2/model.json",
);
```

> For much faster CPU training, optionally install
> [`@tensorflow/tfjs-node`](https://github.com/tensorflow/tfjs-node). The code
> runs without it (pure `@tensorflow/tfjs`), just slower.

---

## Project structure

```
src/
  config/
    BallConfig.ts       — all tunable constants, action-space sizes, DQN hyperparams
  game/
    Arena.ts            — arena walls + spawn points
    Physics.ts          — Matter.js world wrapper, body↔entity sync
    Ball.ts             — health, bonus stats, blockCount, bleed list, shield curve
    BleedInstance.ts    — one independent bleed stack (tick/expire)
    Ability.ts          — facing/arc geometry, cooldown gating, shield-reduced damage
    Match.ts            — the per-tick game loop (execute → passives → bleeds → win)
    Reward.ts           — dense per-ball + shared terminal reward shaping
  ai/
    DQNAgent.ts         — online + target networks, replay training, save/load
    ReplayBuffer.ts     — circular experience buffer
    StateEncoder.ts     — game state → fixed 18-value normalised vector
    ActionMask.ts       — per-ball, per-mode action masking
    ActionDecoder.ts    — action index → ability / aim angle
  controllers/
    BallController.ts   — the single input interface (never outputs movement)
    DQNController.ts    — trained TF.js model inference (no training)
    ScriptedController.ts — deterministic proximity-based opponent / AI fallback
  renderer/
    Renderer.ts         — Pixi.js app; resize() scales the stage to any container
    ArenaView.ts        — arena floor + wall rendering
    BallView.ts         — ball sprite + weapon hitbox overlays (sword arc, dagger orbit/throw)
    BleedView.ts        — bleed particle/indicator rendering
  train/
    cli.ts              — `npm run train` entry (dispatches self/cross-play)
    fullPipeline.ts     — `npm run train:full` entry (self-play → cross-play → fine-tune)
    headless.ts         — headless training loop (no renderer)
    selfPlay.ts         — Stage 1 + Stage 3 (self-play, supports warm-start loadDir)
    crossPlay.ts        — Stage 2 (cross-play, checkpoints after each matchup)
    logger.ts           — timestamped logger: console + ./logs/<tag>-<ts>.log
    nodeFileIO.ts       — dependency-free fs save/load for TF.js weights + metadata
    epsilon.ts          — epsilon-greedy decay schedule
    wipeWeights.ts      — `npm run wipe-weights` script
  app/
    Game.ts             — live-game state machine (setup → loading → running → setup)
    aiControllerFactory.ts — builds AI controllers (DQN with scripted fallback)
  main.ts               — browser entry point: responsive layout, stats panel, winner banner
tests/                  — Vitest suites (one per module)
specs/                  — design documents
public/
  weights/              — built-in pre-trained weights served statically
```

---

## Architecture rules (enforced)

- Ball movement is **never** a controller output — physics only, always.
- All input (human or AI) flows through the `BallController` interface.
- The state vector is a **fixed 18-value** normalised tuple — never reshape it.
- Bonus accumulators, `blockCount`, and bleed lists live on `Ball`, not the agent.
- All tunable numbers live in `config/BallConfig.ts` — nothing hardcoded inline.
- Train headless, deploy weights — never train during live gameplay.

---

## Scripts reference

| Script                     | Description                                          |
| -------------------------- | ---------------------------------------------------- |
| `npm run dev`              | Start the Vite dev server (live game)                |
| `npm run build`            | Typecheck + production build to `dist/`              |
| `npm run preview`          | Serve the production build                           |
| `npm test`                 | Run the Vitest suite once                            |
| `npm run test:watch`       | Run Vitest in watch mode                             |
| `npm run typecheck`        | `tsc --noEmit` type checking                         |
| `npm run train:full`       | Full pipeline: self-play → cross-play → fine-tune    |
| `npm run train`            | Run a single training stage (see above)              |
| `npm run wipe-weights`     | Delete trained weights to start from scratch         |

---

## Current status

The game is **scaffolded and fully test-covered** (all suites green, typecheck
clean, production build succeeds, headless training verified end-to-end).

Known simplifications and not-yet-built pieces are tracked inline in the code and
the specs — notably: the Sword combo currently resolves on the firing tick
(rather than as a multi-tick non-cancellable animation), thrown Daggers use an
instantaneous raycast approximation (no in-flight projectile entities or
wall-blocking), and the renderer uses primitive shapes with VFX/audio hooks still
to be wired.
