import { describe, it, expect } from "vitest";
import { ScriptedController } from "../src/controllers/ScriptedController";
import { getBallConfig } from "../src/config/BallConfig";
import type { StateVector } from "../src/types";

function state(overrides: Partial<Record<number, number>> = {}): StateVector {
  const v = new Array(18).fill(0) as unknown as StateVector;
  for (const [k, val] of Object.entries(overrides))
    v[Number(k)] = val as number;
  return v;
}

describe("ScriptedController", () => {
  it("fires its ability when the opponent is close and ability is ready", () => {
    const c = new ScriptedController(getBallConfig("sword"), {
      proximityThreshold: 0.5,
    });
    // index 16 = normalisedDistance, index 5 = own ability1 cooldown (0 = ready)
    const action = c.getAction(state({ 16: 0.2, 5: 0 }));
    expect(action).toBe(1); // fire combo
  });

  it("waits when the ability is on cooldown", () => {
    const c = new ScriptedController(getBallConfig("sword"), {
      proximityThreshold: 0.5,
    });
    const action = c.getAction(state({ 16: 0.2, 5: 0.9 }));
    expect(action).toBe(0);
  });

  it("waits when the opponent is far away", () => {
    const c = new ScriptedController(getBallConfig("sword"), {
      proximityThreshold: 0.5,
    });
    expect(c.getAction(state({ 16: 0.9, 5: 0 }))).toBe(0);
  });

  it("only ever returns indices within the action space", () => {
    const c = new ScriptedController(getBallConfig("dagger"));
    for (let i = 0; i < 50; i++) {
      const a = c.getAction(state({ 16: Math.random(), 5: 0 }));
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(getBallConfig("dagger").actionSpaceSize);
    }
  });

  it("fireOnCooldown fires regardless of distance when ready", () => {
    const c = new ScriptedController(getBallConfig("dagger"), {
      fireOnCooldown: true,
      randomAim: true,
    });
    // Opponent far away (16 high) but ability ready → still throws.
    const a = c.getAction(state({ 16: 0.99, 5: 0 }));
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThan(getBallConfig("dagger").actionSpaceSize);
  });

  it("fireOnCooldown still waits while the ability is on cooldown", () => {
    const c = new ScriptedController(getBallConfig("sword"), {
      fireOnCooldown: true,
      randomAim: true,
    });
    expect(c.getAction(state({ 16: 0.99, 5: 0.5 }))).toBe(0);
  });

  it("shield activates the special on cooldown then holds a random aim", () => {
    const c = new ScriptedController(getBallConfig("shield"), {
      fireOnCooldown: true,
      randomAim: true,
    });
    // Not in special yet → activate (action 1).
    expect(c.getAction(state({ 16: 0.99, 5: 0 }))).toBe(1);
    // Once in special, aim with a held bucket action (2..9).
    c.setShieldSpecial(true);
    const aim = c.getAction(state({ 16: 0.99, 5: 0.5 }));
    expect(aim).toBeGreaterThanOrEqual(2);
    expect(aim).toBeLessThan(getBallConfig("shield").actionSpaceSize);
    // The aim is held constant for the duration of the special.
    expect(c.getAction(state({ 16: 0.99, 5: 0.4 }))).toBe(aim);
  });
});
