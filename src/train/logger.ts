import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

let logPath: string | null = null;

/**
 * Call once at startup to point the logger at a timestamped file under ./logs/.
 * Every subsequent log() call writes to console AND that file synchronously, so
 * even a hard WSL OOM kill leaves a complete record on disk.
 */
export function initLogger(tag = "train"): string {
  mkdirSync("./logs", { recursive: true });
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  logPath = join("./logs", `${tag}-${ts}.log`);
  const header = `=== Training log: ${tag} — ${new Date().toISOString()} ===\n`;
  appendFileSync(logPath, header);
  return logPath;
}

/** Write a timestamped line to console and the log file. */
export function log(msg: string): void {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log(line);
  if (logPath) {
    try {
      appendFileSync(logPath, line + "\n");
    } catch {
      // ignore — file write failures should never crash training
    }
  }
}

/**
 * Log Node.js process memory (heap + RSS). Use this to watch for growth that
 * precedes a crash; RSS is the most reliable indicator of native memory pressure.
 */
export function logMemory(label: string): void {
  const m = process.memoryUsage();
  const mb = (n: number) => (n / 1_048_576).toFixed(0) + "MB";
  log(`[${label}] memory: heapUsed=${mb(m.heapUsed)} heapTotal=${mb(m.heapTotal)} rss=${mb(m.rss)} external=${mb(m.external)}`);
}
