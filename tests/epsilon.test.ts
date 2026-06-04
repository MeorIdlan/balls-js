import { describe, it, expect } from "vitest";
import { epsilonForEpisode } from "../src/train/epsilon";
import { DQN } from "../src/config/BallConfig";

describe("epsilonForEpisode", () => {
  it("starts at the configured maximum", () => {
    expect(epsilonForEpisode(0)).toBeCloseTo(DQN.epsilonStart);
  });

  it("floors at the configured minimum after decay completes", () => {
    expect(epsilonForEpisode(DQN.epsilonDecayEpisodes)).toBeCloseTo(DQN.epsilonEnd);
    expect(epsilonForEpisode(DQN.epsilonDecayEpisodes * 2)).toBeCloseTo(DQN.epsilonEnd);
  });

  it("decreases monotonically", () => {
    expect(epsilonForEpisode(1000)).toBeGreaterThan(epsilonForEpisode(2000));
  });
});
