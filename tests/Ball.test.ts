import { describe, it, expect } from "vitest";
import { Ball } from "../src/game/Ball";
import { BleedInstance } from "../src/game/BleedInstance";
import { getBallConfig } from "../src/config/BallConfig";

function makeBall(type: "sword" | "shield" | "dagger") {
  return new Ball(getBallConfig(type), { x: 0, y: 0, vx: 0, vy: 0 });
}

describe("Ball", () => {
  it("starts at full health and alive", () => {
    const b = makeBall("sword");
    expect(b.health).toBe(getBallConfig("sword").maxHealth);
    expect(b.alive).toBe(true);
  });

  it("clamps health at zero and reports death", () => {
    const b = makeBall("dagger");
    b.takeDamage(1000);
    expect(b.health).toBe(0);
    expect(b.alive).toBe(false);
  });

  it("accumulates bonus damage and bonus bleed", () => {
    const b = makeBall("sword");
    b.addBonusDamage(1.5);
    b.addBonusDamage(1.5);
    expect(b.bonusDamage).toBe(3);
    b.addBonusBleed(0.5);
    expect(b.bonusBleedDamage).toBe(0.5);
  });

  describe("shield reduction", () => {
    it("is the base value at zero blocks", () => {
      const b = makeBall("shield");
      expect(b.shieldReduction()).toBeCloseTo(
        getBallConfig("shield").shield!.baseReduction,
      );
    });

    it("increases with block count but never reaches the cap", () => {
      const b = makeBall("shield");
      for (let i = 0; i < 100; i++) b.registerBlock();
      const r = b.shieldReduction();
      expect(r).toBeGreaterThan(0.5);
      expect(r).toBeLessThan(0.8);
    });

    it("lowers the current passive reduction by the special penalty", () => {
      const b = makeBall("shield");
      for (let i = 0; i < 50; i++) b.registerBlock();
      const passive = b.shieldReduction();
      b.enterShieldSpecial();
      const penalty = getBallConfig("shield").shield!.specialReductionPenalty;
      expect(b.shieldReduction()).toBeCloseTo(passive * (1 - penalty));
      // The special never raises reduction above the current passive value.
      expect(b.shieldReduction()).toBeLessThan(passive);
    });
  });

  describe("bleeds", () => {
    it("ticks bleed instances, applies damage, and removes expired", () => {
      const b = makeBall("sword");
      const startHp = b.health;
      b.addBleed(new BleedInstance(5, 1, 2));
      const dealt1 = b.tickBleeds();
      expect(dealt1).toBe(5);
      const dealt2 = b.tickBleeds();
      expect(dealt2).toBe(5);
      expect(b.health).toBe(startHp - 10);
      expect(b.activeBleedCount).toBe(0); // expired & pruned
    });

    it("sums simultaneous stacks each tick", () => {
      const b = makeBall("sword");
      b.addBleed(new BleedInstance(2, 1, 5));
      b.addBleed(new BleedInstance(3, 1, 5));
      expect(b.tickBleeds()).toBe(5);
    });
  });

  it("ticks ability cooldowns down to zero", () => {
    const b = makeBall("dagger");
    b.setAbility1Cooldown(3);
    expect(b.ability1CooldownTicks).toBe(3);
    b.tickCooldowns();
    b.tickCooldowns();
    b.tickCooldowns();
    expect(b.ability1CooldownTicks).toBe(0);
    b.tickCooldowns();
    expect(b.ability1CooldownTicks).toBe(0);
  });

  it("counts down and exits the shield special after its duration", () => {
    const b = makeBall("shield");
    b.enterShieldSpecial();
    expect(b.isInShieldSpecial).toBe(true);
    const dur = getBallConfig("shield").shield!.specialDurationTicks;
    for (let i = 0; i < dur; i++) b.tickCooldowns();
    expect(b.isInShieldSpecial).toBe(false);
  });

  it("resets match-scoped state", () => {
    const b = makeBall("sword");
    b.addBonusDamage(10);
    b.registerBlock();
    b.takeDamage(20);
    b.addBleed(new BleedInstance(1, 1, 5));
    b.resetForMatch();
    expect(b.health).toBe(getBallConfig("sword").maxHealth);
    expect(b.bonusDamage).toBe(0);
    expect(b.blockCount).toBe(0);
    expect(b.activeBleedCount).toBe(0);
  });
});
