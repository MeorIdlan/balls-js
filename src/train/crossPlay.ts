import type { BallType } from "../types";
import { getBallConfig, TRAIN } from "../config/BallConfig";
import { train } from "./headless";
import { evaluate } from "./evaluate";
import { DQNAgent } from "../ai/DQNAgent";
import {
  nodeFileLoadHandler,
  nodeFileSaveHandler,
  writeMetadata,
} from "./nodeFileIO";
import { epsilonForEpisode } from "./epsilon";
import { log, logMemory } from "./logger";
import { readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";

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
 * `loadDir(type)` should return a saved dummy-training (v1) model directory, or undefined
 * to start from scratch. `saveDir(type)`, if provided, is where each type's
 * cross-play weights are written once all matchups finish.
 * `publicDir(type)`, if provided, receives a metadata.json copy for browser use.
 */
export async function crossPlay(
  episodesPerMatchup: number,
  loadDir?: (type: BallType) => string | undefined,
  saveDir?: (type: BallType) => string | undefined,
  publicDir?: (type: BallType) => string | undefined,
  progressFile?: string,
  focusType?: BallType,
): Promise<void> {
  let startMatchup = 0;
  if (progressFile && existsSync(progressFile)) {
    const saved = JSON.parse(readFileSync(progressFile, "utf8")) as { completedMatchups: number };
    startMatchup = saved.completedMatchups ?? 0;
    log(`[crossPlay] resuming from matchup ${startMatchup + 1}/${MATCHUPS.length} (${startMatchup} already done)`);
  }

  const activeMatchups = focusType
    ? MATCHUPS.filter(([a, b]) => a === focusType || b === focusType)
    : MATCHUPS;

  log(`[crossPlay] starting: ${activeMatchups.length} matchups × ${episodesPerMatchup} episodes each${focusType ? ` (focus: ${focusType})` : ""}`);

  // One persistent agent per ball type, shared across all its matchups.
  const agents = new Map<BallType, DQNAgent>();
  for (const type of ["sword", "shield", "dagger"] as BallType[]) {
    const agent = new DQNAgent(getBallConfig(type));
    const dir = loadDir?.(type);
    if (dir) {
      log(`[crossPlay] loading ${type} from: ${dir}`);
      await agent.load(nodeFileLoadHandler(dir));
      log(`[crossPlay] ${type} weights loaded`);
    } else {
      log(`[crossPlay] ${type} starting from scratch (no weights dir found)`);
    }
    agents.set(type, agent);
  }

  logMemory("crossPlay init");

  for (const [matchupIdx, [a, b]] of activeMatchups.entries()) {
    if (matchupIdx < startMatchup) {
      log(`[crossPlay] skipping matchup ${matchupIdx + 1}/${activeMatchups.length}: ${a} vs ${b} (already done)`);
      continue;
    }

    const label = `cross ${a} vs ${b}`;
    log(`[crossPlay] === matchup ${matchupIdx + 1}/${activeMatchups.length}: ${a} vs ${b} ===`);
    logMemory(label);

    const agentA = agents.get(a)!;
    const agentB = agents.get(b)!;
    await train(getBallConfig(a), getBallConfig(b), agentA, agentB, {
      episodes: episodesPerMatchup,
      label,
      onEpisode: ({ episode, epsilon, rewardA, rewardB }) => {
        if (episode % 100 === 0) {
          log(`[${label}] ep=${episode} eps=${epsilon.toFixed(3)} rA=${rewardA.toFixed(1)} rB=${rewardB.toFixed(1)}`);
        }
        if (episode > 0 && episode % TRAIN.evalInterval === 0) {
          log(`[${label}] running eval at ep=${episode}...`);
          const { winRate, avgTicks } = evaluate(agentA, a, b);
          log(`[eval ${a} vs ${b}] ep=${episode} winRate=${(winRate * 100).toFixed(1)}% avgTicks=${avgTicks.toFixed(0)}`);
        }
      },
    });

    log(`[crossPlay] matchup ${matchupIdx + 1}/${activeMatchups.length} (${a} vs ${b}) complete`);
    logMemory(label);

    // Checkpoint after each matchup: save all agents so that a crash mid-run
    // doesn't discard the progress already accumulated. A restart will warm-start
    // from these weights rather than from the Stage-1 self-play weights.
    if (saveDir) {
      log(`[crossPlay] checkpointing all agents after matchup ${matchupIdx + 1}/${activeMatchups.length}...`);
      for (const [type, agent] of agents) {
        const dir = saveDir(type);
        if (dir) {
          await agent.save(nodeFileSaveHandler(dir));
          log(`[crossPlay] checkpoint saved: ${dir}`);
        }
      }
      if (progressFile) {
        writeFileSync(progressFile, JSON.stringify({ completedMatchups: matchupIdx + 1 }));
      }
    }
  }

  if (progressFile && existsSync(progressFile)) unlinkSync(progressFile);
  log(`[crossPlay] all matchups complete — writing final weights + metadata`);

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
      log(`[crossPlay] final save: ${type} → ${dir}`);
    }
    agent.dispose();
    log(`[crossPlay] ${type} agent disposed`);
  }

  log(`[crossPlay] done`);
}
