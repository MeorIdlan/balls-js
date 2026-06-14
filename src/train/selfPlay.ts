import type { BallType } from "../types";
import { TRAIN } from "../config/BallConfig";
import { train, makeAgent } from "./headless";
import { evaluate } from "./evaluate";
import { nodeFileSaveHandler, nodeFileLoadHandler, writeMetadata } from "./nodeFileIO";
import { epsilonForEpisode } from "./epsilon";
import { log, logMemory } from "./logger";

/**
 * Stage 1 — Self-play (see specs/dqn.md). Each ball type trains against a copy
 * of itself to build competency with its own abilities before matchups.
 *
 * Save the resulting weights and load them as the starting point for crossPlay.
 * Pass `loadDir` to warm-start from existing weights (e.g. cross-play v2 for stage 3).
 */
export async function selfPlay(
  type: BallType,
  episodes: number,
  saveDir?: string,
  publicDir?: string,
  loadDir?: string,
): Promise<void> {
  const label = `selfPlay ${type}`;
  log(`[${label}] initialising agent`);

  // One shared network plays both sides: both perspectives feed its buffer and
  // it is trained once per train-tick (see headless trainAgents dedup).
  const agent = makeAgent(type);

  if (loadDir) {
    log(`[${label}] loading weights from: ${loadDir}`);
    await agent.load(nodeFileLoadHandler(loadDir));
    log(`[${label}] weights loaded`);
  }

  logMemory(label);

  await train(type, type, agent, agent, {
    episodes,
    label,
    onEpisode: ({ episode, epsilon, rewardA }) => {
      if (episode % 100 === 0) {
        log(`[${label}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)}`);
      }
      if (episode > 0 && episode % TRAIN.evalInterval === 0) {
        log(`[${label}] running eval at ep=${episode}...`);
        const { winRate, avgTicks } = evaluate(agent, type, type);
        log(`[eval ${type}] ep=${episode} winRate=${(winRate * 100).toFixed(1)}% avgTicks=${avgTicks.toFixed(0)}`);
      }
    },
  });

  log(`[${label}] training complete`);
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
        stage: "self-play",
        type,
      },
      publicDir,
    );
    log(`[${label}] saved`);
  }

  agent.dispose();
}
