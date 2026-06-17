// Register the Node.js TF backend before any other TF.js import executes.
import "@tensorflow/tfjs-node";
import type { BallType, DummyMode } from "../types";
import { existsSync } from "node:fs";
import { dummyTraining } from "./dummyTraining";
import { crossPlay } from "./crossPlay";
import { initLogger, log } from "./logger";

/**
 * Headless training CLI entry. Always runs when invoked (it is only ever used as
 * an entry point), so it needs no "is-main" guard — which is unreliable under
 * vite-node anyway. Positional args are read from argv[2:], which is consistent
 * under both `node` and `vite-node`.
 *
 *   npm run train -- <type|all> [episodes] [mode]    (dummy training → v1)
 *   npm run train -- dummy <type|all> [episodes] [mode]
 *   npm run train -- cross [episodesPerMatchup]       (cross-play → v2)
 *
 * mode is one of: static | circle | free | mixed (default: mixed)
 *
 * Defaults to dummy-training the sword in mixed mode if no args are given.
 *
 * After training, metadata.json is written alongside model files in BOTH
 * the training artifacts dir (weights/) and the public browser dir (public/weights/).
 */
const ALL_TYPES: BallType[] = ["sword", "shield", "dagger"];
const VALID_MODES = new Set<string>(["static", "circle", "free", "mixed"]);

const mode = process.argv[2] ?? "sword";

const logFile = initLogger(`cli-${mode}`);
log(`Training CLI started. Mode="${mode}" logFile="${logFile}"`);
log(`Node ${process.version} pid=${process.pid}`);
log(`argv: ${process.argv.slice(2).join(" ")}`);

if (mode === "cross") {
  const episodes = Number(process.argv[3] ?? 2000);
  log(`Cross-play: ${episodes} episodes per matchup`);
  await crossPlay(
    episodes,
    // Warm-start priority: v2 checkpoint (partial previous run) → v1 dummy training → scratch.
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
  // Dummy training (the default). `mode` doubles as the ball type for convenience:
  //   npm run train -- sword 2000          → dummy-train sword, mixed modes
  //   npm run train -- sword 2000 circle   → fixed circle mode
  //   npm run train -- dummy sword 2000    → same as above (explicit keyword)
  //   npm run train -- all 2000            → all three types
  const isDummyKeyword = mode === "dummy";
  const typeArg = isDummyKeyword ? (process.argv[3] ?? "sword") : mode;
  const episodesArg = isDummyKeyword ? process.argv[4] : process.argv[3];
  const modeArg = isDummyKeyword ? process.argv[5] : process.argv[4];
  const episodes = Number(episodesArg ?? 2000);
  const dummyMode: DummyMode | "mixed" = (modeArg && VALID_MODES.has(modeArg))
    ? (modeArg as DummyMode | "mixed")
    : "mixed";

  const targets = typeArg === "all" ? ALL_TYPES : [typeArg as BallType];
  for (const t of targets) {
    log(`Dummy training: training ${t} for ${episodes} episodes (mode=${dummyMode})...`);
    await dummyTraining(
      t,
      episodes,
      `./weights/${t}-agent-v1`,
      `./public/weights/${t}-agent-v1`,
      dummyMode,
    );
    log(`Saved weights/${t}-agent-v1`);
  }
}

log("CLI done.");
