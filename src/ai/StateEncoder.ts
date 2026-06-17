import type { Ball } from "../game/Ball";
import type { BallConfig } from "../config/BallConfig";
import { ARENA, PHYSICS } from "../config/BallConfig";
import type { StateVector } from "../types";

const ARENA_DIAGONAL = Math.hypot(ARENA.width, ARENA.height);

/** Clamp a value into [lo, hi]. */
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** The cooldown length (ticks) of a ball's primary ability, for normalisation. */
export function ability1CooldownMax(config: BallConfig): number {
  if (config.sword) return config.sword.comboCooldownTicks;
  if (config.shield) return config.shield.specialCooldownTicks;
  if (config.dagger) return config.dagger.throwCooldownTicks;
  return 1;
}

/**
 * Encode the game state from `self`'s perspective into the fixed 20-value
 * normalised StateVector. All values are clamped into their declared ranges so
 * raw pixel magnitudes never dominate the network.
 *
 * The opponent's ball TYPE is never encoded — only observable signals.
 */
export function encodeState(self: Ball, opponent: Ball): StateVector {
  const maxV = PHYSICS.maxSpeed;

  const sx = self.body.x;
  const sy = self.body.y;
  const ox = opponent.body.x;
  const oy = opponent.body.y;

  const dx = ox - sx;
  const dy = oy - sy;
  const dist = Math.hypot(dx, dy) || 1e-6;
  const dirX = dx / dist;
  const dirY = dy / dist;

  // closingSpeed positive = converging: rate distance decreases.
  const relVX = self.body.vx - opponent.body.vx;
  const relVY = self.body.vy - opponent.body.vy;
  const closing = clamp((relVX * dirX + relVY * dirY) / (2 * maxV), -1, 1);

  const selfCdMax = ability1CooldownMax(self.config);
  const oppCdMax = ability1CooldownMax(opponent.config);

  return [
    // self
    clamp(sx / ARENA.width, 0, 1),
    clamp(sy / ARENA.height, 0, 1),
    clamp(self.body.vx / maxV, -1, 1),
    clamp(self.body.vy / maxV, -1, 1),
    clamp(self.health / self.config.maxHealth, 0, 1),
    clamp(self.ability1CooldownTicks / selfCdMax, 0, 1),
    self.comboActive ? 1 : 0, // self combo-lock flag
    self.isInShieldSpecial ? 1 : 0, // self in shield special
    // opponent
    clamp(ox / ARENA.width, 0, 1),
    clamp(oy / ARENA.height, 0, 1),
    clamp(opponent.body.vx / maxV, -1, 1),
    clamp(opponent.body.vy / maxV, -1, 1),
    clamp(opponent.health / opponent.config.maxHealth, 0, 1),
    clamp(opponent.ability1CooldownTicks / oppCdMax, 0, 1),
    opponent.comboActive ? 1 : 0, // opponent combo-lock flag
    opponent.isInShieldSpecial ? 1 : 0,
    // derived
    clamp(dist / ARENA_DIAGONAL, 0, 1),
    closing,
    dirX,
    dirY,
  ];
}
