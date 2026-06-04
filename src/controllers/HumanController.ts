import type { BallController } from "./BallController";
import type { BallConfig } from "../config/BallConfig";
import type { Action, StateVector } from "../types";

/**
 * Maps keyboard input to discrete action indices. Like every controller it
 * produces ability actions only — never movement (movement is physics-only).
 *
 * Default bindings:
 *   Space  → primary ability (action 1: combo / activate special / throw)
 *   1..8   → aim/throw buckets (for shield special and dagger)
 *   (none) → wait (action 0)
 */
export class HumanController implements BallController {
  private readonly config: BallConfig;
  private readonly pressed = new Set<string>();

  constructor(config: BallConfig, target: EventTarget = globalThis) {
    this.config = config;
    if (typeof (target as Window).addEventListener === "function") {
      target.addEventListener("keydown", (e) =>
        this.pressed.add((e as KeyboardEvent).key),
      );
      target.addEventListener("keyup", (e) =>
        this.pressed.delete((e as KeyboardEvent).key),
      );
    }
  }

  /** Test/headless helper to simulate a key press for one query. */
  press(key: string): void {
    this.pressed.add(key);
  }
  release(key: string): void {
    this.pressed.delete(key);
  }

  getAction(_state: StateVector): Action {
    // Numbered aim buckets take priority when the ball supports them.
    if (this.config.actionSpaceSize > 2) {
      for (let n = 1; n <= 8; n++) {
        if (this.pressed.has(String(n))) {
          const action = this.config.type === "dagger" ? n : n + 1;
          if (action < this.config.actionSpaceSize) return action;
        }
      }
    }
    if (this.pressed.has(" ") || this.pressed.has("Spacebar")) return 1;
    return 0;
  }
}
