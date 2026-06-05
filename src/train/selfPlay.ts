import type { BallType } from "../types";
import { train, makeAgent } from "./headless";
import { nodeFileSaveHandler, writeMetadata } from "./nodeFileIO";
import { epsilonForEpisode } from "./epsilon";

/**
 * Stage 1 — Self-play (see specs/dqn.md). Each ball type trains against a copy
 * of itself to build competency with its own abilities before matchups.
 *
 * Save the resulting weights and load them as the starting point for crossPlay.
 */
export async function selfPlay(
  type: BallType,
  episodes: number,
  saveDir?: string,
  publicDir?: string,
): Promise<void> {
  const agentA = makeAgent(type);
  const agentB = makeAgent(type);

  await train(type, type, agentA, agentB, {
    episodes,
    onEpisode: ({ episode, epsilon, rewardA }) => {
      if (episode % 100 === 0) {
        console.log(
          `[selfPlay ${type}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)}`,
        );
      }
    },
  });

  if (saveDir) {
    await agentA.save(nodeFileSaveHandler(saveDir));
    writeMetadata(
      saveDir,
      {
        trained: new Date().toISOString(),
        episodes,
        steps: agentA.steps,
        finalEpsilon: epsilonForEpisode(episodes - 1),
        stage: "self-play",
        type,
      },
      publicDir,
    );
  }
  agentB.dispose();
}
