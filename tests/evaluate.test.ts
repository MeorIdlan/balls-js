import { describe, it, expect } from "vitest";
import { evaluate } from "../src/train/evaluate";
import { makeAgent } from "../src/train/headless";

describe("evaluate", () => {
  it("reports a win-rate in [0,1] and a positive average match length", () => {
    const agent = makeAgent("sword");
    const { winRate, avgTicks } = evaluate(agent, "sword", "dagger", 2);
    expect(winRate).toBeGreaterThanOrEqual(0);
    expect(winRate).toBeLessThanOrEqual(1);
    expect(avgTicks).toBeGreaterThan(0);
    agent.dispose();
  });
});
