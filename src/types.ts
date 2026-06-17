/**
 * Shared types for Ball Battle.
 *
 * The StateVector shape is FIXED at 18 values and must never change after the
 * first training run (see specs/dqn.md). All values are normalised.
 */

export type BallType = "sword" | "shield" | "dagger";

export type DummyMode = "static" | "circle" | "free";

/** A chosen action index. The valid range depends on the ball's action space. */
export type Action = number;

/**
 * Fixed 18-value normalised state vector (see specs/dqn.md).
 * Tuple type enforces the shape at compile time.
 */
export type StateVector = [
  // --- self (8) ---
  number, // 0  normalisedX                 0..1
  number, // 1  normalisedY                 0..1
  number, // 2  normalisedVelocityX        -1..1
  number, // 3  normalisedVelocityY        -1..1
  number, // 4  normalisedHealth            0..1
  number, // 5  ability1Cooldown            0..1
  number, // 6  selfComboLock               0 or 1
  number, // 7  ability3Cooldown            0..1
  // --- opponent (8) ---
  number, // 8  opponentNormX               0..1
  number, // 9  opponentNormY               0..1
  number, // 10 opponentNormVelocityX      -1..1
  number, // 11 opponentNormVelocityY      -1..1
  number, // 12 opponentHealth              0..1
  number, // 13 opponentAbility1Cooldown    0..1
  number, // 14 opponentComboLock           0 or 1
  number, // 15 opponentIsInSpecial         0 or 1
  // --- derived (2) ---
  number, // 16 normalisedDistance          0..1
  number, // 17 closingSpeed               -1..1
];

export const STATE_VECTOR_SIZE = 18;

/** Number of valid actions for each ball type's DQN output layer. */
export interface ActionSpaceConfig {
  /** Total output neurons of the DQN. */
  readonly size: number;
}
