import type { BallController } from "./BallController";
import type { BallConfig } from "../config/BallConfig";
import type { Action, StateVector } from "../types";

export interface ScriptedOptions {
  /** Fire when normalisedDistance (state[16]) is below this threshold. */
  proximityThreshold?: number;
}

// State vector indices used by the simple heuristic.
const IDX_ABILITY1_COOLDOWN = 5;
const IDX_DISTANCE = 16;

/**
 * Deterministic proximity-based controller used as an early training opponent
 * (Stage 0) and as the default live AI before trained weights exist.
 *
 * It fires the primary ability when the opponent is within range and the
 * ability is ready, choosing an aim bucket roughly toward the opponent for
 * balls that need one. It never produces movement.
 */
export class ScriptedController implements BallController {
  private readonly config: BallConfig;
  private readonly proximityThreshold: number;

  constructor(config: BallConfig, options: ScriptedOptions = {}) {
    this.config = config;
    this.proximityThreshold = options.proximityThreshold ?? 0.4;
  }

  getAction(state: StateVector): Action {
    const ready = state[IDX_ABILITY1_COOLDOWN] <= 0.001;
    const close = state[IDX_DISTANCE] <= this.proximityThreshold;
    if (!ready || !close) return 0;

    switch (this.config.type) {
      case "sword":
        return 1; // fire combo
      case "shield":
        return 1; // activate special (aiming handled once in special mode)
      case "dagger":
        return this.aimBucketAction(state);
    }
  }

  /** Pick a throw/aim action (1..8) using the opponent's relative direction. */
  private aimBucketAction(state: StateVector): Action {
    // opponent position (state[8], state[9]) vs self (state[0], state[1]).
    const dx = state[8] - state[0];
    const dy = state[9] - state[1];
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += Math.PI * 2;
    const bucket = Math.round(angle / (Math.PI / 4)) % 8;
    return bucket + 1; // actions 1..8 map to the 8 buckets
  }
}
