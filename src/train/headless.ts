import type { BallType } from "../types";
import { getBallConfig, DQN, PHYSICS } from "../config/BallConfig";
import { Match } from "../game/Match";
import { DQNAgent } from "../ai/DQNAgent";
import { encodeState } from "../ai/StateEncoder";
import { actionMask } from "../ai/ActionMask";
import type { BallController } from "../controllers/BallController";
import type { StateVector } from "../types";
import { epsilonForEpisode } from "./epsilon";

/** No-op controller; training drives actions directly via the agents. */
class NullController implements BallController {
  getAction(_s: StateVector): number {
    return 0;
  }
}

export interface TrainOptions {
  episodes: number;
  /** Hard cap on ticks per episode to avoid stalemates. */
  maxTicksPerEpisode?: number;
  /** Called once per episode with progress metrics. */
  onEpisode?: (info: {
    episode: number;
    epsilon: number;
    ticks: number;
    rewardA: number;
    rewardB: number;
  }) => void;
}

/**
 * Headless training loop (see specs/dqn.md). Runs the full game loop with NO
 * renderer, as fast as the CPU allows. This is the ONLY place training happens.
 */
export async function train(
  typeA: BallType,
  typeB: BallType,
  agentA: DQNAgent,
  agentB: DQNAgent,
  options: TrainOptions,
): Promise<void> {
  const cfgA = getBallConfig(typeA);
  const cfgB = getBallConfig(typeB);
  const maxTicks = options.maxTicksPerEpisode ?? PHYSICS.tickRate * 60; // 60s

  const match = new Match(cfgA, cfgB, new NullController(), new NullController());

  for (let episode = 0; episode < options.episodes; episode++) {
    match.reset();
    const epsilon = epsilonForEpisode(episode);
    let ticks = 0;
    let totalA = 0;
    let totalB = 0;
    let done = false;

    while (!done && ticks < maxTicks) {
      match.physics.step();

      const stateA = encodeState(match.ballA, match.ballB);
      const stateB = encodeState(match.ballB, match.ballA);
      const maskA = actionMask(cfgA, match.ballA.isInShieldSpecial);
      const maskB = actionMask(cfgB, match.ballB.isInShieldSpecial);

      const actionA = agentA.selectAction(stateA, epsilon, maskA);
      const actionB = agentB.selectAction(stateB, epsilon, maskB);

      const res = match.stepLogic(actionA, actionB);
      done = res.done;

      const nextStateA = encodeState(match.ballA, match.ballB);
      const nextStateB = encodeState(match.ballB, match.ballA);

      agentA.remember(stateA, actionA, res.rewardA, nextStateA, done);
      agentB.remember(stateB, actionB, res.rewardB, nextStateB, done);

      await agentA.train();
      await agentB.train();

      totalA += res.rewardA;
      totalB += res.rewardB;
      ticks += 1;
    }

    options.onEpisode?.({ episode, epsilon, ticks, rewardA: totalA, rewardB: totalB });
  }
}

/** Convenience: build a fresh agent per ball type. */
export function makeAgent(type: BallType): DQNAgent {
  return new DQNAgent(getBallConfig(type));
}

export { DQN };
