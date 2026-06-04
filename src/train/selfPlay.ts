import type { BallType } from "../types";
import { train, makeAgent } from "./headless";

/**
 * Stage 1 — Self-play (see specs/dqn.md). Each ball type trains against a copy
 * of itself to build competency with its own abilities before matchups.
 *
 * Save the resulting weights and load them as the starting point for crossPlay.
 */
export async function selfPlay(
  type: BallType,
  episodes: number,
  savePath?: string,
): Promise<void> {
  const agentA = makeAgent(type);
  const agentB = makeAgent(type);

  await train(type, type, agentA, agentB, {
    episodes,
    onEpisode: ({ episode, epsilon, rewardA }) => {
      if (episode % 100 === 0) {
        console.log(`[selfPlay ${type}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)}`);
      }
    },
  });

  if (savePath) await agentA.save(savePath);
  agentB.dispose();
}

const ALL_TYPES: BallType[] = ["sword", "shield", "dagger"];

if (import.meta.url === `file://${process.argv[1]}`) {
  const episodes = Number(process.argv[3] ?? 2000);
  const arg = process.argv[2] ?? "sword";
  const targets = arg === "all" ? ALL_TYPES : [arg as BallType];
  for (const t of targets) {
    await selfPlay(t, episodes, `file://./weights/${t}-agent-v1`);
  }
}
