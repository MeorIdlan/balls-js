import type { BallConfig } from "../config/BallConfig";
import type { BallController } from "../controllers/BallController";
import { DQNController } from "../controllers/DQNController";
import { ScriptedController } from "../controllers/ScriptedController";
import type { BallType } from "../types";

/**
 * Builds the AI controllers used by the live game.
 *
 * The live game is AI vs. AI: every ball is driven by a trained `DQNController`,
 * falling back to a deterministic `ScriptedController` when weights can't be
 * loaded (missing files, fetch error, incompatible model, etc.).
 */

/** Trained-weights directory version served from the Vite public dir. */
const WEIGHTS_VERSION = "v2";

/**
 * Base-aware URL of a ball type's trained model. Uses `import.meta.env.BASE_URL`
 * so it resolves correctly under non-root deployments (e.g. GitHub Pages),
 * guarding against a double slash when the base already ends with one.
 */
export function weightsPathFor(type: BallType): string {
  const base = import.meta.env.BASE_URL;
  const prefix = base.endsWith("/") ? base : `${base}/`;
  return `${prefix}weights/${type}-agent-${WEIGHTS_VERSION}/model.json`;
}

/** Loader signature, injectable so tests can stub model loading. */
export type ControllerLoader = (
  config: BallConfig,
  path: string,
) => Promise<BallController>;

const defaultLoader: ControllerLoader = (config, path) =>
  DQNController.load(config, path);

/**
 * Create an AI controller for a ball: try the trained DQN model, fall back to a
 * scripted controller if loading fails. Never rejects — always yields a usable
 * controller.
 *
 * @param loadFn injectable loader (defaults to `DQNController.load`).
 */
export async function createAIController(
  config: BallConfig,
  loadFn: ControllerLoader = defaultLoader,
): Promise<BallController> {
  try {
    if (config.type === "dummy") {
      return new ScriptedController(config, { fireOnCooldown: false });
    }
    return await loadFn(config, weightsPathFor(config.type));
  } catch (err) {
    console.warn(
      `Failed to load DQN weights for "${config.type}"; falling back to scripted AI.`,
      err,
    );
    // No trained weights: fire the ability the instant its cooldown is ready
    // (no proximity gate) and aim in a random direction.
    return new ScriptedController(config, {
      fireOnCooldown: true,
      randomAim: true,
    });
  }
}
