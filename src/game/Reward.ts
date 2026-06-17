import type { BallConfig } from "../config/BallConfig";
import type { Ball } from "./Ball";
import { TERMINAL_REWARD, DUMMY } from "../config/BallConfig";

/**
 * Dense per-tick reward shaping (see specs/dqn.md). Rewards are a starting
 * point and meant to be tuned during training — the SHAPE matters more than the
 * exact magnitudes. Every ball receives a signal every tick, never sparse.
 *
 * `events` carries what happened to/around the ball this tick so the reward can
 * be computed without re-deriving combat outcomes.
 */
export interface TickEvents {
  damageDealt: number;
  damageTaken: number;
  /** Shield: fraction of an incoming hit absorbed this tick (0..1). */
  damageAbsorbedFraction: number;
  /** Sword: number of combo hits landed this tick. */
  comboHits: number;
  comboCompleted: boolean;
  /** Dagger: bleed damage dealt to opponent this tick. */
  bleedDamageDealt: number;
  /** Dagger: active bleed stacks on the opponent. */
  opponentBleedStacks: number;
  /** Ability fired while clearly out of range / on cooldown (wasted). */
  wastedAbility: boolean;
  /** Shield special active but blocked nothing this tick. */
  idleSpecial: boolean;
  /** Number of training-dummy contact-entry hits taken this tick. */
  dummyContactHits: number;
}

export function emptyEvents(): TickEvents {
  return {
    damageDealt: 0,
    damageTaken: 0,
    damageAbsorbedFraction: 0,
    comboHits: 0,
    comboCompleted: false,
    bleedDamageDealt: 0,
    opponentBleedStacks: 0,
    wastedAbility: false,
    idleSpecial: false,
    dummyContactHits: 0,
  };
}

const TERMINAL = TERMINAL_REWARD;

/**
 * Compute the per-tick reward for `ball` given this tick's `events` and the
 * terminal outcome (win/loss/ongoing).
 */
export function computeReward(
  config: BallConfig,
  events: TickEvents,
  outcome: "win" | "loss" | "ongoing",
): number {
  let r = 0;
  if (outcome === "win") r += TERMINAL.win;
  else if (outcome === "loss") r += TERMINAL.loss;

  // Type-agnostic dummy-contact penalty: applied to all ball types so every
  // learner (including dagger, which has no damageTaken term) learns mortality.
  r += -DUMMY.contactRewardPenalty * events.dummyContactHits;

  const normTaken = events.damageTaken / config.maxHealth;

  switch (config.type) {
    case "sword":
      r += 1.5 * events.comboHits;
      if (events.comboCompleted) r += 2.0;
      r += -1.5 * normTaken;
      if (events.wastedAbility) r += -0.3;
      break;
    case "shield":
      r += 1.0 * events.damageAbsorbedFraction;
      r += 0.3 * events.damageDealt; // credit shield-contact damage output
      r += -1.5 * normTaken;
      if (events.idleSpecial) r += -0.1;
      break;
    case "dagger":
      r += 0.5 * events.damageDealt; // per-hit credit (scaled by hit damage)
      r += 0.3 * events.bleedDamageDealt;
      r += 0.1 * events.opponentBleedStacks;
      if (events.wastedAbility) r += -0.3;
      break;
    case "dummy":
      break;
  }
  return r;
}

/** Terminal outcome for a ball given both balls' alive state. */
export function outcomeFor(
  self: Ball,
  opponent: Ball,
): "win" | "loss" | "ongoing" {
  if (!opponent.alive && self.alive) return "win";
  if (!self.alive) return "loss";
  return "ongoing";
}
