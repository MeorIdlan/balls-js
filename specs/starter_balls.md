# Ball Battle — Starter Balls

> Referenced by [start.md](./start.md). Read start.md and dqn.md before implementing any ball.

---

## General Rules

- **Bonus stats persist for the entire match** unless explicitly stated otherwise per ball
- **Bonus scaling is uncapped** unless explicitly stated otherwise per ball
- All balls hold their equipped item(s) facing the **direction of current velocity** at all times — this is automatic and never a controller output
- **Base damage** is the flat damage value of an attack before bonuses
- **Bonus damage** is a persistent accumulator added on top of base damage for all relevant attacks
- Abilities have cooldowns. Firing on cooldown is a no-op. The AI should be penalised for this in reward shaping (see dqn.md)

---

## 1. Sword

### Concept

A ball that holds a sword pointing in its direction of travel. Its passive is constant — the sword always faces where it's going, so a charging trajectory is also an attacking one. Its ability is a committed multi-hit combo that snowballs bonus damage per hit landed.

### Passive — Sword Contact

The sword has a hitbox. If the sword hitbox contacts the opponent ball during normal physics movement, it deals passive sword damage. This is not an ability — it fires automatically on contact.

### Stats

| Stat                                  | Value             |
| ------------------------------------- | ----------------- |
| Base passive contact damage           | TBD               |
| Base combo hit damage (per arc swing) | TBD               |
| Base thrust damage                    | TBD               |
| Bonus damage per successful combo hit | TBD               |
| Number of arc swings in combo         | TBD (suggest 2–3) |
| Combo cooldown                        | TBD               |

Bonus damage is a single persistent accumulator. It is added to **all** Sword damage sources: passive contact, combo arc hits, and the combo thrust.

### Ability — Combo

- Executes a sequence of **wide arc swings** in front of the ball, followed by a **forward thrust**
- **Once initiated, the combo cannot be cancelled or interrupted.** It plays to full completion regardless of what happens during execution
- Each successful hit (arc or thrust) increments the bonus damage accumulator by a fixed amount
- The arc swing hitbox is wide (large angle sweep in front of the ball)
- The thrust hitbox is narrow and forward-facing
- The AI must learn to time combo initiation — it cannot react mid-combo

### Action Space

```
0: do nothing / wait
1: fire combo
2: reserved
3: reserved
```

Total output neurons: 4.

### AI Notes

- Key state signals: `closingSpeed`, `normalisedDistance`, `ability1Cooldown`
- The no-cancel rule is the defining AI challenge — the DQN must learn to commit only when conditions are favorable (high `closingSpeed`, low `normalisedDistance`)
- Reward shaping: reward per combo hit, bonus reward for full combo completion; see dqn.md

---

## 2. Shield

### Concept

A ball that holds a shield facing its direction of travel. The shield passively reduces damage from hits that contact its hitbox. Every successful block makes the shield stronger, approaching (but never reaching) a hard cap via an asymptotic curve. Its special ability briefly decouples the shield from velocity, letting the AI aim it precisely — but at a cost to reduction strength.

### Passive — Directional Block

The shield occupies an arc on the ball's surface, always facing the direction of current velocity. Incoming damage that contacts the shield hitbox is multiplied by `(1 - totalReduction)` before being applied.

### Damage Reduction Scaling

```
totalReduction = 0.80 × (1 - e^(-k × blockCount))
```

Where:

- `blockCount` = number of successful damage reductions this match
- `k` = tuning constant (suggest choosing k so ~50% reduction is reached at 10–15 successful blocks)
- Hard cap: **80% — approached asymptotically, never reached**
- Base reduction (at blockCount = 0) is 0% — the formula starts from zero and climbs. If a non-zero base reduction is desired, add it as a flat offset outside the formula: `totalReduction = baseReduction + (0.80 - baseReduction) × (1 - e^(-k × blockCount))`

Bonus reduction is implicit in the formula via `blockCount`. There is no separate bonus accumulator — the curve is the scaling mechanism.

### Stats

| Stat                                                    | Value                                   |
| ------------------------------------------------------- | --------------------------------------- |
| Base damage reduction (at 0 blocks)                     | TBD%                                    |
| Asymptotic cap                                          | 80%                                     |
| Scaling constant k                                      | TBD                                     |
| Special ability duration                                | TBD seconds                             |
| Special ability damage reduction (flat, during special) | TBD% (lower than passive current value) |
| Shield arc width (passive)                              | TBD degrees                             |
| Shield arc width (during special)                       | TBD degrees (larger than passive)       |
| Special cooldown                                        | TBD                                     |

### Ability — Shield Control

- The ball enters **manual shield placement mode** for a fixed duration
- During this mode:
  - Shield **decouples** from velocity direction — no longer auto-faces movement
  - The AI selects a **relative angle (discretised to 8 buckets)** that sets where the shield midpoint points, relative to the ball's center
  - Shield hitbox **enlarges** (wider arc coverage)
  - Damage reduction drops to a fixed lower value (trades reduction strength for coverage and precision control)
- After duration expires: shield re-couples to velocity, arc returns to normal width, reduction resumes from its current asymptotic value
- `blockCount` continues to accumulate during the special — successful blocks while in special mode still increment the curve

### Action Space

Single network with action masking. Total output neurons: 10.

```
Normal mode (opponentIsInSpecial = 0 for self, isInShieldSpecial = 0):
  0: do nothing / wait
  1: activate shield special
  2–9: MASKED

Special mode (isInShieldSpecial = 1):
  0–1: MASKED
  2: aim shield at 0°
  3: aim shield at 45°
  4: aim shield at 90°
  5: aim shield at 135°
  6: aim shield at 180°
  7: aim shield at 225°
  8: aim shield at 270°
  9: aim shield at 315°
```

Angles are relative to the ball's center. 0° = right, increasing counter-clockwise (or define a convention and document it). The AI picks an angle each tick during the special — it can change the shield direction tick-by-tick within the duration window.

Add `isInShieldSpecial` (0 or 1) to the state vector when encoding Shield ball state. This is a self-flag, not the opponent observable (`opponentIsInSpecial` in the shared state vector covers the opponent case).

### AI Notes

- Key state signals: `angleToOpponent`, `opponentNormX`, `opponentNormY`, `normalisedDistance`, `isInShieldSpecial`
- The AI has two distinct behavioral modes to master: passive (let physics handle facing) and active (rotate shield toward threat)
- Reward shaping: reward per damage reduction event scaled by amount absorbed; see dqn.md
- The asymptotic scaling means early-match blocking is especially valuable — the AI should learn to seek hits on its shield face, not dodge

---

## 3. Dagger

### Concept

A ball with two daggers orbiting it at all times. The orbit is passive and continuous — since the ball's physics trajectory is unpredictable, the orbiting daggers sweep erratic paths and are a constant ambient threat. Every dagger hit (orbit or thrown) applies a bleed instance and increments the bonus bleed accumulator. Bleed stacks multiply, making piled-on hits increasingly deadly over time.

### Passive — Orbiting Daggers

Two daggers orbit the ball continuously at a fixed radius and rotation speed. Any contact with the opponent ball applies:

- Base dagger damage + bonus damage (instant)
- A new bleed instance (damage over time)

The orbit is always active. The AI does not control orbit behavior.

### Bleed Mechanic

- Bleed **stacks** — each dagger hit (orbit or thrown) creates a **new independent bleed instance** on the target
- Each instance ticks at its own damage-per-tick for its own duration, then expires
- Multiple simultaneous instances deal damage simultaneously each tick — they multiply the effective DoT output
- **Bonus bleed damage** increments every time any dagger hits. This bonus applies to **all future bleed instances** spawned after the increment
- Existing active bleed instances are **not** retroactively updated — only new instances receive the updated bonus
- No cap on stacked bleed instances or bonus bleed damage
- Bleed instances are stored as a list on the **target ball entity**, not the attacker

### Stats

| Stat                                       | Value                                              |
| ------------------------------------------ | -------------------------------------------------- |
| Base dagger contact damage (per orbit hit) | TBD                                                |
| Base bleed damage per tick (per instance)  | TBD                                                |
| Bonus bleed damage per hit (accumulator)   | TBD — added to base bleed for all future instances |
| Bleed tick rate                            | TBD (suggest every 0.5s)                           |
| Bleed duration per instance                | TBD seconds                                        |
| Orbit radius                               | TBD                                                |
| Orbit rotation speed                       | TBD                                                |
| Number of daggers thrown per ability use   | TBD (suggest 4–6)                                  |
| Thrown dagger arc width                    | TBD degrees (suggest 90°)                          |
| Thrown dagger base damage                  | TBD                                                |
| Ability cooldown                           | TBD                                                |

### Ability — Dagger Throw

- The AI selects a **target arc center angle** (discretised to 8 buckets, 0°–315° in 45° steps)
- A fixed number of daggers spawn and fire outward, randomly distributed within the arc width centered on the chosen angle
- The AI controls **where the arc is aimed** — the individual dagger positions within the arc are randomised each use
- Each thrown dagger travels in a straight line until it hits the **first obstacle**: opponent ball, arena wall, or other collidable entity
  - Hit opponent: deals thrown dagger base damage, applies bleed, increments bonus bleed accumulator
  - Hit wall: dagger disappears, no damage, no bleed
- Daggers that reach the arena boundary without hitting anything disappear

### Action Space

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

Total output neurons: 9. No masking needed. Firing on cooldown is a no-op — penalise in reward shaping.

### AI Notes

- Key state signals: `angleToOpponent`, `opponentNormX`, `opponentNormY`, `normalisedDistance`, `closingSpeed`
- Include active bleed stack count on the opponent as an additional state signal — this helps the AI learn to press the advantage when bleed is already stacking
- The passive orbit makes this ball threatening even when the AI does nothing — reward shaping must still credit orbit hits to incentivise the AI to learn when _not_ throwing is also a valid strategy
- Reward shaping: reward per bleed tick dealt (scaled by damage), reward scaling with active stack count, per dagger hit; see dqn.md

---

## Shared Implementation Notes

- All angle discretisations use **8 buckets** at 45° increments for DQN compatibility
- Action space sizes: Sword (4), Shield (10, masked), Dagger (9) — configure via `BallConfig.actionSpaceSize`
- Bonus stat accumulators (`bonusDamage`, `bonusBleedDamage`) live on `Ball.ts`, reset on match end
- Bleed instances live as a list on the target `Ball` entity — tick and expire them in the game loop
- Shield's `blockCount` lives on `Ball.ts`, drives the asymptotic reduction formula on every damage resolution
- All TBD numeric values should be defined as named constants in `BallConfig.ts` — never hardcoded inline
