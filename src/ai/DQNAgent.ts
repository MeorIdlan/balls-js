import * as tf from "@tensorflow/tfjs";
import type { BallConfig } from "../config/BallConfig";
import { DQN, TRAIN } from "../config/BallConfig";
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
  private _lastQValues: number[] | null = null;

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
    // Clone, set, then dispose — setWeights() reads the tensor values but does
    // not take ownership, so the clones would otherwise leak indefinitely.
    const clones = this.online.getWeights().map((w) => w.clone());
    this.target.setWeights(clones);
    clones.forEach((w) => w.dispose());
  }

  /** Raw Q-values for a single state (synchronous). Result is cached in getLastQValues(). */
  predict(state: StateVector): number[] {
    const result = tf.tidy(() => {
      const input = tf.tensor2d([state as number[]]);
      const q = this.online.predict(input) as tf.Tensor;
      return Array.from(q.dataSync());
    });
    this._lastQValues = result;
    return result;
  }

  /** Q-values from the most recent predict() call, or null if never called. */
  getLastQValues(): number[] | null {
    return this._lastQValues;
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
    nextMask?: boolean[],
  ): void {
    this.buffer.add({ state, action, reward, nextState, done, nextMask });
  }

  get bufferSize(): number {
    return this.buffer.size;
  }

  get steps(): number {
    return this.trainStep;
  }

  /**
   * One training step on a random minibatch. No-op until the buffer has the
   * minimum fill. Bellman targets are computed entirely in-graph (no host
   * round-trips): Double DQN — the ONLINE net picks the next action, the TARGET
   * net evaluates it. Invalid next actions are masked out before the argmax.
   * The online net is fit with `trainOnBatch`, and the target net is synced
   * periodically.
   */
  async train(): Promise<number | null> {
    if (!this.buffer.canSample()) return null;
    const batch = this.buffer.sample(DQN.batchSize);
    const A = this.config.actionSpaceSize;

    const stateTensor = tf.tensor2d(batch.map((e) => e.state as number[]));
    // Build the masked target Q-matrix in-graph; keep it for trainOnBatch.
    const targetTensor = tf.tidy(() => {
      const nextTensor = tf.tensor2d(batch.map((e) => e.nextState as number[]));
      const rewards = tf.tensor1d(batch.map((e) => e.reward));
      const notDone = tf.tensor1d(batch.map((e) => (e.done ? 0 : 1)));
      const actions = tf.tensor1d(
        batch.map((e) => e.action),
        "int32",
      );
      // nextMask: 1 for valid next actions, 0 for invalid (default all valid).
      const nextMask = tf.tensor2d(
        batch.map((e) =>
          e.nextMask
            ? e.nextMask.map((v) => (v ? 1 : 0))
            : new Array<number>(A).fill(1),
        ),
      );

      const currentQ = this.online.predict(stateTensor) as tf.Tensor2D;
      const qNextTarget = this.target.predict(nextTensor) as tf.Tensor2D;

      // Double DQN: action chosen by the online net (masked), evaluated by target.
      let nextSelector: tf.Tensor2D;
      if (TRAIN.useDoubleDQN) {
        nextSelector = this.online.predict(nextTensor) as tf.Tensor2D;
      } else {
        nextSelector = qNextTarget;
      }
      // Mask invalid next actions to -Infinity before the argmax.
      const neg = tf.scalar(-1e9);
      const maskedSelector = tf.where(
        nextMask.cast("bool"),
        nextSelector,
        tf.onesLike(nextSelector).mul(neg),
      );
      const bestNext = maskedSelector.argMax(1); // [B]
      const bestOneHot = tf.oneHot(bestNext, A); // [B, A]
      const nextVal = qNextTarget.mul(bestOneHot).sum(1); // [B]

      const targetVal = rewards.add(
        nextVal.mul(tf.scalar(DQN.gamma)).mul(notDone),
      ); // [B]

      // Write targetVal only into the taken-action column; keep others as-is
      // so their squared error is zero.
      const actionOneHot = tf.oneHot(actions, A); // [B, A]
      return currentQ
        .mul(tf.scalar(1).sub(actionOneHot))
        .add(actionOneHot.mul(targetVal.expandDims(1))) as tf.Tensor2D;
    });

    const result = await this.online.trainOnBatch(stateTensor, targetTensor);
    stateTensor.dispose();
    targetTensor.dispose();

    this.trainStep += 1;
    if (this.trainStep % DQN.targetSyncInterval === 0) this.syncTarget();

    return Array.isArray(result) ? (result[0] as number) : (result as number);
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
