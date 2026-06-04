import type { BallType } from "../types";
export { STATE_VECTOR_SIZE } from "../types";

/**
 * Central configuration for Ball Battle.
 *
 * Every tunable numeric value lives here as a named constant — nothing is
 * hardcoded inline elsewhere (see specs). Values marked TBD in the specs are
 * given reasonable starting values here and should be tuned during play/training.
 */

// ---------------------------------------------------------------------------
// Arena & physics
// ---------------------------------------------------------------------------

export const ARENA = {
  /** Arena width in pixels. */
  width: 960,
  /** Arena height in pixels. */
  height: 720,
  /** Wall thickness for the enclosing static bodies. */
  wallThickness: 60,
  /** Restitution (bounciness) of arena walls. */
  wallRestitution: 1.0,
} as const;

export const PHYSICS = {
  /** Gravity in the y direction (downwards positive). */
  gravityY: 0.6,
  /** Restitution applied to ball bodies (elastic collisions). */
  ballRestitution: 1.0,
  /** Frictionless arena — movement is purely physics-driven. */
  friction: 0,
  frictionAir: 0,
  /** Speed used to normalise velocity into the -1..1 state range. */
  maxSpeed: 30,
  /** Fixed simulation tick rate (ticks per second). */
  tickRate: 60,
  /** Magnitude of the random initial velocity given at spawn. */
  spawnSpeed: 12,
} as const;

/** Fixed milliseconds per tick derived from the tick rate. */
export const MS_PER_TICK = 1000 / PHYSICS.tickRate;

// ---------------------------------------------------------------------------
// Per-ball configuration
// ---------------------------------------------------------------------------

export interface SwordParams {
  /** Passive damage dealt when the sword hitbox contacts the opponent. */
  passiveContactDamage: number;
  /** Base damage of a single combo arc swing. */
  comboArcDamage: number;
  /** Base damage of the final forward thrust. */
  thrustDamage: number;
  /** Bonus damage added to the accumulator per successful combo hit. */
  bonusDamagePerHit: number;
  /** Number of wide arc swings before the thrust. */
  arcSwings: number;
  /** Combo cooldown in ticks. */
  comboCooldownTicks: number;
  /** Half-angle (radians) of the wide arc swing hitbox in front of the ball. */
  arcHalfAngle: number;
  /** Reach of the sword hitbox beyond the ball radius. */
  reach: number;
}

export interface ShieldParams {
  /** Flat base reduction at blockCount = 0 (0 = formula starts from zero). */
  baseReduction: number;
  /** Asymptotic cap — reduction approaches but never reaches this. */
  asymptoticCap: number;
  /** Tuning constant k; chosen so ~50% is reached near 10-15 blocks. */
  scalingK: number;
  /** Special ability duration in ticks. */
  specialDurationTicks: number;
  /** Flat reduction while the special is active (lower than passive value). */
  specialReduction: number;
  /** Passive shield arc half-width in radians. */
  passiveArcHalfWidth: number;
  /** Special-mode shield arc half-width in radians (wider). */
  specialArcHalfWidth: number;
  /** Special cooldown in ticks. */
  specialCooldownTicks: number;
}

export interface DaggerParams {
  /** Base contact damage per orbit dagger hit. */
  orbitContactDamage: number;
  /** Base bleed damage per tick per instance. */
  baseBleedPerTick: number;
  /** Bonus bleed damage added to the accumulator per dagger hit. */
  bonusBleedPerHit: number;
  /** Ticks between bleed damage applications. */
  bleedTickInterval: number;
  /** Total duration of a single bleed instance in ticks. */
  bleedDurationTicks: number;
  /** Orbit radius beyond the ball centre. */
  orbitRadius: number;
  /** Orbit rotation speed in radians per tick. */
  orbitSpeed: number;
  /** Number of daggers spawned per throw. */
  daggersPerThrow: number;
  /** Half-width (radians) of the thrown arc spread. */
  throwArcHalfWidth: number;
  /** Base damage of a thrown dagger on opponent contact. */
  thrownDamage: number;
  /** Throw ability cooldown in ticks. */
  throwCooldownTicks: number;
  /** Speed of a thrown dagger in pixels per tick. */
  thrownSpeed: number;
}

export interface BallConfig {
  readonly type: BallType;
  readonly actionSpaceSize: number;
  readonly maxHealth: number;
  readonly radius: number;
  readonly mass: number;
  readonly sword?: SwordParams;
  readonly shield?: ShieldParams;
  readonly dagger?: DaggerParams;
}

export const BALL_CONFIGS: Record<BallType, BallConfig> = {
  sword: {
    type: "sword",
    actionSpaceSize: 4, // 0 wait, 1 combo, 2-3 reserved
    maxHealth: 100,
    radius: 24,
    mass: 5,
    sword: {
      passiveContactDamage: 3,
      comboArcDamage: 6,
      thrustDamage: 10,
      bonusDamagePerHit: 1.5,
      arcSwings: 3,
      comboCooldownTicks: 90,
      arcHalfAngle: Math.PI / 3, // 60° half-angle → 120° sweep
      reach: 28,
    },
  },
  shield: {
    type: "shield",
    actionSpaceSize: 10, // masked per mode
    maxHealth: 120,
    radius: 26,
    mass: 6,
    shield: {
      baseReduction: 0,
      asymptoticCap: 0.8,
      // k chosen so 0.8*(1-e^{-k*12}) ≈ 0.4 (50% of cap) → k ≈ 0.0578
      scalingK: 0.06,
      specialDurationTicks: 120,
      specialReduction: 0.3,
      passiveArcHalfWidth: Math.PI / 4, // 45° half → 90° arc
      specialArcHalfWidth: Math.PI / 2, // 90° half → 180° arc
      specialCooldownTicks: 240,
    },
  },
  dagger: {
    type: "dagger",
    actionSpaceSize: 9, // 0 wait, 1-8 throw at 8 angles
    maxHealth: 90,
    radius: 22,
    mass: 4,
    dagger: {
      orbitContactDamage: 2,
      baseBleedPerTick: 1,
      bonusBleedPerHit: 0.5,
      bleedTickInterval: 30, // every 0.5s at 60fps
      bleedDurationTicks: 180, // 3s
      orbitRadius: 34,
      orbitSpeed: 0.12,
      daggersPerThrow: 5,
      throwArcHalfWidth: Math.PI / 4, // 90° total arc
      thrownDamage: 4,
      throwCooldownTicks: 75,
      thrownSpeed: 16,
    },
  },
};

export function getBallConfig(type: BallType): BallConfig {
  return BALL_CONFIGS[type];
}

// ---------------------------------------------------------------------------
// DQN hyperparameters (see specs/dqn.md)
// ---------------------------------------------------------------------------

export const DQN = {
  stateSize: 18,
  hiddenUnits: 128,
  learningRate: 0.001,
  gamma: 0.99,
  replayBufferSize: 50_000,
  minReplayFill: 1_000,
  batchSize: 64,
  /** Sync target network from online network every N training steps. */
  targetSyncInterval: 750,
  epsilonStart: 1.0,
  epsilonEnd: 0.05,
  /** Episodes over which epsilon decays from start to end. */
  epsilonDecayEpisodes: 8_000,
} as const;

/** Terminal rewards shared by all ball types. */
export const TERMINAL_REWARD = {
  win: 10.0,
  loss: -10.0,
} as const;

/** Eight discretised angle buckets (radians) used for shield/dagger aiming. */
export const ANGLE_BUCKETS: readonly number[] = [
  0,
  Math.PI / 4,
  Math.PI / 2,
  (3 * Math.PI) / 4,
  Math.PI,
  (5 * Math.PI) / 4,
  (3 * Math.PI) / 2,
  (7 * Math.PI) / 4,
];
