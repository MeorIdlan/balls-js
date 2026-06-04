import { describe, it, expect } from "vitest";
import { computeReward, emptyEvents } from "../src/game/Reward";
import { getBallConfig } from "../src/config/BallConfig";

describe("computeReward", () => {
  it("applies shared terminal rewards", () => {
    const e = emptyEvents();
    expect(computeReward(getBallConfig("sword"), e, "win")).toBeGreaterThanOrEqual(10);
    expect(computeReward(getBallConfig("dagger"), e, "loss")).toBeLessThanOrEqual(-10);
  });

  it("rewards sword combo hits and completion", () => {
    const e = emptyEvents();
    e.comboHits = 4;
    e.comboCompleted = true;
    const r = computeReward(getBallConfig("sword"), e, "ongoing");
    expect(r).toBeCloseTo(1.5 * 4 + 2.0);
  });

  it("rewards shield for absorbing and penalises idle special", () => {
    const e = emptyEvents();
    e.damageAbsorbedFraction = 0.5;
    e.idleSpecial = true;
    const r = computeReward(getBallConfig("shield"), e, "ongoing");
    expect(r).toBeCloseTo(1.0 * 0.5 - 0.1);
  });

  it("rewards dagger bleed and stacks, penalises wasted throws", () => {
    const e = emptyEvents();
    e.bleedDamageDealt = 2;
    e.opponentBleedStacks = 3;
    e.wastedAbility = true;
    const r = computeReward(getBallConfig("dagger"), e, "ongoing");
    expect(r).toBeCloseTo(0.3 * 2 + 0.1 * 3 - 0.3);
  });
});
