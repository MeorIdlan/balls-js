import * as tf from "@tensorflow/tfjs";
import type { BallConfig } from "../config/BallConfig";
import { DQN } from "../config/BallConfig";
import type { StateVector } from "../types";
import { ReplayBuffer } from "./ReplayBuffer";
import { validActionIndices } from "./ActionMask";

/**
 * Per-ball-type Deep Q-Network agent (see specs/dqn.md).
 *
 * Owns an online network (trained) and a frozen target network (used only for
 * Bellman targets, synced every N steps). The agent stores NO game state —
 * bonus accumulators, blockCount and bleeds live on the Ball, not here.
 *
 * Networks are never shared across ball types: the output layer is sized to
 * this ball's action space.
 */
export class DQNAgent {
  readonly config: BallConfig;
  private online: tf.LayersModel;
  private target: tf.LayersModel;
  private readonly buffer: ReplayBuffer;
  private trainStep = 0;

  constructor(config: BallConfig, buffer?: ReplayBuffer) {
    this.config = config;
    this.online = DQNAgent.buildNetwork(config.actionSpaceSize);
    this.target = DQNAgent.buildNetwork(config.actionSpaceSize);
    this.buffer = buffer ?? new ReplayBuffer(DQN.replayBufferSize, DQN.minReplayFill);
    this.syncTarget();
  }

  /** Build the shared topology: 18 → 128 → 128 → N (linear Q-values). */
  static buildNetwork(actionSpaceSize: number): tf.LayersModel {
    const model = tf.sequential();
    model.add(
      tf.layers.dense({
        inputShape: [DQN.stateSize],
        units: DQN.hiddenUnits,
        activation: "relu",
      }),
    );
    model.add(tf.layers.dense({ units: DQN.hiddenUnits, activation: "relu" }));
    model.add(tf.layers.dense({ units: actionSpaceSize, activation: "linear" }));
    model.compile({ optimizer: tf.train.adam(DQN.learningRate), loss: "meanSquaredError" });
    return model;
  }

  /** Copy online weights into the target network. */
  syncTarget(): void {
    this.target.setWeights(this.online.getWeights().map((w) => w.clone()));
  }

  /** Raw Q-values for a single state (synchronous). */
  predict(state: StateVector): number[] {
    return tf.tidy(() => {
      const input = tf.tensor2d([state as number[]]);
      const q = this.online.predict(input) as tf.Tensor;
      return Array.from(q.dataSync());
    });
  }

  /**
   * Epsilon-greedy action selection with masking. Random exploration samples
   * ONLY from the currently-valid action set; argmax is taken over masked Q.
   */
  selectAction(state: StateVector, epsilon: number, mask: boolean[]): number {
    const valid = validActionIndices(mask);
    if (Math.random() < epsilon) {
      return valid[Math.floor(Math.random() * valid.length)];
    }
    const q = this.predict(state);
    let best = valid[0];
    let bestVal = -Infinity;
    for (const i of valid) {
      if (q[i] > bestVal) {
        bestVal = q[i];
        best = i;
      }
    }
    return best;
  }

  remember(
    state: StateVector,
    action: number,
    reward: number,
    nextState: StateVector,
    done: boolean,
  ): void {
    this.buffer.add({ state, action, reward, nextState, done });
  }

  get bufferSize(): number {
    return this.buffer.size;
  }

  get steps(): number {
    return this.trainStep;
  }

  /**
   * One training step on a random minibatch. No-op until the buffer has the
   * minimum fill. Computes Bellman targets with the TARGET network, fits the
   * online network, and periodically syncs the target network.
   */
  async train(): Promise<number | null> {
    if (!this.buffer.canSample()) return null;
    const batch = this.buffer.sample(DQN.batchSize);

    const states = batch.map((e) => e.state as number[]);
    const nextStates = batch.map((e) => e.nextState as number[]);

    const loss = await tf.tidy(() => {
      const stateTensor = tf.tensor2d(states);
      const nextTensor = tf.tensor2d(nextStates);

      const currentQ = (this.online.predict(stateTensor) as tf.Tensor).arraySync() as number[][];
      const nextQ = (this.target.predict(nextTensor) as tf.Tensor).arraySync() as number[][];

      for (let i = 0; i < batch.length; i++) {
        const e = batch[i];
        let updated = e.reward;
        if (!e.done) updated += DQN.gamma * Math.max(...nextQ[i]);
        currentQ[i][e.action] = updated;
      }

      const targetTensor = tf.tensor2d(currentQ);
      return { stateTensor, targetTensor };
    }) as unknown as { stateTensor: tf.Tensor2D; targetTensor: tf.Tensor2D };

    const history = await this.online.fit(loss.stateTensor, loss.targetTensor, {
      epochs: 1,
      verbose: 0,
    });
    loss.stateTensor.dispose();
    loss.targetTensor.dispose();

    this.trainStep += 1;
    if (this.trainStep % DQN.targetSyncInterval === 0) this.syncTarget();

    return history.history.loss[0] as number;
  }

  async save(dest: string | tf.io.IOHandler): Promise<void> {
    await this.online.save(dest);
  }

  async load(source: string | tf.io.IOHandler): Promise<void> {
    this.online = await tf.loadLayersModel(source);
    this.online.compile({
      optimizer: tf.train.adam(DQN.learningRate),
      loss: "meanSquaredError",
    });
    this.syncTarget();
  }

  dispose(): void {
    this.online.dispose();
    this.target.dispose();
  }
}
