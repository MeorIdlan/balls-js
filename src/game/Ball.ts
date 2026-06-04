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

  /** Shield special mode flags. */
  isInShieldSpecial = false;
  private shieldSpecialTicksRemaining = 0;
  /** Current decoupled shield aim angle (radians), used while in special mode. */
  shieldAngle = 0;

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
   * Special: a fixed lower reduction traded for wider coverage.
   */
  shieldReduction(): number {
    const s = this.config.shield;
    if (!s) return 0;
    if (this.isInShieldSpecial) return s.specialReduction;
    return s.baseReduction + (s.asymptoticCap - s.baseReduction) * (1 - Math.exp(-s.scalingK * this.blockCount));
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
    this.isInShieldSpecial = false;
    this.shieldSpecialTicksRemaining = 0;
    this.shieldAngle = 0;
  }
}
