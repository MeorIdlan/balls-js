# Ball Battle — DQN Architecture

> Referenced by [start.md](./start.md). Read start.md first for game context.

---

## Overview

Each ball type has its own **independent DQN agent** with an architecture tailored to its action space. There is no shared network across ball types. The AI's sole responsibility is **ability timing** — movement is physics-driven and never an AI output.

---

## Core Design Decisions

### Per-ball networks, not shared

Each ball type gets a DQN with an output layer sized to its own action space. A `BallConfig` object defines the action space size at instantiation. Networks are not shared, padded, or generalised across ball types.

### Observation-based opponent modeling

The AI is **never told what ball type it is fighting.** It infers opponent behavior from observable signals in the state vector (cooldown timers, shield decoupling, bleed stack count, etc). This keeps the state vector stable as new ball types are added — adding a new ball never requires retraining existing agents.

### Action masking over mode-switching networks

For balls with mode-dependent action spaces (e.g. Shield during its special), one network handles all modes. Invalid actions for the current mode are masked to negative infinity before the argmax, so the AI cannot select them. The state vector includes a mode flag so the network learns to interpret its own action space contextually.

---

## State Vector

18 values, all normalised. Fixed shape — **never change this after first training.**

```ts
type StateVector = [
  // --- self (8 values) ---
  normalisedX, // position x / arena width           → 0..1
  normalisedY, // position y / arena height          → 0..1
  normalisedVelocityX, // velocity x, clamped + normalised   → -1..1
  normalisedVelocityY, // velocity y, clamped + normalised   → -1..1
  normalisedHealth, // current hp / max hp                → 0..1
  ability1Cooldown, // 0 = ready, 1 = just fired          → 0..1
  ability2Cooldown, // reserved for future abilities      → 0..1
  ability3Cooldown, // reserved for future abilities      → 0..1

  // --- opponent (8 values) ---
  opponentNormX, // opponent position x / arena width  → 0..1
  opponentNormY, // opponent position y / arena height → 0..1
  opponentNormVelocityX, // opponent velocity x, normalised    → -1..1
  opponentNormVelocityY, // opponent velocity y, normalised    → -1..1
  opponentHealth, // opponent hp / max hp               → 0..1
  opponentAbility1Cooldown, // observable cooldown                → 0..1
  opponentAbility2Cooldown, // reserved                          → 0..1
  opponentIsInSpecial, // 1 if opponent special mode active  → 0 or 1

  // --- derived context (2 values) ---
  normalisedDistance, // euclidean dist / arena diagonal    → 0..1
  closingSpeed, // dot(relVelocity, dirToOpponent), normalised → -1..1
  // positive = converging, negative = diverging
];
```

**Normalisation is mandatory.** Raw pixel positions (e.g. 850px) will numerically dominate health values (0..1) and break training. All values entering the network must be in range.

`closingSpeed` is the single most useful feature for ability timing — it tells the AI whether the balls are flying toward or away from each other. Pre-compute it in `StateEncoder.ts`, do not leave it for the network to derive.

`ability2Cooldown`, `ability3Cooldown`, and `opponentAbility2Cooldown` are included now even if unused by current balls, to keep the state vector shape stable for future expansion. Set to 0 when not applicable.

---

## Action Spaces

Each ball has a discrete action space. The DQN output layer size equals the number of valid actions.

### Sword — 4 actions

```
0: do nothing / wait
1: fire combo ability
```

> Sword currently has one ability. Slots 2 and 3 are reserved for future abilities. Implement the output layer as 4 now.

### Shield — 9 actions (masked per mode)

```
Normal mode (isInShieldSpecial = 0):
  0: do nothing / wait
  1: activate shield special
  2–8: MASKED (invalid)

Special mode (isInShieldSpecial = 1):
  0–1: MASKED (invalid)
  2: hold shield at 0°
  3: hold shield at 45°
  4: hold shield at 90°
  5: hold shield at 135°
  6: hold shield at 180°
  7: hold shield at 225°
  8: hold shield at 270°
  9: hold shield at 315°
```

Total output neurons: 10. Masking is applied in `ActionMask.ts` before argmax.

### Dagger — 9 actions

```
0: do nothing / wait
1: throw arc at 0°
2: throw arc at 45°
3: throw arc at 90°
4: throw arc at 135°
5: throw arc at 180°
6: throw arc at 225°
7: throw arc at 270°
8: throw arc at 315°
```

Total output neurons: 9. No masking needed — all actions valid at all times (throwing on cooldown is a no-op, not an illegal action, but should be penalised in reward shaping).

---

## Network Architecture

Each ball type uses the same topology, only the output layer size differs.

```
Input:  18 neurons  (state vector)
Hidden: 128 neurons, ReLU activation
Hidden: 128 neurons, ReLU activation
Output: N neurons   (N = action space size per ball)
        Linear activation (raw Q-values, no softmax)

Loss:      Mean Squared Error on Bellman targets
Optimiser: Adam (learning rate TBD, suggest 0.001 to start)
```

### Online network vs target network

Maintain **two copies** of the network with identical architecture:

- **Online network** — trained every tick (or every N ticks). Used to select actions during training.
- **Target network** — frozen copy of the online network. Used exclusively to compute expected future rewards (the Bellman target). Synced from the online network every **N steps** (suggest N = 500–1000).

Without the target network, the Bellman targets shift every training step, causing the network to chase a moving target. Training diverges. This is non-negotiable.

```ts
// Bellman target (computed using target network, not online network)
const targetQ =
  reward + gamma * max(targetNetwork.predict(nextState)) * (1 - done);
```

`gamma` (discount factor) controls how much the AI values future rewards vs immediate ones. Suggest starting at 0.99 — the fights are short enough that future rewards matter a lot.

---

## Replay Buffer

Stores experience tuples: `(state, action, reward, nextState, done)`

- **Buffer size:** 50,000 experiences (circular — oldest overwritten when full)
- **Minimum fill before training:** 1,000 experiences (random play fills this quickly)
- **Batch size:** 64 experiences sampled randomly per training step
- Random sampling breaks temporal correlation — critical for stable learning

```ts
interface Experience {
  state: StateVector;
  action: number;
  reward: number;
  nextState: StateVector;
  done: boolean; // true if this experience ended the match
}
```

---

## Exploration — Epsilon-Greedy

During training, the agent picks a random action with probability epsilon, otherwise picks argmax Q.

```
epsilon start:  1.0   (fully random — pure exploration)
epsilon end:    0.05  (mostly policy — some residual exploration)
epsilon decay:  linear or exponential over first N training episodes
```

Suggest decaying epsilon over the first 5,000–10,000 episodes. The agent should be mostly exploiting by the time cross-play begins.

Action masking applies even during random exploration — random actions are sampled only from the **valid** action set for the current mode.

---

## Reward Functions

Dense rewards every tick — never sparse (win/loss only). The agent needs a signal every step.

### Shared terminal rewards (all balls)

```
win:  +10.0
loss: -10.0
```

### Sword

```
per combo hit:                +1.5
full combo completion bonus:  +2.0   (all hits landed)
damage taken this tick:       -1.5 × normalised damage
ability fired while clearly out of range: -0.3
```

### Shield

```
damage reduced this tick:     +1.0 × (damageAbsorbed / maxPossibleDamage)
damage taken through shield (unblocked): -1.5 × normalised damage
shield special active but not blocking anything: -0.1 per tick (discourages random special use)
win:  +10.0
loss: -10.0
```

### Dagger

```
per dagger hit (orbit or thrown):  +0.5
per bleed tick dealt to opponent:  +0.3 × (bleedDamage / baseDamage)  — scales with bonus bleed
number of active bleed stacks on opponent (sampled each tick): +0.1 × stackCount
thrown on cooldown (wasted):       -0.3
win:  +10.0
loss: -10.0
```

All reward values are starting points — tune during training. **Shape matters more than exact values.** The goal is that the agent receives a meaningful signal every tick, not just at match end.

---

## Training Pipeline

### Stage 1 — Self-play

Each ball type trains against a copy of itself. This builds competency with its own abilities before introducing matchup complexity.

```
Sword   vs Sword
Shield  vs Shield
Dagger  vs Dagger
```

Run until agents show consistent non-random behavior (they reliably use their ability at meaningful moments rather than randomly). Monitor average episode reward — it should climb and plateau.

### Stage 2 — Cross-play

Each ball type trains against all other ball types in rotation. Matchups:

```
Sword   vs Shield
Sword   vs Dagger
Shield  vs Dagger
Sword   vs Sword   (continued)
Shield  vs Shield  (continued)
Dagger  vs Dagger  (continued)
```

Load the Stage 1 weights as the starting point. Cross-play teaches matchup-specific timing on top of the ability competency already learned.

### Scripted opponent (Stage 0 — optional)

Before self-play, an optional warm-up stage against a `ScriptedController` that fires abilities at fixed intervals or simple proximity thresholds. This fills the replay buffer faster with somewhat meaningful experiences rather than pure random noise.

### Training entry point

`train/headless.ts` — runs the full game loop with no renderer. Matter.js advances the physics simulation as fast as the CPU allows. This is the only place training happens. The live game (`main.ts`) never trains.

```ts
// headless.ts sketch
while (episodeCount < MAX_EPISODES) {
  resetMatch();
  while (!matchOver) {
    physicsStep();
    const stateA = encodeState(ballA, ballB);
    const stateB = encodeState(ballB, ballA);
    const actionA = agentA.selectAction(stateA, epsilon);
    const actionB = agentB.selectAction(stateB, epsilon);
    executeAction(ballA, actionA);
    executeAction(ballB, actionB);
    resolvePassiveHits();
    tickBleeds();
    const rewardA = computeReward(ballA, ballB);
    const rewardB = computeReward(ballB, ballA);
    const nextStateA = encodeState(ballA, ballB);
    const nextStateB = encodeState(ballB, ballA);
    agentA.remember(stateA, actionA, rewardA, nextStateA, matchOver);
    agentB.remember(stateB, actionB, rewardB, nextStateB, matchOver);
    agentA.train();
    agentB.train();
  }
  decayEpsilon();
  episodeCount++;
}
```

### Saving and loading weights

```ts
// Save after training
await model.save("localstorage://sword-agent-v1");
// or to file:
await model.save("file://./weights/sword-agent-v1");

// Load in live game (DQNController)
const model = await tf.loadLayersModel(
  "file://./weights/sword-agent-v1/model.json",
);
```

Versioning matters — name weight files with a version suffix so training runs can be compared.

---

## Implementation Checklist

- [ ] `BallConfig` defines `actionSpaceSize` per ball type
- [ ] `DQNAgent` accepts `BallConfig` and builds networks accordingly
- [ ] Online network and target network both instantiated at agent creation
- [ ] Target network sync implemented (copy weights every N steps)
- [ ] `ReplayBuffer` implemented with circular overwrite at max capacity
- [ ] Minimum buffer fill enforced before first training step
- [ ] `StateEncoder` normalises all 18 values — add unit tests for boundary values
- [ ] `ActionMask` implemented and applied before both argmax and random sampling
- [ ] Epsilon decay implemented and confirmed working (log epsilon each episode)
- [ ] Reward functions implemented per ball in `computeReward()`
- [ ] Headless training loop runs without renderer
- [ ] `model.save()` called periodically during training (checkpoint every 1000 episodes)
- [ ] `DQNController` loads weights and runs inference only (no training in live game)
