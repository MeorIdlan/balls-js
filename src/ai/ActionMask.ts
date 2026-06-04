import type { BallConfig } from "../config/BallConfig";

/**
 * Per-ball, per-mode action masking (see specs/dqn.md).
 *
 * Returns a boolean array the size of the ball's action space where `true`
 * marks a valid action. Only Shield has mode-dependent masking; Sword and
 * Dagger have all actions valid at all times.
 */
export function actionMask(
  config: BallConfig,
  isInShieldSpecial: boolean,
): boolean[] {
  const size = config.actionSpaceSize;
  if (config.type !== "shield") {
    return new Array(size).fill(true);
  }
  const mask = new Array<boolean>(size).fill(false);
  if (isInShieldSpecial) {
    // 0-1 masked, 2-9 (the 8 aim buckets) valid
    for (let i = 2; i < size; i++) mask[i] = true;
  } else {
    // 0 wait, 1 activate special; 2-9 masked
    mask[0] = true;
    mask[1] = true;
  }
  return mask;
}

/**
 * Apply a mask to raw Q-values, forcing invalid actions to -Infinity so they
 * can never be selected by an argmax. Must be applied before BOTH argmax and
 * random exploration sampling.
 */
export function applyMask(q: readonly number[], mask: readonly boolean[]): number[] {
  return q.map((value, i) => (mask[i] ? value : -Infinity));
}

/** Indices of currently-valid actions (used for masked random exploration). */
export function validActionIndices(mask: readonly boolean[]): number[] {
  const indices: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) indices.push(i);
  return indices;
}
