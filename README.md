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
# Self-play (Stage 1): a ball type vs. a copy of itself.
npm run train -- sword 2000      # ball type, episodes
npm run train -- all 2000        # train sword, shield and dagger in turn

# Cross-play (Stage 2): every matchup, starting from Stage 1 weights.
npm run train -- cross 2000      # episodes per matchup
```

`npm run train` invokes [`src/train/cli.ts`](./src/train/cli.ts) via `vite-node`,
which dispatches to self-play or cross-play. Weights are saved to
`weights/<type>-agent-v{1,2}/` and also copied to `public/weights/` so the live
game can fetch them without a rebuild.

After each training run a `metadata.json` sidecar is written alongside the
weights containing `{ trained, episodes, steps, finalEpsilon, stage, type }`.
The Training Details panel in the UI reads this file.

The training pipeline (see [`specs/dqn.md`](./specs/dqn.md)):

- **Stage 1 — Self-play:** [`src/train/selfPlay.ts`](./src/train/selfPlay.ts) —
  build ability competency vs. a mirror.
- **Stage 2 — Cross-play:** [`src/train/crossPlay.ts`](./src/train/crossPlay.ts)
  — load Stage 1 weights, then train every matchup
  (Sword/Shield/Dagger combinations) to learn matchup-specific timing.
- The shared loop lives in [`src/train/headless.ts`](./src/train/headless.ts).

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
    headless.ts         — headless training loop (no renderer)
    selfPlay.ts         — Stage 1 (self-play)
    crossPlay.ts        — Stage 2 (cross-play)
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

| Script               | Description                             |
| -------------------- | --------------------------------------- |
| `npm run dev`        | Start the Vite dev server (live game)   |
| `npm run build`      | Typecheck + production build to `dist/` |
| `npm run preview`    | Serve the production build              |
| `npm test`           | Run the Vitest suite once               |
| `npm run test:watch` | Run Vitest in watch mode                |
| `npm run typecheck`  | `tsc --noEmit` type checking            |
| `npm run train`      | Headless self-play training (see above) |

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
