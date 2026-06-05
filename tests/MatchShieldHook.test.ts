import { describe, it, expect } from "vitest";
import { Match } from "../src/game/Match";
import { getBallConfig } from "../src/config/BallConfig";
import type { BallController } from "../src/controllers/BallController";
import type { StateVector } from "../src/types";

/** Records every value passed to setShieldSpecial; fires one scripted action. */
class RecordingController implements BallController {
  readonly shieldCalls: boolean[] = [];
  constructor(private readonly actions: number[]) {}
  private i = 0;
  getAction(_state: StateVector): number {
    return this.actions[Math.min(this.i++, this.actions.length - 1)];
  }
  setShieldSpecial(active: boolean): void {
    this.shieldCalls.push(active);
  }
}

describe("Match shield-special controller hook", () => {
  it("informs each controller of its ball's shield-special mode before acting", () => {
    // Ball A is the shield; it activates its special (action 1) on the first tick.
    const a = new RecordingController([1, 0]);
    const b = new RecordingController([0]);
    const match = new Match(
      getBallConfig("shield"),
      getBallConfig("sword"),
      a,
      b,
    );

    match.step(); // tick 1: not yet in special, then activates it
    match.step(); // tick 2: now in special

    expect(match.ballA.isInShieldSpecial).toBe(true);
    expect(a.shieldCalls[0]).toBe(false);
    expect(a.shieldCalls[1]).toBe(true);
    // Opponent is never a shield, so it is always informed of false.
    expect(b.shieldCalls.every((v) => v === false)).toBe(true);
  });
});
