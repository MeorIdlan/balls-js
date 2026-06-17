import type { BallController } from "./BallController";
import { DQNAgent } from "../ai/DQNAgent";
import type { BallConfig } from "../config/BallConfig";
import type { Action, StateVector } from "../types";
import { actionMask } from "../ai/ActionMask";

/**
 * Live-game controller that runs a trained DQN in pure inference mode.
 *
 * It NEVER trains (training only happens headless — see specs). Epsilon is 0,
 * so it always takes the masked argmax action.
 */
export class DQNController implements BallController {
  private readonly agent: DQNAgent;
  private readonly config: BallConfig;
  /** Tracks shield special mode for correct per-tick masking. */
  private isInShieldSpecial = false;
  private lastChosenAction = 0;

  constructor(agent: DQNAgent) {
    this.agent = agent;
    this.config = agent.config;
  }

  /** Load a trained agent from a saved model path and wrap it as a controller. */
  static async load(config: BallConfig, path: string): Promise<DQNController> {
    const agent = new DQNAgent(config);
    try {
      await agent.load(path);
    } catch (err) {
      // The agent built networks in its constructor; release them on failure.
      agent.dispose();
      throw err;
    }
    return new DQNController(agent);
  }

  /** The game loop informs the controller of mode changes for masking. */
  setShieldSpecial(active: boolean): void {
    this.isInShieldSpecial = active;
  }

  /** Release the underlying TF.js models. */
  dispose(): void {
    this.agent.dispose();
  }

  getAction(state: StateVector): Action {
    const mask = actionMask(this.config, this.isInShieldSpecial);
    this.lastChosenAction = this.agent.selectAction(state, 0, mask);
    return this.lastChosenAction;
  }

  getLastQValues(): { qValues: number[]; chosenAction: number } | null {
    const q = this.agent.getLastQValues();
    if (!q) return null;
    return { qValues: q, chosenAction: this.lastChosenAction };
  }
}
