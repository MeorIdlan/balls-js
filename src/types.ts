/**
 * Shared types for Ball Battle.
 *
 * The StateVector shape is FIXED at 20 values. All values are normalised.
 */

export type BallType = "sword" | "shield" | "dagger";

export type DummyMode = "static" | "circle" | "free";

/** A chosen action index. The valid range depends on the ball's action space. */
export type Action = number;

/**
 * Fixed 20-value normalised state vector.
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
  number, // 7  selfIsInShieldSpecial        0 or 1
  // --- opponent (8) ---
  number, // 8  opponentNormX               0..1
  number, // 9  opponentNormY               0..1
  number, // 10 opponentNormVelocityX      -1..1
  number, // 11 opponentNormVelocityY      -1..1
  number, // 12 opponentHealth              0..1
  number, // 13 opponentAbility1Cooldown    0..1
  number, // 14 opponentComboLock           0 or 1
  number, // 15 opponentIsInSpecial         0 or 1
  // --- derived (4) ---
  number, // 16 normalisedDistance          0..1
  number, // 17 closingSpeed               -1..1
  number, // 18 dirX                       -1..1  (unit vector toward opponent, x)
  number, // 19 dirY                       -1..1  (unit vector toward opponent, y)
];

export const STATE_VECTOR_SIZE = 20;

/** Number of valid actions for each ball type's DQN output layer. */
export interface ActionSpaceConfig {
  /** Total output neurons of the DQN. */
  readonly size: number;
}
