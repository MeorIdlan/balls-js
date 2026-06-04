import { describe, it, expect } from "vitest";
import {
  BALL_CONFIGS,
  ARENA,
  PHYSICS,
  DQN,
  getBallConfig,
} from "../src/config/BallConfig";

describe("BallConfig", () => {
  it("defines action space sizes matching the spec", () => {
    expect(BALL_CONFIGS.sword.actionSpaceSize).toBe(4);
    expect(BALL_CONFIGS.shield.actionSpaceSize).toBe(10);
    expect(BALL_CONFIGS.dagger.actionSpaceSize).toBe(9);
  });

  it("exposes each config by type via getBallConfig", () => {
    expect(getBallConfig("sword").type).toBe("sword");
    expect(getBallConfig("shield").type).toBe("shield");
    expect(getBallConfig("dagger").type).toBe("dagger");
  });

  it("gives every ball positive max health", () => {
    for (const t of ["sword", "shield", "dagger"] as const) {
      expect(getBallConfig(t).maxHealth).toBeGreaterThan(0);
    }
  });

  it("shield reduction cap is 0.80 and reduction climbs with blocks", () => {
    expect(BALL_CONFIGS.shield.shield!.asymptoticCap).toBeCloseTo(0.8);
    expect(BALL_CONFIGS.shield.shield!.scalingK).toBeGreaterThan(0);
  });

  it("defines a sane arena and physics", () => {
    expect(ARENA.width).toBeGreaterThan(0);
    expect(ARENA.height).toBeGreaterThan(0);
    expect(PHYSICS.maxSpeed).toBeGreaterThan(0);
    expect(PHYSICS.tickRate).toBeGreaterThan(0);
  });

  it("defines DQN hyperparameters with the required fixed shapes", () => {
    expect(DQN.stateSize).toBe(18);
    expect(DQN.hiddenUnits).toBe(128);
    expect(DQN.replayBufferSize).toBe(50_000);
    expect(DQN.minReplayFill).toBe(1_000);
    expect(DQN.batchSize).toBe(64);
    expect(DQN.gamma).toBeGreaterThan(0);
    expect(DQN.gamma).toBeLessThanOrEqual(1);
    expect(DQN.epsilonStart).toBe(1.0);
    expect(DQN.epsilonEnd).toBeCloseTo(0.05);
  });
});
