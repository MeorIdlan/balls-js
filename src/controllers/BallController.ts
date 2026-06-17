import type { StateVector, Action } from "../types";

/**
 * The single input abstraction for Ball Battle. ALL input — human or AI — flows
 * through this interface. A ball never knows whether a keyboard or a DQN is
 * driving it, and controllers NEVER produce movement (movement is physics-only).
 */
export interface BallController {
  /**
   * Called every game tick.
   * @param state the encoded, normalised state vector from this ball's POV.
   * @returns the chosen action index (valid range depends on ball type).
   */
  getAction(state: StateVector): Action;

  /**
   * Optional hook the game loop calls each tick (before `getAction`) to inform
   * the controller whether its ball is currently in shield-special mode, so
   * action masking can be mode-correct. Controllers that don't need it omit it.
   */
  setShieldSpecial?(active: boolean): void;

  /**
   * Optional cleanup hook. Controllers holding native resources (e.g. a
   * `DQNController`'s TF.js models) release them here when the match ends.
   */
  dispose?(): void;

  /**
   * Returns the Q-values and chosen action from the most recent getAction() call,
   * or null if unavailable (e.g. scripted controller, or before first action).
   */
  getLastQValues?(): { qValues: number[]; chosenAction: number } | null;
}
