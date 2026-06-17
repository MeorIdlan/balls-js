import { describe, it, expect } from "vitest";
import { DQNAgent } from "../src/ai/DQNAgent";
import { ReplayBuffer } from "../src/ai/ReplayBuffer";
import { actionMask } from "../src/ai/ActionMask";
import { getBallConfig } from "../src/config/BallConfig";
import type { StateVector } from "../src/types";

const state = (): StateVector =>
  new Array(20).fill(0).map(() => Math.random()) as unknown as StateVector;

describe("DQNAgent", () => {
  it("builds a network whose output matches the action space", () => {
    const net = DQNAgent.buildNetwork(9);
    expect(net.outputs[0].shape[1]).toBe(9);
    net.dispose();
  });

  it("predicts one Q-value per action", () => {
    const agent = new DQNAgent(getBallConfig("dagger"));
    const q = agent.predict(state());
    expect(q.length).toBe(9);
    agent.dispose();
  });

  it("respects the action mask during greedy selection", () => {
    const agent = new DQNAgent(getBallConfig("shield"));
    const mask = actionMask(getBallConfig("shield"), false); // only 0,1 valid
    for (let i = 0; i < 20; i++) {
      const a = agent.selectAction(state(), 0, mask);
      expect([0, 1]).toContain(a);
    }
    agent.dispose();
  });

  it("explores only within valid actions", () => {
    const agent = new DQNAgent(getBallConfig("shield"));
    const mask = actionMask(getBallConfig("shield"), true); // 2..9 valid
    for (let i = 0; i < 20; i++) {
      const a = agent.selectAction(state(), 1, mask); // fully random
      expect(a).toBeGreaterThanOrEqual(2);
      expect(a).toBeLessThanOrEqual(9);
    }
    agent.dispose();
  });

  it("does not train until the buffer minimum fill is reached", async () => {
    const buffer = new ReplayBuffer(500, 64);
    const agent = new DQNAgent(getBallConfig("sword"), buffer);
    expect(await agent.train()).toBeNull();
    for (let i = 0; i < 64; i++) {
      agent.remember(state(), 1, 0.5, state(), false);
    }
    const loss = await agent.train();
    expect(loss).not.toBeNull();
    expect(Number.isFinite(loss!)).toBe(true);
    agent.dispose();
  });

  it("trains to a finite loss with a next-state mask supplied", async () => {
    const buffer = new ReplayBuffer(500, 64);
    const cfg = getBallConfig("shield");
    const agent = new DQNAgent(cfg, buffer);
    const specialMask = actionMask(cfg, true); // 2..9 valid
    for (let i = 0; i < 64; i++) {
      agent.remember(state(), 2, 0.5, state(), false, specialMask);
    }
    const loss = await agent.train();
    expect(loss).not.toBeNull();
    expect(Number.isFinite(loss!)).toBe(true);
    agent.dispose();
  });
});
