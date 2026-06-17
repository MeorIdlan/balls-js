import type { BallType, DummyMode } from "../types";
import { getBallConfig, getDummyConfig, DUMMY } from "../config/BallConfig";
import { train, makeAgent } from "./headless";
import { nodeFileSaveHandler, writeMetadata } from "./nodeFileIO";
import { epsilonForEpisode } from "./epsilon";
import { log, logMemory } from "./logger";

const DUMMY_MODES: readonly DummyMode[] = ["static", "circle", "free"];

/**
 * Stage 1 — Dummy training (see specs/dqn.md).
 *
 * The learner trains against an immortal sponge dummy rather than another ball.
 * This builds dense offensive Q-values (combo hits, damageDealt, bleeds) without
 * episodes being cut short by the learner dying. The dummy also emits a small
 * contact penalty to teach mortality before cross-play.
 *
 * "mixed" mode (default): episodes are split evenly across static/circle/free,
 * each run with the same persisted agent so it generalises across all patterns.
 * Pass a specific DummyMode to fix the mode for experimentation.
 *
 * headless.ts creates one Match per train() call and reuses it for all its
 * episodes. Mixed-mode is therefore achieved by three sequential train() calls
 * on the same agent — behaviourally equivalent to per-episode randomisation.
 */
export async function dummyTraining(
  type: BallType,
  episodes: number,
  saveDir?: string,
  publicDir?: string,
  mode: DummyMode | "mixed" = DUMMY.defaultMode,
): Promise<void> {
  const label = `dummy ${type}`;
  log(`[${label}] initialising agent (mode=${mode})`);

  const agent = makeAgent(type);
  const learnerCfg = getBallConfig(type);

  logMemory(label);

  const runs: { m: DummyMode; eps: number }[] =
    mode === "mixed"
      ? DUMMY_MODES.map((m, i) => ({
          m,
          // Distribute rounding remainder into the first slice.
          eps: i === 0
            ? episodes - Math.floor(episodes / DUMMY_MODES.length) * (DUMMY_MODES.length - 1)
            : Math.floor(episodes / DUMMY_MODES.length),
        }))
      : [{ m: mode, eps: episodes }];

  let totalPositiveReward = 0;
  let episodesWithPositiveReward = 0;

  for (const { m, eps } of runs) {
    const runLabel = `dummy ${type} [${m}]`;
    log(`[${runLabel}] running ${eps} episodes`);

    await train(learnerCfg, getDummyConfig(m), agent, null, {
      episodes: eps,
      label: runLabel,
      maxTicksPerEpisode: DUMMY.maxTicksPerEpisode,
      onEpisode: ({ episode, epsilon, rewardA }) => {
        if (episode % 100 === 0) {
          log(`[${runLabel}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)}`);
        }
        if (rewardA > 0) {
          totalPositiveReward += rewardA;
          episodesWithPositiveReward += 1;
        }
      },
    });

    logMemory(runLabel);
  }

  log(`[${label}] training complete`);
  log(`[${label}] episodes with positive reward: ${episodesWithPositiveReward}`);
  log(`[${label}] total cumulative positive reward: ${totalPositiveReward.toFixed(1)}`);
  logMemory(label);

  if (saveDir) {
    log(`[${label}] saving weights to: ${saveDir}`);
    await agent.save(nodeFileSaveHandler(saveDir));
    writeMetadata(
      saveDir,
      {
        trained: new Date().toISOString(),
        episodes,
        steps: agent.steps,
        finalEpsilon: epsilonForEpisode(episodes - 1),
        stage: "dummy",
        type,
      },
      publicDir,
    );
    log(`[${label}] saved`);
  }

  agent.dispose();
}
