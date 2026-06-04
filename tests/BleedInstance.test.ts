import { describe, it, expect } from "vitest";
import { BleedInstance } from "../src/game/BleedInstance";

describe("BleedInstance", () => {
  it("deals damage only on tick-interval boundaries", () => {
    const bleed = new BleedInstance(2, 3, 9); // 2 dmg every 3 ticks, lasts 9
    expect(bleed.tick()).toBe(0); // tick 1
    expect(bleed.tick()).toBe(0); // tick 2
    expect(bleed.tick()).toBe(2); // tick 3 -> boundary
    expect(bleed.tick()).toBe(0); // tick 4
  });

  it("expires after its duration elapses", () => {
    const bleed = new BleedInstance(5, 1, 3);
    expect(bleed.expired).toBe(false);
    bleed.tick();
    bleed.tick();
    bleed.tick();
    expect(bleed.expired).toBe(true);
  });

  it("stops dealing damage once expired", () => {
    const bleed = new BleedInstance(5, 1, 2);
    expect(bleed.tick()).toBe(5);
    expect(bleed.tick()).toBe(5);
    expect(bleed.expired).toBe(true);
    expect(bleed.tick()).toBe(0);
  });

  it("captures the bonus-inclusive damage at creation time", () => {
    const bleed = new BleedInstance(7.5, 2, 4);
    expect(bleed.damagePerTick).toBe(7.5);
  });
});
