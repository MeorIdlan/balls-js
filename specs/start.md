# Ball Battle — Start Here

## What This Game Is

A 2D browser-based arena fighting game where two balls fight until one is destroyed. Each ball has a distinct weapon, passive behavior, and a special ability. The core conceit: **balls do not control their own movement.** They are given a random initial velocity at spawn and are then entirely subject to physics — gravity, ball-to-ball collision, and arena boundary bouncing. The only decisions a ball (or its AI) ever makes are **when and where to use its ability.**

This creates a game where strategy is purely about ability timing, and positioning is emergent from physics rather than intent.

---

## Related Documents

- **[dqn.md](./dqn.md)** — Full AI architecture, DQN design, training pipeline, reward shaping, and opponent modeling. Read this before writing any AI code.
- **[starter_balls.md](./starter_balls.md)** — Design specs for the three launch balls: Sword, Shield, and Dagger. Read this before implementing any ball entity.

---

## Arena & Physics

- 2D fully enclosed arena (bounded rectangle or circle — TBD)
- Two balls spawn at opposite ends with randomised initial velocity vectors
- Physics engine manages: gravity, ball-to-ball elastic collision, arena boundary bounce, restitution
- Balls **never** receive movement input from any controller — all movement is physics output only
- Physics library: **Matter.js**

---

## Tech Stack

| Layer        | Choice                                  | Notes                                                                                               |
| ------------ | --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Language     | TypeScript                              | Required — types keep ball configs, state vectors, and ability logic maintainable as the game grows |
| Build tool   | Vite                                    | Fast hot reload, native TS, minimal config                                                          |
| Renderer     | Pixi.js                                 | WebGL 2D, shader filter system, particle emitter ready for future VFX                               |
| Physics      | Matter.js                               | Collision, restitution, velocity, boundary constraints                                              |
| AI           | TensorFlow.js (`@tensorflow/tfjs`)      | In-browser DQN inference and headless training, GPU-accelerated via WebGL                           |
| SFX          | Howler.js                               | Cross-browser audio, spatial sound, audio sprites                                                   |
| VFX (future) | `@pixi/particle-emitter` + GLSL filters | Native to Pixi.js — no additional integration needed                                                |

**Initialisation order matters:** Pixi.js and TF.js both use WebGL. Always initialise Pixi.js first so it claims the primary rendering context. TF.js will use a secondary WebGL context for GPU compute.

---

## Controller Abstraction

This is the most critical architectural constraint. **All input — human or AI — must flow through a controller interface.** The ball entity never knows whether it is being controlled by a keyboard or a DQN agent.

```ts
interface BallController {
  // Called every game tick. Returns the action index the controller has chosen.
  // Action space size varies per ball type — see dqn.md and starter_balls.md.
  getAction(state: StateVector): Action;
}
```

Implementations:

- `DQNController` — runs inference on a loaded TF.js model, returns argmax action
- `ScriptedController` — hardcoded behavior for early training opponents and as the
  live-game AI fallback before/without trained weights

The live game is **AI vs. AI**: every ball is driven by a `DQNController` (with a
`ScriptedController` fallback). There is no human-controlled ball.

This abstraction must be in place before any input handling is written. Do not wire keyboard input directly to ball logic.

---

## Ball Entity

Each ball has:

- **Physics body** (Matter.js) — position, velocity, mass, restitution
- **Health** — takes damage from opponent abilities and passive weapon contact
- **Weapon** — held item that faces the direction of current velocity at all times (automatic, not controller-driven)
- **Ability state** — cooldown timer, bonus stat accumulators, any active special mode flags
- **Controller** — a `BallController` instance (human or AI)
- **BallConfig** — defines the ball type, action space size, base stats, and ability parameters

Bonus stats (bonus damage, bonus bleed, bonus damage reduction) are stored on the ball entity. They persist for the entire match and reset on match end. They are **not** stored on the AI agent.

---

## Game Loop

```
each tick:
  1. Physics step (Matter.js advances simulation)
  2. For each ball:
     a. Encode current game state → StateVector (see dqn.md)
     b. Controller.getAction(stateVector) → action index
     c. Execute action (fire ability, set shield angle, etc.)
     d. Resolve passive weapon contact (sword/dagger orbit hits)
     e. Tick active bleed instances
  3. Check win condition (one ball health ≤ 0)
  4. Renderer step (Pixi.js draws frame)
```

Training runs the same loop but skips step 4 entirely (headless — no renderer). See dqn.md for the training pipeline.

---

## File Structure

```
src/
  game/
    Arena.ts              — arena bounds, wall collision setup
    Ball.ts               — ball entity: health, weapon, ability state, bonus stats
    BallConfig.ts         — per-ball-type configuration (stats, action space size, ability params)
    Ability.ts            — ability definitions, cooldown logic, hit resolution
    BleedInstance.ts      — individual bleed stack: damage/tick, remaining duration
    Physics.ts            — Matter.js world setup and tick wrapper
  ai/
    DQNAgent.ts           — online + target network, replay buffer, training step
    ReplayBuffer.ts       — experience storage (state, action, reward, nextState, done)
    StateEncoder.ts       — game state → normalised StateVector (18+ values)
    ActionDecoder.ts      — action index → ability call or shield angle
    ActionMask.ts         — per-ball, per-mode action masking logic
  controllers/
    BallController.ts     — interface
    DQNController.ts      — TF.js model inference → action index
    ScriptedController.ts — deterministic behavior for training opponents / AI fallback
  renderer/
    Renderer.ts           — Pixi.js app setup
    BallView.ts           — ball sprite, weapon sprite, VFX hooks
    ArenaView.ts          — background, walls, boundary rendering
    BleedView.ts          — bleed stack visual indicator (future VFX hook)
  train/
    headless.ts           — training entry point: no renderer, runs as fast as possible
    selfPlay.ts           — self-play training loop (same ball type vs itself)
    crossPlay.ts          — cross-play training loop (all ball type matchups)
  main.ts                 — live game entry point
```

---

## General Implementation Rules

- Test Driven Development must be enforced, RED-GREEN-REFACTOR
- Ball movement is **never** a controller output — physics only, always
- The `BallController` interface must exist before any other input code is written
- All numeric state values passed to the AI must be **normalised** (0..1 or -1..1) — see dqn.md
- Bonus stat accumulators live on `Ball`, not on `DQNAgent`
- Bleed instances are stored as a list on the **target ball** (the one suffering the bleed), not the attacker
- All tunable numeric values (base damage, cooldowns, durations, DQN hyperparameters) must live in **config constants**, never hardcoded inline
- Train headless, deploy weights — never run DQN training during live gameplay
