import { describe, it, expect } from "vitest";
import {
  facingAngle,
  angularDistance,
  isInArc,
  isInArcBand,
  isInRectHitbox,
  applyDamageWithShield,
  canFire,
} from "../src/game/Ability";
import { Ball } from "../src/game/Ball";
import { getBallConfig } from "../src/config/BallConfig";

describe("Ability geometry", () => {
  it("computes facing from velocity", () => {
    expect(facingAngle({ x: 0, y: 0, vx: 1, vy: 0 })).toBeCloseTo(0);
    expect(facingAngle({ x: 0, y: 0, vx: 0, vy: 1 })).toBeCloseTo(Math.PI / 2);
  });

  it("measures the smallest angular distance", () => {
    expect(angularDistance(0, Math.PI / 4)).toBeCloseTo(Math.PI / 4);
    expect(angularDistance(0, (7 * Math.PI) / 4)).toBeCloseTo(Math.PI / 4);
  });

  it("detects a target inside the arc and reach", () => {
    // self at origin facing +x; target straight ahead, in range
    const hit = isInArc(
      { x: 0, y: 0 },
      0,
      Math.PI / 4,
      30,
      20,
      { x: 60, y: 0 },
      20,
    );
    expect(hit).toBe(true);
  });

  it("rejects a target outside the arc angle", () => {
    const hit = isInArc(
      { x: 0, y: 0 },
      0,
      Math.PI / 6,
      30,
      20,
      { x: 0, y: 60 }, // directly below, outside a narrow forward arc
      20,
    );
    expect(hit).toBe(false);
  });

  it("rejects a target out of reach", () => {
    const hit = isInArc(
      { x: 0, y: 0 },
      0,
      Math.PI / 2,
      30,
      20,
      { x: 500, y: 0 },
      20,
    );
    expect(hit).toBe(false);
  });
});

describe("isInArcBand", () => {
  it("accepts a target whose circle overlaps the radial band and angle", () => {
    // band 24..60 from centre, facing +x; target at x=50 (within band), radius 10
    const hit = isInArcBand(
      { x: 0, y: 0 },
      0,
      Math.PI / 3,
      24,
      60,
      { x: 50, y: 0 },
      10,
    );
    expect(hit).toBe(true);
  });

  it("rejects a target beyond the outer offset", () => {
    const hit = isInArcBand(
      { x: 0, y: 0 },
      0,
      Math.PI / 3,
      24,
      60,
      { x: 200, y: 0 },
      10,
    );
    expect(hit).toBe(false);
  });

  it("rejects a target inside the inner offset", () => {
    const hit = isInArcBand(
      { x: 0, y: 0 },
      0,
      Math.PI / 3,
      40,
      60,
      { x: 10, y: 0 },
      5,
    );
    expect(hit).toBe(false);
  });

  it("rejects a target outside the arc angle", () => {
    const hit = isInArcBand(
      { x: 0, y: 0 },
      0,
      Math.PI / 8,
      24,
      60,
      { x: 0, y: 50 },
      5,
    );
    expect(hit).toBe(false);
  });
});

describe("canFire", () => {
  it("is true only when cooldown ticks are zero", () => {
    expect(canFire(0)).toBe(true);
    expect(canFire(5)).toBe(false);
  });
});

describe("isInRectHitbox", () => {
  it("detects a target directly ahead within the rectangle", () => {
    // Facing +x, rect: offset=0 length=40 width=10, target at (30,0) radius 5
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      0,
      40,
      10,
      { x: 30, y: 0 },
      5,
    );
    expect(hit).toBe(true);
  });

  it("rejects a target behind the origin (negative x in local frame)", () => {
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      0,
      40,
      10,
      { x: -20, y: 0 },
      5,
    );
    expect(hit).toBe(false);
  });

  it("rejects a target beyond the length", () => {
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      0,
      40,
      10,
      { x: 60, y: 0 },
      5,
    );
    expect(hit).toBe(false);
  });

  it("rejects a target clearly to the side (outside width)", () => {
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      0,
      40,
      10,
      { x: 20, y: 30 },
      5,
    );
    expect(hit).toBe(false);
  });

  it("respects the offset: skips the gap before the rect starts", () => {
    // offset=20, length=20 — target at (10,0) should miss; at (25,0) should hit
    const miss = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      20,
      20,
      10,
      { x: 10, y: 0 },
      5,
    );
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      0,
      20,
      20,
      10,
      { x: 25, y: 0 },
      5,
    );
    expect(miss).toBe(false);
    expect(hit).toBe(true);
  });

  it("rotates correctly when facing a non-zero angle", () => {
    // Facing +y (PI/2), rect along y-axis. Target directly above.
    const hit = isInRectHitbox(
      { x: 0, y: 0 },
      Math.PI / 2,
      0,
      40,
      10,
      { x: 0, y: 30 },
      5,
    );
    expect(hit).toBe(true);
    // Target to the right (+x) should now miss.
    const miss = isInRectHitbox(
      { x: 0, y: 0 },
      Math.PI / 2,
      0,
      40,
      10,
      { x: 30, y: 0 },
      5,
    );
    expect(miss).toBe(false);
  });
});

describe("applyDamageWithShield", () => {
  it("applies full damage to a non-shield ball", () => {
    const target = new Ball(getBallConfig("dagger"), {
      x: 0,
      y: 0,
      vx: 1,
      vy: 0,
    });
    const start = target.health;
    const res = applyDamageWithShield(target, 10, Math.PI); // hit from behind
    expect(res.applied).toBe(10);
    expect(target.health).toBe(start - 10);
  });

  it("reduces damage and registers a block when the shield faces the hit", () => {
    // shield ball moving +x, so passive shield faces +x. Hit comes from +x side.
    const target = new Ball(getBallConfig("shield"), {
      x: 0,
      y: 0,
      vx: 1,
      vy: 0,
    });
    // Reduction starts at 0 (per spec) and climbs with blocks; warm up the curve.
    for (let i = 0; i < 10; i++) applyDamageWithShield(target, 1, 0);
    const res = applyDamageWithShield(target, 10, 0); // incoming from +x
    expect(res.blocked).toBe(true);
    expect(res.applied).toBeLessThan(10);
    expect(res.absorbed).toBeGreaterThan(0);
    expect(target.blockCount).toBe(11);
  });

  it("does not block a hit that lands outside the shield arc", () => {
    const target = new Ball(getBallConfig("shield"), {
      x: 0,
      y: 0,
      vx: 1,
      vy: 0,
    });
    const res = applyDamageWithShield(target, 10, Math.PI); // from behind (-x)
    expect(res.blocked).toBe(false);
    expect(res.applied).toBe(10);
    expect(target.blockCount).toBe(0);
  });
});
