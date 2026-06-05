import type { BallType } from "../types";
import { getBallConfig } from "../config/BallConfig";
import { train } from "./headless";
import { DQNAgent } from "../ai/DQNAgent";
import {
  nodeFileLoadHandler,
  nodeFileSaveHandler,
  writeMetadata,
} from "./nodeFileIO";
import { epsilonForEpisode } from "./epsilon";

/** Every distinct matchup trained during cross-play (see specs/dqn.md). */
export const MATCHUPS: [BallType, BallType][] = [
  ["sword", "shield"],
  ["sword", "dagger"],
  ["shield", "dagger"],
  ["sword", "sword"],
  ["shield", "shield"],
  ["dagger", "dagger"],
];

/**
 * Stage 2 — Cross-play. Each ball type trains against all other types in
 * rotation. Load Stage 1 (self-play) weights as the starting point so cross-play
 * only has to learn matchup-specific timing on top of ability competency.
 *
 * `loadDir(type)` should return a saved self-play model directory, or undefined
 * to start from scratch. `saveDir(type)`, if provided, is where each type's
 * cross-play weights are written once all matchups finish.
 * `publicDir(type)`, if provided, receives a metadata.json copy for browser use.
 */
export async function crossPlay(
  episodesPerMatchup: number,
  loadDir?: (type: BallType) => string | undefined,
  saveDir?: (type: BallType) => string | undefined,
  publicDir?: (type: BallType) => string | undefined,
): Promise<void> {
  // One persistent agent per ball type, shared across all its matchups.
  const agents = new Map<BallType, DQNAgent>();
  for (const type of ["sword", "shield", "dagger"] as BallType[]) {
    const agent = new DQNAgent(getBallConfig(type));
    const dir = loadDir?.(type);
    if (dir) await agent.load(nodeFileLoadHandler(dir));
    agents.set(type, agent);
  }

  for (const [a, b] of MATCHUPS) {
    const agentA = agents.get(a)!;
    const agentB = agents.get(b)!;
    await train(a, b, agentA, agentB, {
      episodes: episodesPerMatchup,
      onEpisode: ({ episode, epsilon, rewardA, rewardB }) => {
        if (episode % 100 === 0) {
          console.log(
            `[crossPlay ${a} vs ${b}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)} rB=${rewardB.toFixed(1)}`,
          );
        }
      },
    });
  }

  for (const [type, agent] of agents) {
    const dir = saveDir?.(type);
    if (dir) {
      await agent.save(nodeFileSaveHandler(dir));
      // Count how many matchups this type participated in.
      const matchupCount = MATCHUPS.filter(
        ([a, b]) => a === type || b === type,
      ).length;
      writeMetadata(
        dir,
        {
          trained: new Date().toISOString(),
          episodes: episodesPerMatchup * matchupCount,
          steps: agent.steps,
          finalEpsilon: epsilonForEpisode(episodesPerMatchup - 1),
          stage: "cross-play",
          type,
        },
        publicDir?.(type),
      );
    }
    agent.dispose();
  }
}
