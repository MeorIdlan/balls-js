import type { BallController } from "./BallController";
import type { BallConfig } from "../config/BallConfig";
import type { Action, StateVector } from "../types";

export interface ScriptedOptions {
  /** Fire when normalisedDistance (state[16]) is below this threshold. */
  proximityThreshold?: number;
  /**
   * Ignore proximity entirely and fire the ability the instant its cooldown is
   * ready. Used as the no-weights fallback so balls stay active.
   */
  fireOnCooldown?: boolean;
  /**
   * Aim in a uniformly random direction instead of toward the opponent. Used
   * together with `fireOnCooldown` for the no-weights fallback.
   */
  randomAim?: boolean;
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
 *
 * With `fireOnCooldown` it instead fires the moment the cooldown is ready
 * (no proximity gate), and with `randomAim` it picks a random direction. These
 * two together are the no-weights fallback requested for each ball type.
 */
export class ScriptedController implements BallController {
  private readonly config: BallConfig;
  private readonly proximityThreshold: number;
  private readonly fireOnCooldown: boolean;
  private readonly randomAim: boolean;
  /** Shield-special state, tracked via setShieldSpecial for mode-correct aiming. */
  private inShieldSpecial = false;
  /** Aim bucket (0..7) chosen for the current shield special activation. */
  private shieldAimBucket = 0;

  constructor(config: BallConfig, options: ScriptedOptions = {}) {
    this.config = config;
    this.proximityThreshold = options.proximityThreshold ?? 0.4;
    this.fireOnCooldown = options.fireOnCooldown ?? false;
    this.randomAim = options.randomAim ?? false;
  }

  setShieldSpecial(active: boolean): void {
    this.inShieldSpecial = active;
  }

  getAction(state: StateVector): Action {
    const ready = state[IDX_ABILITY1_COOLDOWN] <= 0.001;
    const close =
      this.fireOnCooldown || state[IDX_DISTANCE] <= this.proximityThreshold;

    if (this.config.type === "shield") {
      // While the special is active, hold the chosen aim direction.
      if (this.inShieldSpecial) return this.shieldAimBucket + 2; // actions 2..9
      if (ready && close) {
        this.shieldAimBucket = this.pickBucket(state);
        return 1; // activate special
      }
      return 0;
    }

    if (!ready || !close) return 0;

    // Sword and dagger both aim with a single bucket action (1..8).
    return this.pickBucket(state) + 1;
  }

  /**
   * Choose an aim bucket (0..7): a uniform random one in random-aim mode,
   * otherwise the bucket pointing roughly toward the opponent.
   */
  private pickBucket(state: StateVector): number {
    if (this.randomAim) return Math.floor(Math.random() * 8);
    // opponent position (state[8], state[9]) vs self (state[0], state[1]).
    const dx = state[8] - state[0];
    const dy = state[9] - state[1];
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += Math.PI * 2;
    return Math.round(angle / (Math.PI / 4)) % 8;
  }
}
