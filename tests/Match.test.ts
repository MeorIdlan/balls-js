import { describe, it, expect } from "vitest";
import { Match } from "../src/game/Match";
import { getBallConfig } from "../src/config/BallConfig";
import type { BallController } from "../src/controllers/BallController";
import type { StateVector } from "../src/types";

/** Controller that always returns a fixed action. */
class Fixed implements BallController {
  constructor(private action: number) {}
  getAction(_s: StateVector): number {
    return this.action;
  }
}

function place(match: Match) {
  // Put A just left of B, facing right (+x), within sword reach.
  match.ballA.body.x = 100;
  match.ballA.body.y = 100;
  match.ballA.body.vx = 5;
  match.ballA.body.vy = 0;
  match.ballB.body.x = 100 + match.ballA.config.radius + match.ballB.config.radius + 10;
  match.ballB.body.y = 100;
  match.ballB.body.vx = 0;
  match.ballB.body.vy = 0;
}

describe("Match", () => {
  it("lands a sword combo on an in-range opponent and accumulates bonus damage", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(1), // A fires combo
      new Fixed(0), // B waits
    );
    place(match);
    const startHp = match.ballB.health;
    const res = match.stepLogic(1, 0);
    expect(res.eventsA.comboHits).toBeGreaterThan(0);
    expect(match.ballB.health).toBeLessThan(startHp);
    expect(match.ballA.bonusDamage).toBeGreaterThan(0);
    expect(match.ballA.ability1CooldownTicks).toBeGreaterThan(0); // on cooldown now
  });

  it("flags a wasted ability when the combo hits nothing", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(1),
      new Fixed(0),
    );
    match.ballA.body.x = 50;
    match.ballA.body.y = 50;
    match.ballA.body.vx = 5;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 900;
    match.ballB.body.y = 700;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0; // far away
    const res = match.stepLogic(1, 0);
    expect(res.eventsA.comboHits).toBe(0);
    expect(res.eventsA.wastedAbility).toBe(true);
  });

  it("applies a bleed instance from a dagger orbit hit", () => {
    const match = new Match(
      getBallConfig("dagger"),
      getBallConfig("sword"),
      new Fixed(0),
      new Fixed(0),
    );
    // Place sword opponent exactly on a dagger orbit position at tick 0 (phase 0).
    const dg = getBallConfig("dagger").dagger!;
    match.ballA.body.x = 100;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 1;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 100 + dg.orbitRadius;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    match.stepLogic(0, 0);
    expect(match.ballB.activeBleedCount).toBeGreaterThan(0);
    expect(match.ballA.bonusBleedDamage).toBeGreaterThan(0);
  });

  it("ends the match and yields terminal rewards when a ball dies", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    place(match);
    match.ballB.takeDamage(getBallConfig("dagger").maxHealth); // kill B
    const res = match.stepLogic(0, 0);
    expect(res.done).toBe(true);
    expect(res.rewardA).toBeGreaterThan(8);
    expect(res.rewardB).toBeLessThan(-8);
  });
});
