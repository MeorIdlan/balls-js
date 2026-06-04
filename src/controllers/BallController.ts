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
}
