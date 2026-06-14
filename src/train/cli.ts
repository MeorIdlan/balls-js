// Register the Node.js TF backend before any other TF.js import executes.
import "@tensorflow/tfjs-node";
import type { BallType } from "../types";
import { existsSync } from "node:fs";
import { selfPlay } from "./selfPlay";
import { crossPlay } from "./crossPlay";
import { initLogger, log } from "./logger";

/**
 * Headless training CLI entry. Always runs when invoked (it is only ever used as
 * an entry point), so it needs no "is-main" guard — which is unreliable under
 * vite-node anyway. Positional args are read from argv[2:], which is consistent
 * under both `node` and `vite-node`.
 *
 *   npm run train -- self <type|all> [episodes]
 *   npm run train -- cross [episodesPerMatchup]
 *
 * Defaults to self-play of the sword if no args are given.
 *
 * After training, metadata.json is written alongside model files in BOTH
 * the training artifacts dir (weights/) and the public browser dir (public/weights/).
 */
const ALL_TYPES: BallType[] = ["sword", "shield", "dagger"];

const mode = process.argv[2] ?? "self";

const logFile = initLogger(`cli-${mode}`);
log(`Training CLI started. Mode="${mode}" logFile="${logFile}"`);
log(`Node ${process.version} pid=${process.pid}`);
log(`argv: ${process.argv.slice(2).join(" ")}`);

if (mode === "cross") {
  const episodes = Number(process.argv[3] ?? 2000);
  log(`Cross-play: ${episodes} episodes per matchup`);
  await crossPlay(
    episodes,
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
  );
  log("Cross-play complete. Saved weights/<type>-agent-v2");
} else {
  // self-play (the default). `mode` doubles as the ball type for convenience:
  //   npm run train -- sword 2000   OR   npm run train -- self sword 2000
  const typeArg = mode === "self" ? (process.argv[3] ?? "sword") : mode;
  const episodes = Number(
    (mode === "self" ? process.argv[4] : process.argv[3]) ?? 2000,
  );
  const targets = typeArg === "all" ? ALL_TYPES : [typeArg as BallType];
  for (const t of targets) {
    log(`Self-play: training ${t} for ${episodes} episodes...`);
    await selfPlay(
      t,
      episodes,
      `./weights/${t}-agent-v1`,
      `./public/weights/${t}-agent-v1`,
    );
    log(`Saved weights/${t}-agent-v1`);
  }
}

log("CLI done.");
