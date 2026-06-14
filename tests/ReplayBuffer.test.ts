import { describe, it, expect } from "vitest";
import { ReplayBuffer } from "../src/ai/ReplayBuffer";
import type { Experience } from "../src/ai/ReplayBuffer";
import type { StateVector } from "../src/types";

const zeros = (): StateVector =>
  new Array(18).fill(0) as unknown as StateVector;

function exp(action: number): Experience {
  return { state: zeros(), action, reward: 1, nextState: zeros(), done: false };
}

describe("ReplayBuffer", () => {
  it("reports size and respects minimum fill before sampling", () => {
    const buf = new ReplayBuffer(10, 3);
    expect(buf.size).toBe(0);
    expect(buf.canSample()).toBe(false);
    buf.add(exp(0));
    buf.add(exp(1));
    expect(buf.canSample()).toBe(false);
    buf.add(exp(2));
    expect(buf.canSample()).toBe(true);
  });

  it("overwrites oldest experiences when capacity is exceeded (circular)", () => {
    const buf = new ReplayBuffer(3, 1);
    for (let i = 0; i < 5; i++) buf.add(exp(i));
    expect(buf.size).toBe(3); // capacity capped
  });

  it("samples the requested batch size from stored experiences", () => {
    const buf = new ReplayBuffer(100, 1);
    for (let i = 0; i < 50; i++) buf.add(exp(i));
    const batch = buf.sample(64);
    expect(batch.length).toBe(64); // sampling is with replacement
    for (const e of batch) {
      expect(e.action).toBeGreaterThanOrEqual(0);
      expect(e.action).toBeLessThan(50);
    }
  });

  it("round-trips an optional next-state mask", () => {
    const buf = new ReplayBuffer(10, 1);
    const mask = [true, false, true];
    buf.add({ ...exp(0), nextMask: mask });
    expect(buf.sample(1)[0].nextMask).toEqual(mask);
  });
});
