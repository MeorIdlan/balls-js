import type { BallConfig } from "../config/BallConfig";
import { BleedInstance } from "./BleedInstance";

/**
 * Minimal physics state read from / written to the Matter.js body.
 * Kept as a plain interface so game logic is testable without a physics engine.
 */
export interface BodyState {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

// ---------------------------------------------------------------------------
// Sword combo state machine types
// ---------------------------------------------------------------------------

/**
 * A single phase in the sword combo timeline.
 *  - prepare: move the sword from centre to the first arc end (no damage)
 *  - slash:   sweep the sword from one arc end to the other (damage on entry)
 *  - pause:   hold the sword at the arc end between slash groups (no damage)
 *  - return:  move the sword from the arc end back to centre (no damage)
 *  - thrust:  launch the ball forward (rectangle hit + dash), ends the combo
 */
export type ComboPhaseKind =
  | "prepare"
  | "slash"
  | "pause"
  | "return"
  | "thrust";

export interface ComboPhase {
  readonly kind: ComboPhaseKind;
  /** Duration in ticks (ignored for "thrust" which is instant). */
  readonly ticks: number;
  /** Sword angle (radians) at the start of this phase. */
  readonly fromAngle: number;
  /** Sword angle (radians) at the end of this phase. */
  readonly toAngle: number;
}

/**
 * A ball entity: health, weapon/ability state, persistent bonus accumulators,
 * shield block count, and the list of bleed instances currently afflicting it.
 *
 * Bonus accumulators, blockCount and the bleed list live HERE (on the ball),
 * never on the DQN agent. They reset on match end (see specs).
 *
 * The ball never receives movement input — its BodyState mirrors physics output.
 */
export class Ball {
  readonly config: BallConfig;
  readonly body: BodyState;

  health: number;

  /** Persistent bonus damage added to all of this ball's damage sources. */
  bonusDamage = 0;
  /** Persistent bonus bleed applied to future bleed instances this ball spawns. */
  bonusBleedDamage = 0;
  /** Successful shield blocks this match — drives the asymptotic reduction curve. */
  blockCount = 0;

  /** Bleed instances afflicting THIS ball (it is the target). */
  private bleeds: BleedInstance[] = [];

  /** Ticks remaining until ability 1 is ready (0 = ready). */
  ability1CooldownTicks = 0;

  // -- sword combo state machine -------------------------------------------

  /** Whether a sword combo is currently executing (ball is locked). */
  comboActive = false;
  /** Facing direction locked at combo initiation (radians) — the chosen aim. */
  comboFacing = 0;
  /** Ordered list of phases making up the current combo. */
  comboPhases: ComboPhase[] = [];
  /** Index of the currently executing phase in comboPhases. */
  comboPhaseIdx = 0;
  /** Ticks remaining in the current ticking phase. */
  comboPhaseTicks = 0;
  /** Total ticks of the current phase (for render interpolation). */
  comboPhaseTotalTicks = 0;
  /** Current sword visual angle (radians) — interpolated across the phase. */
  comboSwordAngle = 0;

  /** Kind of the currently executing combo phase, or null when idle. */
  get comboPhaseKind(): ComboPhaseKind | null {
    if (!this.comboActive) return null;
    return this.comboPhases[this.comboPhaseIdx]?.kind ?? null;
  }

  /** Shield special mode flags. */
  isInShieldSpecial = false;
  /** Ticks remaining in shield special mode (0 when inactive). */
  shieldSpecialTicksRemaining = 0;
  /** Current decoupled shield aim angle (radians), used while in special mode. */
  shieldAngle = 0;
  /**
   * Whether the opponent is currently overlapping this shield's hitbox. The
   * shield deals contact damage only on entry (false→true); it does not keep
   * dealing damage while the opponent stays inside. Reset on exit.
   */
  shieldContactActive = false;

  /**
   * Whether the learner is currently overlapping this dummy's body. Mirrors
   * shieldContactActive — damage + penalty fire only on entry, not every tick.
   */
  dummyContactActive = false;

  constructor(config: BallConfig, body: BodyState) {
    this.config = config;
    this.body = body;
    this.health = config.maxHealth;
  }

  get alive(): boolean {
    return this.health > 0;
  }

  get activeBleedCount(): number {
    return this.bleeds.length;
  }

  /** Sum of damagePerTick across all non-expired bleed instances (per game tick). */
  get totalBleedDps(): number {
    return this.bleeds.reduce(
      (sum, b) => sum + (b.expired ? 0 : b.damagePerTick),
      0,
    );
  }

  // -- damage & bonuses ------------------------------------------------------

  /** Apply raw damage directly to health (shield reduction handled by caller). */
  takeDamage(amount: number): void {
    if (amount <= 0) return;
    this.health = Math.max(0, this.health - amount);
  }

  addBonusDamage(amount: number): void {
    this.bonusDamage += amount;
  }

  addBonusBleed(amount: number): void {
    this.bonusBleedDamage += amount;
  }

  // -- shield ----------------------------------------------------------------

  /** Register a successful block, advancing the asymptotic reduction curve. */
  registerBlock(): void {
    this.blockCount += 1;
  }

  /**
   * Current damage reduction fraction (0..cap).
   * Passive: base + (cap - base) * (1 - e^{-k * blockCount}).
   * Special: the current passive value lowered by `specialReductionPenalty`
   * (traded for wider coverage). The special never raises reduction above its
   * current passive value.
   */
  shieldReduction(): number {
    const s = this.config.shield;
    if (!s) return 0;
    const passive =
      s.baseReduction +
      (s.asymptoticCap - s.baseReduction) *
        (1 - Math.exp(-s.scalingK * this.blockCount));
    if (this.isInShieldSpecial) {
      return passive * (1 - s.specialReductionPenalty);
    }
    return passive;
  }

  enterShieldSpecial(): void {
    const s = this.config.shield;
    if (!s) return;
    this.isInShieldSpecial = true;
    this.shieldSpecialTicksRemaining = s.specialDurationTicks;
  }

  // -- bleeds ----------------------------------------------------------------

  addBleed(instance: BleedInstance): void {
    this.bleeds.push(instance);
  }

  /** Tick all bleed instances, apply summed damage, prune expired. Returns dmg. */
  tickBleeds(): number {
    let total = 0;
    for (const bleed of this.bleeds) {
      total += bleed.tick();
    }
    if (total > 0) this.takeDamage(total);
    this.bleeds = this.bleeds.filter((b) => !b.expired);
    return total;
  }

  // -- cooldowns / timers ----------------------------------------------------

  setAbility1Cooldown(ticks: number): void {
    this.ability1CooldownTicks = ticks;
  }

  /** True if ability 1 can be fired this tick. */
  get ability1Ready(): boolean {
    return this.ability1CooldownTicks <= 0;
  }

  /** Advance all per-tick timers (cooldowns and special-mode duration). */
  tickCooldowns(): void {
    if (this.ability1CooldownTicks > 0) this.ability1CooldownTicks -= 1;
    if (this.isInShieldSpecial) {
      this.shieldSpecialTicksRemaining -= 1;
      if (this.shieldSpecialTicksRemaining <= 0) {
        this.isInShieldSpecial = false;
        this.shieldSpecialTicksRemaining = 0;
      }
    }
  }

  // -- lifecycle -------------------------------------------------------------

  /** Reset all match-scoped state. Called at the start of every match. */
  resetForMatch(): void {
    this.health = this.config.maxHealth;
    this.bonusDamage = 0;
    this.bonusBleedDamage = 0;
    this.blockCount = 0;
    this.bleeds = [];
    this.ability1CooldownTicks = 0;
    this.comboActive = false;
    this.comboFacing = 0;
    this.comboPhases = [];
    this.comboPhaseIdx = 0;
    this.comboPhaseTicks = 0;
    this.comboPhaseTotalTicks = 0;
    this.comboSwordAngle = 0;
    this.isInShieldSpecial = false;
    this.shieldSpecialTicksRemaining = 0;
    this.shieldAngle = 0;
    this.shieldContactActive = false;
    this.dummyContactActive = false;
  }
}
