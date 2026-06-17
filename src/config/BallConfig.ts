import type { BallType, DummyMode } from "../types";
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
  /**
   * Floor-rescue (dummy matches only): bottom fraction of the arena that counts
   * as the "stuck zone". A ball whose centre is below this line AND whose
   * vertical speed is below floorRescueVyThreshold gets an upward kick.
   */
  floorRescueZone: 0.82,
  /** |vy| below this value (px/tick) triggers the floor rescue. */
  floorRescueVyThreshold: 3,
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
  /**
   * Number of arc-swing groups in the combo.
   * Groups alternate in slash count: 1, 2, 1, 2, … so arcSwings=3 → [1,2,1].
   */
  arcSwings: number;
  /** Combo cooldown in ticks. */
  comboCooldownTicks: number;
  /**
   * Half-angle (radians) of the wide combo arc swing — the swing sweeps the
   * full ±arcHalfAngle span, so the total arc length is 2·arcHalfAngle.
   * Also used for SLASH damage detection.
   */
  arcHalfAngle: number;
  /**
   * Inner radius (px from ball centre) of the slash arc hitbox band.
   * Together with arcOuterOffset this defines the annular slash wedge.
   */
  arcInnerOffset: number;
  /** Outer radius (px from ball centre) of the slash arc hitbox band. */
  arcOuterOffset: number;
  /**
   * Distance (px) the ball drifts forward along the combo aim direction over
   * the course of a single slash. Spread evenly across the slash's ticks.
   */
  slashAdvanceDistance: number;

  // -- rectangle hitbox (passive contact + thrust) --
  /** Length of the rectangle hitbox (along the sword axis). */
  hitboxLength: number;
  /** Width of the rectangle hitbox (perpendicular to sword axis). */
  hitboxWidth: number;
  /** Distance from ball centre to the near edge of the rectangle hitbox. */
  hitboxOffset: number;

  // -- combo timing --
  /** Ticks to move the sword from centre to the first arc end (prepare). */
  prepareTicks: number;
  /** Ticks for each slash sweep from one arc end to the other. */
  slashTicks: number;
  /** Ticks the combo pauses between slash groups (sword held at the arc end). */
  slashPauseTicks: number;
  /** Ticks to return the sword from the arc end back to centre before the thrust. */
  returnTicks: number;
  /** Forward launch speed (px/tick) applied to the ball on the thrust. */
  thrustDashSpeed: number;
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
  /**
   * Fraction by which the current passive reduction is lowered while the
   * special is active. Applied multiplicatively: the special reduction equals
   * `passiveCurve * (1 - specialReductionPenalty)`. The special never raises
   * the reduction above its current passive value.
   */
  specialReductionPenalty: number;
  /** Damage dealt when the shield arc hitbox contacts the opponent. */
  contactDamage: number;
  /** Passive shield arc half-width in radians. */
  passiveArcHalfWidth: number;
  /** Special-mode shield arc half-width in radians (wider). */
  specialArcHalfWidth: number;
  /** Special cooldown in ticks. */
  specialCooldownTicks: number;

  // -- hitbox geometry (affects rendering) --
  /** Distance from ball centre where the arc band starts (inner radius, px). */
  arcOffset: number;
  /** Thickness of the shield arc band, extending outward from arcOffset (px). */
  arcThickness: number;
}

export interface DummyParams {
  /** Movement behaviour: static (centre), circle (orbit), or free (physics). */
  mode: DummyMode;
  /** Radius (px) of the circular orbit path (circle mode only). */
  circleRadius: number;
  /** Angular speed (radians/tick) for circular orbit. */
  circleAngularSpeed: number;
  /**
   * Gravity scaling for free mode (0 = weightless, 1 = full gravity).
   * Applied as a per-tick counter-force since Matter has no per-body gravity.
   */
  gravityScale: number;
  /** HP damage dealt to the learner on contact-entry (clamped so learner stays ≥1 HP). */
  contactDamage: number;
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
  /** Length of each orbiting dagger rectangle (px). */
  orbitDaggerLength: number;
  /** Width of each orbiting dagger rectangle (px). */
  orbitDaggerWidth: number;
  /** Number of daggers spawned per throw. */
  daggersPerThrow: number;
  /** Half-width (radians) of the thrown arc spread. */
  throwArcHalfWidth: number;
  /** Base damage of a thrown dagger on opponent contact. */
  thrownDamage: number;
  /** Throw ability cooldown in ticks. */
  throwCooldownTicks: number;
  /** Travel speed of a thrown dagger in pixels per tick. */
  thrownSpeed: number;
  /** Length of each thrown dagger rectangle (px). */
  thrownDaggerLength: number;
  /** Width of each thrown dagger rectangle (px). */
  thrownDaggerWidth: number;
  /** Maximum ticks a thrown dagger lives before despawning. */
  thrownLifetimeTicks: number;
}

export interface BallConfig {
  readonly type: BallType | "dummy";
  readonly actionSpaceSize: number;
  readonly maxHealth: number;
  readonly radius: number;
  readonly mass: number;
  /** Primary color (hex number, e.g. 0x4aa3ff). Used when this ball is alone or is ball 1 in a mirror match. */
  readonly color: number;
  /** Alternate color used when two balls of the same type are selected (the second instance). */
  readonly altColor: number;
  readonly sword?: SwordParams;
  readonly shield?: ShieldParams;
  readonly dagger?: DaggerParams;
  readonly dummy?: DummyParams;
}

export const BALL_CONFIGS: Record<BallType, BallConfig> = {
  sword: {
    type: "sword",
    actionSpaceSize: 9, // 0 wait, 1-8 combo at 8 aim angles
    maxHealth: 100,
    radius: 24,
    mass: 5,
    color: 0x4aa3ff, // blue
    altColor: 0xe06020, // orange
    sword: {
      passiveContactDamage: 3,
      comboArcDamage: 6,
      thrustDamage: 10,
      bonusDamagePerHit: 1.5,
      arcSwings: 3,
      comboCooldownTicks: 300,
      arcHalfAngle: Math.PI / 3, // 60° half-angle → 120° sweep (slash detection)
      arcInnerOffset: 30, // band starts at the ball surface
      arcOuterOffset: 66, // band extends to 60 px from centre
      slashAdvanceDistance: 8, // ball drifts 8 px forward per slash
      // Rectangle hitbox (passive contact + thrust)
      hitboxLength: 36,
      hitboxWidth: 10,
      hitboxOffset: 30, // starts at ball centre
      // Combo timing
      prepareTicks: 10,
      slashTicks: 5,
      slashPauseTicks: 25,
      returnTicks: 15,
      thrustDashSpeed: 22,
    },
  },
  shield: {
    type: "shield",
    actionSpaceSize: 10, // masked per mode
    maxHealth: 120,
    radius: 26,
    mass: 6,
    color: 0x55dd88, // green
    altColor: 0xffcc44, // gold
    shield: {
      baseReduction: 0,
      asymptoticCap: 0.8,
      // k chosen so 0.8*(1-e^{-k*12}) ≈ 0.4 (50% of cap) → k ≈ 0.0578
      scalingK: 0.06,
      specialDurationTicks: 120,
      specialReductionPenalty: 0.2, // special lowers current reduction by 20%
      contactDamage: 4, // shield arc deals damage on contact
      passiveArcHalfWidth: Math.PI / 4, // 45° half → 90° arc
      specialArcHalfWidth: Math.PI / 2, // 90° half → 180° arc
      specialCooldownTicks: 240,
      // Hitbox geometry
      arcOffset: 30, // inner edge starts 30 px from centre
      arcThickness: 30, // band extends 30 px outward
    },
  },
  dagger: {
    type: "dagger",
    actionSpaceSize: 9, // 0 wait, 1-8 throw at 8 angles
    maxHealth: 90,
    radius: 22,
    mass: 4,
    color: 0xcc88ff, // purple
    altColor: 0xff5577, // pink
    dagger: {
      orbitContactDamage: 2,
      baseBleedPerTick: 0.3,
      bonusBleedPerHit: 0.2,
      bleedTickInterval: 30, // every 0.5s at 60fps
      bleedDurationTicks: 180, // 3s
      orbitRadius: 34,
      orbitSpeed: 0.1,
      orbitDaggerLength: 15,
      orbitDaggerWidth: 5,
      daggersPerThrow: 3,
      throwArcHalfWidth: Math.PI / 4, // 90° total arc
      thrownDamage: 4,
      throwCooldownTicks: 75,
      thrownSpeed: 16,
      thrownDaggerLength: 12,
      thrownDaggerWidth: 4,
      thrownLifetimeTicks: 120, // 2s at 60fps — enough to cross the arena
    },
  },
};

export function getBallConfig(type: BallType): BallConfig {
  return BALL_CONFIGS[type];
}

// ---------------------------------------------------------------------------
// Training dummy configuration
// ---------------------------------------------------------------------------

export const DUMMY = {
  maxHealth: 99_999,
  radius: 24,
  mass: 5,
  /** Default movement mode when none is specified. */
  defaultMode: "mixed" as DummyMode | "mixed",
  circleRadius: 180,
  circleAngularSpeed: 0.02,
  /** Fraction of normal gravity applied in free mode (0 = weightless, 1 = full). */
  gravityScale: 0.25,
  /** HP poke per contact-entry (learner is clamped at ≥1 HP so it can't die). */
  contactDamage: 0.1,
  /**
   * Reward penalty emitted to the learner per dummy contact-entry.
   * Type-agnostic (hits dagger too, which has no damageTaken penalty).
   * ~0.25 keeps it on par with the -0.3 wasted-ability penalty.
   */
  contactRewardPenalty: 0.25,
  /**
   * Hard tick cap per episode in dummy training (2 sim-minutes at 60 ticks/s).
   * Longer than the competitive cap (1_800) because neither ball can die —
   * every episode runs to this limit once the learner is actively engaging.
   */
  maxTicksPerEpisode: 7_200,
} as const;

export const DUMMY_CONFIG: BallConfig = {
  type: "dummy",
  actionSpaceSize: 1,
  maxHealth: DUMMY.maxHealth,
  radius: DUMMY.radius,
  mass: DUMMY.mass,
  color: 0x888888,
  altColor: 0x888888,
  dummy: {
    mode: "static",
    circleRadius: DUMMY.circleRadius,
    circleAngularSpeed: DUMMY.circleAngularSpeed,
    gravityScale: DUMMY.gravityScale,
    contactDamage: DUMMY.contactDamage,
  },
};

/**
 * Return a dummy config, optionally overriding its movement mode.
 * Pass "mixed" (or omit) to use the default "static" in the config object —
 * mixed-mode randomisation is handled by the training loop, not here.
 */
export function getDummyConfig(mode?: DummyMode): BallConfig {
  if (!mode) return DUMMY_CONFIG;
  return { ...DUMMY_CONFIG, dummy: { ...DUMMY_CONFIG.dummy!, mode } };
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

/** Headless training-loop tunables (see specs/dqn.md). */
export const TRAIN = {
  /** Take a gradient step every N ticks rather than every tick. */
  trainEveryTicks: 4,
  /** Hard cap on ticks per episode (30s at 60 ticks/s) to bound stalemates. */
  maxTicksPerEpisode: 1_800,
  /** End an episode early if neither ball deals damage for this many ticks. */
  stalemateTicks: 600,
  /** Run a greedy eval every N episodes during self/cross play. */
  evalInterval: 500,
  /** Number of greedy matches per eval. */
  evalMatches: 30,
  /** Use Double DQN target computation (online picks, target evaluates). */
  useDoubleDQN: true,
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
