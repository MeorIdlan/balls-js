/**
 * A single independent bleed stack applied to a target Ball.
 *
 * Each dagger hit (orbit or thrown) spawns a new BleedInstance on the target.
 * Instances tick independently and expire after their duration. The damage per
 * tick is captured at creation time (base + bonus bleed at that moment) and is
 * never retroactively updated (see specs/starter_balls.md).
 */
export class BleedInstance {
  /** Damage applied on each tick boundary (base + bonus captured at spawn). */
  readonly damagePerTick: number;

  private readonly tickInterval: number;
  private readonly durationTicks: number;
  private elapsed = 0;
  private sinceLastTick = 0;

  constructor(damagePerTick: number, tickInterval: number, durationTicks: number) {
    this.damagePerTick = damagePerTick;
    this.tickInterval = tickInterval;
    this.durationTicks = durationTicks;
  }

  /** True once the instance has run for its full duration. */
  get expired(): boolean {
    return this.elapsed >= this.durationTicks;
  }

  /**
   * Advance the bleed by one game tick.
   * @returns the damage dealt this tick (0 unless a tick boundary is crossed).
   */
  tick(): number {
    if (this.expired) return 0;
    this.elapsed += 1;
    this.sinceLastTick += 1;
    if (this.sinceLastTick >= this.tickInterval) {
      this.sinceLastTick = 0;
      return this.damagePerTick;
    }
    return 0;
  }
}
