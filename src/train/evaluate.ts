import type { BallType, StateVector } from "../types";
import { getBallConfig, TRAIN } from "../config/BallConfig";
import { Match } from "../game/Match";
import { encodeState } from "../ai/StateEncoder";
import { actionMask } from "../ai/ActionMask";
import { ScriptedController } from "../controllers/ScriptedController";
import type { BallController } from "../controllers/BallController";
import type { DQNAgent } from "../ai/DQNAgent";

/** No-op controller; eval drives actions directly via stepLogic. */
class NullController implements BallController {
  getAction(_s: StateVector): number {
    return 0;
  }
}

export interface EvalResult {
  /** Fraction of matches the agent (ball A) won, in [0, 1]. */
  winRate: number;
  /** Mean ticks per match (lower = faster, more decisive fights). */
  avgTicks: number;
}

/**
 * Greedy evaluation: run the agent (epsilon = 0) as ball A against a
 * proximity-based ScriptedController of `opponentType`, and report win-rate and
 * mean match length. Inference only — never trains or mutates the agent.
 */
export function evaluate(
  agent: DQNAgent,
  type: BallType,
  opponentType: BallType,
  nMatches: number = TRAIN.evalMatches,
): EvalResult {
  const cfgA = getBallConfig(type);
  const cfgB = getBallConfig(opponentType);
  const opponent = new ScriptedController(cfgB);

  const match = new Match(cfgA, cfgB, new NullController(), new NullController());
  const maxTicks = TRAIN.maxTicksPerEpisode;

  let wins = 0;
  let totalTicks = 0;

  for (let m = 0; m < nMatches; m++) {
    match.reset();
    let ticks = 0;
    let done = false;

    while (!done && ticks < maxTicks) {
      match.physics.step();

      const stateA = encodeState(match.ballA, match.ballB);
      const stateB = encodeState(match.ballB, match.ballA);
      const maskA = actionMask(cfgA, match.ballA.isInShieldSpecial);

      const actionA = agent.selectAction(stateA, 0, maskA);
      opponent.setShieldSpecial?.(match.ballB.isInShieldSpecial);
      const actionB = opponent.getAction(stateB);

      done = match.stepLogic(actionA, actionB).done;
      ticks += 1;
    }

    if (match.winner === "a") wins += 1;
    totalTicks += ticks;
  }

  return { winRate: wins / nMatches, avgTicks: totalTicks / nMatches };
}
