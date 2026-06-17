import { describe, it, expect } from "vitest";
import { encodeState, ability1CooldownMax } from "../src/ai/StateEncoder";
import { Ball } from "../src/game/Ball";
import {
  getBallConfig,
  ARENA,
  STATE_VECTOR_SIZE,
} from "../src/config/BallConfig";
import { STATE_VECTOR_SIZE as SIZE_FROM_TYPES } from "../src/types";

function ball(type: "sword" | "shield" | "dagger", body: any) {
  return new Ball(getBallConfig(type), body);
}

describe("StateEncoder", () => {
  it("produces a fixed 20-value vector", () => {
    const self = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    const v = encodeState(self, opp);
    expect(v.length).toBe(SIZE_FROM_TYPES);
    expect(SIZE_FROM_TYPES).toBe(20);
  });

  it("normalises position to 0..1 and velocity to -1..1", () => {
    const self = ball("sword", {
      x: ARENA.width,
      y: ARENA.height,
      vx: 9999,
      vy: -9999,
    });
    const opp = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    const v = encodeState(self, opp);
    expect(v[0]).toBeCloseTo(1); // x at right edge
    expect(v[1]).toBeCloseTo(1); // y at bottom edge
    expect(v[2]).toBeCloseTo(1); // vx clamped to +1
    expect(v[3]).toBeCloseTo(-1); // vy clamped to -1
  });

  it("keeps every value within its declared range", () => {
    const self = ball("shield", { x: 123, y: 456, vx: -40, vy: 5 });
    const opp = ball("dagger", { x: 800, y: 100, vx: 20, vy: -30 });
    const v = encodeState(self, opp);
    for (const x of v) {
      expect(x).toBeGreaterThanOrEqual(-1);
      expect(x).toBeLessThanOrEqual(1);
    }
  });

  it("encodes health as a 0..1 fraction", () => {
    const self = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    self.takeDamage(getBallConfig("sword").maxHealth / 2);
    const v = encodeState(self, opp);
    expect(v[4]).toBeCloseTo(0.5);
  });

  it("encodes cooldown as 1 just after firing, 0 when ready", () => {
    const self = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    self.setAbility1Cooldown(ability1CooldownMax(self.config));
    expect(encodeState(self, opp)[5]).toBeCloseTo(1);
    self.setAbility1Cooldown(0);
    expect(encodeState(self, opp)[5]).toBeCloseTo(0);
  });

  it("flags the opponent special at index 15 and opponent combo-lock at 14", () => {
    const self = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("shield", { x: 0, y: 0, vx: 0, vy: 0 });
    opp.enterShieldSpecial();
    const v = encodeState(self, opp);
    expect(v[15]).toBe(1); // opponentIsInSpecial
    expect(v[6]).toBe(0); // self combo-lock (idle)
    expect(v[7]).toBe(0); // self in shield special (dagger → never in special)
    expect(v[14]).toBe(0); // opponent combo-lock (idle)
  });

  it("flags self in shield special at index 7", () => {
    const self = ball("shield", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    expect(encodeState(self, opp)[7]).toBe(0);
    self.enterShieldSpecial();
    expect(encodeState(self, opp)[7]).toBe(1);
  });

  it("flags the self combo-lock at index 6 while a combo is active", () => {
    const self = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    expect(encodeState(self, opp)[6]).toBe(0);
    self.comboActive = true;
    expect(encodeState(self, opp)[6]).toBe(1);
  });

  it("flags the opponent combo-lock at index 14 while their combo is active", () => {
    const self = ball("dagger", { x: 0, y: 0, vx: 0, vy: 0 });
    const opp = ball("sword", { x: 0, y: 0, vx: 0, vy: 0 });
    expect(encodeState(self, opp)[14]).toBe(0);
    opp.comboActive = true;
    expect(encodeState(self, opp)[14]).toBe(1);
  });

  it("reports positive closing speed when balls converge", () => {
    // self at left moving right, opponent at right stationary -> converging
    const self = ball("sword", { x: 0, y: 360, vx: 20, vy: 0 });
    const opp = ball("dagger", { x: 900, y: 360, vx: 0, vy: 0 });
    const v = encodeState(self, opp);
    expect(v[17]).toBeGreaterThan(0);
  });

  it("reports negative closing speed when balls diverge", () => {
    const self = ball("sword", { x: 500, y: 360, vx: -20, vy: 0 });
    const opp = ball("dagger", { x: 900, y: 360, vx: 0, vy: 0 });
    const v = encodeState(self, opp);
    expect(v[17]).toBeLessThan(0);
  });

  it("re-exports the state size constant", () => {
    expect(STATE_VECTOR_SIZE).toBe(20);
  });
});
