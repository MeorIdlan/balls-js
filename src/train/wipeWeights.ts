import { existsSync, rmSync } from "node:fs";

/**
 * Wipe trained weights from both the training artifacts directory (weights/)
 * and the browser-served public directory (public/weights/).
 *
 * Usage:
 *   npm run wipe-weights                 # wipe all balls, all stages
 *   npm run wipe-weights -- --ball sword # wipe only sword
 *   npm run wipe-weights -- --ball all   # explicit: wipe all
 *
 * Stages wiped: v1 (dummy training) and v2 (cross-play).
 */

const ALL_TYPES = ["sword", "shield", "dagger"] as const;
const WEIGHT_ROOTS = ["./weights", "./public/weights"] as const;
const STAGES = ["v1", "v2"] as const;

// Parse --ball <type> from argv. Accepts both "--ball sword" and "--ball=sword".
const argv = process.argv.slice(2);
let ballArg: string | undefined;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--ball" && argv[i + 1]) {
    ballArg = argv[i + 1];
    break;
  }
  const match = argv[i].match(/^--ball=(.+)$/);
  if (match) {
    ballArg = match[1];
    break;
  }
}

const targets = !ballArg || ballArg === "all" ? [...ALL_TYPES] : [ballArg];

let removed = 0;

for (const root of WEIGHT_ROOTS) {
  for (const type of targets) {
    for (const stage of STAGES) {
      const dir = `${root}/${type}-agent-${stage}`;
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
        console.log(`Removed ${dir}`);
        removed++;
      }
    }
  }
}

if (removed === 0) {
  console.log("Nothing to remove — no matching weight directories found.");
} else {
  console.log(
    `Done. Removed ${removed} director${removed === 1 ? "y" : "ies"}.`,
  );
}
