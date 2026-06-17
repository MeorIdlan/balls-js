import type { BallConfig } from "../config/BallConfig";
import { ANGLE_BUCKETS } from "../config/BallConfig";

/** A semantically-decoded action ready for execution by the game loop. */
export type DecodedAction =
  | { kind: "wait" }
  | { kind: "noop" } // reserved/unused slot — behaves as wait
  | { kind: "combo"; angle: number }
  | { kind: "activateSpecial" }
  | { kind: "aimShield"; angle: number }
  | { kind: "throw"; angle: number };

/**
 * Translate a raw action index into a semantic action for the given ball type
 * (see specs/dqn.md and specs/starter_balls.md). Angles use the shared 8-bucket
 * 45° discretisation in ANGLE_BUCKETS.
 */
export function decodeAction(
  config: BallConfig,
  action: number,
): DecodedAction {
  switch (config.type) {
    case "sword":
      if (action === 0) return { kind: "wait" };
      return { kind: "combo", angle: ANGLE_BUCKETS[action - 1] };

    case "shield":
      if (action === 0) return { kind: "wait" };
      if (action === 1) return { kind: "activateSpecial" };
      return { kind: "aimShield", angle: ANGLE_BUCKETS[action - 2] };

    case "dagger":
      if (action === 0) return { kind: "wait" };
      return { kind: "throw", angle: ANGLE_BUCKETS[action - 1] };

    case "dummy":
      return { kind: "wait" };
  }
}
