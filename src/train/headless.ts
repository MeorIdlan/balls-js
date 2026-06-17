import type { BallType } from "../types";
import type { BallConfig } from "../config/BallConfig";
import { getBallConfig, DQN, TRAIN } from "../config/BallConfig";
import { Match } from "../game/Match";
import { DQNAgent } from "../ai/DQNAgent";
import { encodeState } from "../ai/StateEncoder";
import { actionMask } from "../ai/ActionMask";
import type { BallController } from "../controllers/BallController";
import type { StateVector } from "../types";
import { epsilonForEpisode } from "./epsilon";
import { log, logMemory } from "./logger";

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
  /**
   * Label prefix printed in every log line produced by this training run.
   * Defaults to "train". Use something like "selfPlay sword" or "cross sword vs shield".
   */
  label?: string;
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
 *
 * `agentB` may be null when training against a fixed opponent (e.g. a dummy):
 * in that case ballB always plays action 0, its experiences are not stored, and
 * only agentA's network is trained.
 */
export async function train(
  cfgA: BallConfig,
  cfgB: BallConfig,
  agentA: DQNAgent,
  agentB: DQNAgent | null,
  options: TrainOptions,
): Promise<void> {
  const label = options.label ?? "train";
  const maxTicks = options.maxTicksPerEpisode ?? TRAIN.maxTicksPerEpisode;

  log(`[${label}] starting: ${options.episodes} episodes, maxTicks=${maxTicks}, trainEvery=${TRAIN.trainEveryTicks}`);

  const match = new Match(cfgA, cfgB, new NullController(), new NullController());

  // When agentB is null (dummy opponent) train only agentA.
  // When both sides share one agent (self-play single network), train it once.
  const trainAgents =
    agentB === null ? [agentA]
    : agentA === agentB ? [agentA]
    : [agentA, agentB];

  let bufferLoggedReady = false;

  for (let episode = 0; episode < options.episodes; episode++) {
    match.reset();
    const epsilon = epsilonForEpisode(episode);
    let ticks = 0;
    let totalA = 0;
    let totalB = 0;
    let done = false;
    let sinceTrain = 0;
    let sinceDamage = 0;

    while (!done && ticks < maxTicks) {
      match.physics.step();

      const stateA = encodeState(match.ballA, match.ballB);
      const maskA = actionMask(cfgA, match.ballA.isInShieldSpecial);

      const actionA = agentA.selectAction(stateA, epsilon, maskA);
      let actionB = 0;
      let stateB = stateA; // placeholder — only used when agentB !== null
      if (agentB !== null) {
        stateB = encodeState(match.ballB, match.ballA);
        const maskB = actionMask(cfgB, match.ballB.isInShieldSpecial);
        actionB = agentB.selectAction(stateB, epsilon, maskB);
      }

      const res = match.stepLogic(actionA, actionB);
      done = res.done;

      const nextStateA = encodeState(match.ballA, match.ballB);
      const nextMaskA = actionMask(cfgA, match.ballA.isInShieldSpecial);

      agentA.remember(stateA, actionA, res.rewardA, nextStateA, done, nextMaskA);

      if (agentB !== null) {
        const nextStateB = encodeState(match.ballB, match.ballA);
        // Mask for the NEXT state's mode so the Bellman target argmax is valid.
        const nextMaskB = actionMask(cfgB, match.ballB.isInShieldSpecial);
        agentB.remember(stateB, actionB, res.rewardB, nextStateB, done, nextMaskB);
      }

      if (++sinceTrain >= TRAIN.trainEveryTicks) {
        sinceTrain = 0;
        for (const ag of trainAgents) await ag.train();
      }

      totalA += res.rewardA;
      totalB += res.rewardB;
      ticks += 1;

      // Stalemate guard: bail out if neither side has dealt damage for a while.
      if (res.eventsA.damageDealt + res.eventsB.damageDealt > 0) {
        sinceDamage = 0;
      } else if (++sinceDamage >= TRAIN.stalemateTicks) {
        break;
      }
    }

    // Log once when the replay buffer first has enough samples to train.
    if (!bufferLoggedReady && agentA.bufferSize >= DQN.minReplayFill) {
      bufferLoggedReady = true;
      log(`[${label}] replay buffer ready at ep=${episode} (${agentA.bufferSize} samples)`);
    }

    // Per-episode: always log to file, every 25 episodes to console too.
    const episodeLine = `[${label}] ep=${episode}/${options.episodes} eps=${epsilon.toFixed(3)} ticks=${ticks} rA=${totalA.toFixed(1)} rB=${totalB.toFixed(1)} bufA=${agentA.bufferSize} stepsA=${agentA.steps}`;
    if (episode % 25 === 0) {
      log(episodeLine);
    }

    // Memory snapshot every 100 episodes so we can see growth rate in the log.
    if (episode % 100 === 0 && episode > 0) {
      logMemory(label);
    }

    options.onEpisode?.({ episode, epsilon, ticks, rewardA: totalA, rewardB: totalB });

    // Nudge the JS GC every 100 episodes to flush orphaned tensor wrappers.
    // Requires --expose-gc (set in the train npm script).
    if (episode % 100 === 99) {
      log(`[${label}] gc() at ep=${episode} steps=${agentA.steps}`);
      (globalThis as { gc?: () => void }).gc?.();
    }
  }

  log(`[${label}] done. total steps=${agentA.steps}`);
}

/** Convenience: build a fresh agent per ball type. */
export function makeAgent(type: BallType): DQNAgent {
  return new DQNAgent(getBallConfig(type));
}

export { DQN };
