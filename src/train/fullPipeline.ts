// Register the Node.js TF backend before any other TF.js import executes.
import "@tensorflow/tfjs-node";
import type { BallType } from "../types";
import { existsSync } from "node:fs";
import { selfPlay } from "./selfPlay";
import { crossPlay } from "./crossPlay";
import { initLogger, log, logMemory } from "./logger";

/**
 * Full training pipeline:
 *   Stage 1 — Self-play for every ball type  → weights/<type>-agent-v1
 *   Stage 2 — Cross-play (warm-starts from v1) → weights/<type>-agent-v2
 *   Stage 3 — Self-play fine-tuning (warm-starts from v2) → weights/<type>-agent-v3
 *
 * Usage:
 *   npm run train:full                  (2000 episodes per stage)
 *   npm run train:full -- 1000          (1000 episodes per stage)
 *   npm run train:full -- 2000 1000     (2000 self-play, 1000 cross-play per matchup)
 */

const ALL_TYPES: BallType[] = ["sword", "shield", "dagger"];

const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const selfEpisodes = Number(positional[0] ?? 2000);
const crossEpisodes = Number(positional[1] ?? selfEpisodes);

const ballFlagIdx = process.argv.indexOf("--ball");
const focusBall = ballFlagIdx !== -1 ? (process.argv[ballFlagIdx + 1] as BallType) : undefined;
const stageTypes = focusBall ? [focusBall] : ALL_TYPES;

const logFile = initLogger("full-pipeline");
log(`=== Full training pipeline ===`);
log(`Node ${process.version} pid=${process.pid}`);
log(`logFile: ${logFile}`);
log(`Stage 1+3 self-play: ${selfEpisodes} episodes per type`);
log(`Stage 2 cross-play: ${crossEpisodes} episodes per matchup`);
if (focusBall) log(`Focus: ${focusBall} only`);
logMemory("startup");

// ---------------------------------------------------------------------------
// Stage 1 — Self-play
// ---------------------------------------------------------------------------
log(`\n=== STAGE 1: Self-play ===`);
for (const t of stageTypes) {
  log(`\n--- Stage 1: ${t} ---`);
  await selfPlay(
    t,
    selfEpisodes,
    `./weights/${t}-agent-v1`,
    `./public/weights/${t}-agent-v1`,
  );
  logMemory(`stage1 ${t} done`);
}
log(`\n=== Stage 1 complete ===`);

// ---------------------------------------------------------------------------
// Stage 2 — Cross-play (warm-starts from v1, checkpoints to v2)
// ---------------------------------------------------------------------------
log(`\n=== STAGE 2: Cross-play ===`);
await crossPlay(
  crossEpisodes,
  // Warm-start priority: v2 checkpoint (partial previous run) → v1 self-play → scratch.
  (t) => {
    if (existsSync(`./weights/${t}-agent-v2/model.json`)) {
      log(`[crossPlay] resuming ${t} from v2 checkpoint`);
      return `./weights/${t}-agent-v2`;
    }
    if (existsSync(`./weights/${t}-agent-v1/model.json`)) return `./weights/${t}-agent-v1`;
    return undefined;
  },
  (t) => `./weights/${t}-agent-v2`,
  (t) => `./public/weights/${t}-agent-v2`,
  `./weights/crossplay-v2-progress.json`,
  focusBall,
);
log(`\n=== Stage 2 complete ===`);
logMemory("stage2 done");

// ---------------------------------------------------------------------------
// Stage 3 — Self-play fine-tuning from cross-play weights
// ---------------------------------------------------------------------------
log(`\n=== STAGE 3: Self-play fine-tuning from cross-play weights ===`);
for (const t of stageTypes) {
  log(`\n--- Stage 3: ${t} ---`);
  const v2Dir = `./weights/${t}-agent-v2`;
  const loadFrom = existsSync(`${v2Dir}/model.json`) ? v2Dir : undefined;
  if (!loadFrom) log(`[stage3 ${t}] no v2 weights found — starting from scratch`);
  await selfPlay(
    t,
    selfEpisodes,
    `./weights/${t}-agent-v3`,
    `./public/weights/${t}-agent-v3`,
    loadFrom,
  );
  logMemory(`stage3 ${t} done`);
}

log(`\n=== Full training pipeline complete! ===`);
logMemory("pipeline done");
