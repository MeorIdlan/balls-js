import { DQN } from "../config/BallConfig";

/**
 * Linearly decayed epsilon for epsilon-greedy exploration (see specs/dqn.md):
 * starts at 1.0 (pure exploration) and floors at 0.05 after decayEpisodes.
 */
export function epsilonForEpisode(episode: number): number {
  const t = Math.min(1, episode / DQN.epsilonDecayEpisodes);
  return DQN.epsilonStart + (DQN.epsilonEnd - DQN.epsilonStart) * t;
}
