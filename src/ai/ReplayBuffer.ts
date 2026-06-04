import type { StateVector } from "../types";

/** One stored transition for experience replay (see specs/dqn.md). */
export interface Experience {
  state: StateVector;
  action: number;
  reward: number;
  nextState: StateVector;
  done: boolean;
}

/**
 * Fixed-capacity circular replay buffer. Oldest experiences are overwritten
 * once capacity is reached. Sampling is uniform with replacement to break
 * temporal correlation between consecutive transitions.
 */
export class ReplayBuffer {
  private readonly capacity: number;
  private readonly minFill: number;
  private readonly storage: Experience[] = [];
  private cursor = 0;

  constructor(capacity: number, minFill: number) {
    this.capacity = capacity;
    this.minFill = minFill;
  }

  get size(): number {
    return this.storage.length;
  }

  /** True once enough experiences are stored to begin training. */
  canSample(): boolean {
    return this.storage.length >= this.minFill;
  }

  add(experience: Experience): void {
    if (this.storage.length < this.capacity) {
      this.storage.push(experience);
    } else {
      this.storage[this.cursor] = experience;
    }
    this.cursor = (this.cursor + 1) % this.capacity;
  }

  /** Uniformly sample `batchSize` experiences with replacement. */
  sample(batchSize: number): Experience[] {
    const batch: Experience[] = [];
    for (let i = 0; i < batchSize; i++) {
      const idx = Math.floor(Math.random() * this.storage.length);
      batch.push(this.storage[idx]);
    }
    return batch;
  }
}
