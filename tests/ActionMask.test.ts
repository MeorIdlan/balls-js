import { describe, it, expect } from "vitest";
import { actionMask, applyMask } from "../src/ai/ActionMask";
import { getBallConfig } from "../src/config/BallConfig";

describe("ActionMask", () => {
  it("allows only wait/activate in shield normal mode", () => {
    const mask = actionMask(getBallConfig("shield"), false);
    expect(mask.length).toBe(10);
    expect(mask[0]).toBe(true);
    expect(mask[1]).toBe(true);
    for (let i = 2; i < 10; i++) expect(mask[i]).toBe(false);
  });

  it("allows only the 8 aim actions in shield special mode", () => {
    const mask = actionMask(getBallConfig("shield"), true);
    expect(mask[0]).toBe(false);
    expect(mask[1]).toBe(false);
    for (let i = 2; i < 10; i++) expect(mask[i]).toBe(true);
  });

  it("leaves all actions valid for sword and dagger", () => {
    expect(actionMask(getBallConfig("sword"), false).every(Boolean)).toBe(true);
    expect(actionMask(getBallConfig("dagger"), false).every(Boolean)).toBe(true);
  });

  it("sets masked Q-values to -Infinity before argmax", () => {
    const q = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const mask = actionMask(getBallConfig("shield"), false);
    const masked = applyMask(q, mask);
    expect(masked[0]).toBe(1);
    expect(masked[1]).toBe(2);
    expect(masked[2]).toBe(-Infinity);
    // argmax of masked picks a valid action (index 1, value 2)
    const best = masked.indexOf(Math.max(...masked));
    expect(best).toBe(1);
  });
});
