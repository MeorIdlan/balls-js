import { describe, it, expect } from "vitest";
import { decodeAction } from "../src/ai/ActionDecoder";
import { getBallConfig, DUMMY_CONFIG, ANGLE_BUCKETS } from "../src/config/BallConfig";

describe("ActionDecoder", () => {
  it("decodes sword actions", () => {
    expect(decodeAction(getBallConfig("sword"), 0)).toEqual({ kind: "wait" });
    expect(decodeAction(getBallConfig("sword"), 1)).toEqual({
      kind: "combo",
      angle: ANGLE_BUCKETS[0],
    });
    expect(decodeAction(getBallConfig("sword"), 2)).toEqual({
      kind: "combo",
      angle: ANGLE_BUCKETS[1],
    });
  });

  it("decodes shield actions including aim angle", () => {
    expect(decodeAction(getBallConfig("shield"), 0)).toEqual({ kind: "wait" });
    expect(decodeAction(getBallConfig("shield"), 1)).toEqual({
      kind: "activateSpecial",
    });
    expect(decodeAction(getBallConfig("shield"), 2)).toEqual({
      kind: "aimShield",
      angle: ANGLE_BUCKETS[0],
    });
    expect(decodeAction(getBallConfig("shield"), 9)).toEqual({
      kind: "aimShield",
      angle: ANGLE_BUCKETS[7],
    });
  });

  it("decodes any dummy action to wait", () => {
    expect(decodeAction(DUMMY_CONFIG, 0)).toEqual({ kind: "wait" });
    expect(decodeAction(DUMMY_CONFIG, 1)).toEqual({ kind: "wait" });
    expect(decodeAction(DUMMY_CONFIG, 99)).toEqual({ kind: "wait" });
  });

  it("decodes dagger throw actions to arc angles", () => {
    expect(decodeAction(getBallConfig("dagger"), 0)).toEqual({ kind: "wait" });
    expect(decodeAction(getBallConfig("dagger"), 1)).toEqual({
      kind: "throw",
      angle: ANGLE_BUCKETS[0],
    });
    expect(decodeAction(getBallConfig("dagger"), 8)).toEqual({
      kind: "throw",
      angle: ANGLE_BUCKETS[7],
    });
  });
});
