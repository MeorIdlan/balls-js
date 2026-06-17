import type { BallConfig } from "../config/BallConfig";
import { getBallConfig, getDummyConfig, PHYSICS } from "../config/BallConfig";
import type { BallController } from "../controllers/BallController";
import { Match } from "../game/Match";
import type { Ball } from "../game/Ball";
import type { BallType, DummyMode } from "../types";

export type GameState = "setup" | "loading" | "running";

/** The two ball-type selections (left, right). Two slots for now. */
export type Selection = [BallType | "dummy", BallType | "dummy"];

/** Minimal renderer surface the game needs (kept DOM/Pixi-free for testing). */
export interface RendererLike {
  addBall(ball: Ball, color: number): void;
  clear(): void;
}

/** Builds a Match; injectable so tests can supply a fake/stub physics. */
export type MatchFactory = (
  configA: BallConfig,
  configB: BallConfig,
  controllerA: BallController,
  controllerB: BallController,
) => Match;

export interface GameDeps {
  renderer: RendererLike;
  /** Builds an AI controller for a ball (DQN with scripted fallback). */
  loadController: (config: BallConfig) => Promise<BallController>;
  /** Defaults to `getBallConfig` with dummy support. */
  getConfig?: (type: BallType | "dummy") => BallConfig;
  /** Defaults to `new Match(...)`. */
  createMatch?: MatchFactory;
  /** Notified on every state transition (for UI updates). */
  onStateChange?: (state: GameState) => void;
  /**
   * Called once when the match ends (before the auto-clear countdown).
   * "1" / "2" refers to the ball slots chosen at match start.
   */
  onMatchDone?: (winner: "1" | "2" | "draw") => void;
  /**
   * Called each second of the post-match countdown with the whole seconds
   * remaining before the arena is wiped (5, 4, 3, 2, 1). Not called at 0 —
   * the arena is cleared instead.
   */
  onClearCountdown?: (secondsLeft: number) => void;
  /** Source of monotonic time in ms; defaults to `performance.now`. */
  now?: () => number;
}

const MS_PER_TICK = 1000 / PHYSICS.tickRate;
/** Cap fixed steps per frame to avoid a spiral-of-death after tab backgrounding. */
const MAX_STEPS_PER_FRAME = 5;
/** Seconds the finished arena stays on screen before it is auto-cleared. */
const WIN_CLEAR_SECONDS = 5;

/**
 * Live-game state machine: SETUP → LOADING → RUNNING → SETUP.
 *
 * Owns the current `Match` and drives its fixed-timestep loop. AI controllers
 * load asynchronously; a monotonic `runId` token guards against races so that a
 * Stop (or a newer Start) during loading can never start a stale match.
 */
export class Game {
  private readonly deps: GameDeps;
  private readonly getConfig: (type: BallType | "dummy") => BallConfig;
  private readonly createMatch: MatchFactory;
  private readonly now: () => number;

  private _state: GameState = "setup";
  private runId = 0;
  private currentMatch: Match | null = null;
  private _controllers: BallController[] = [];
  private accumulator = 0;
  private last = 0;
  private _matchDoneNotified = false;
  private _winTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: GameDeps) {
    this.deps = deps;
    this.getConfig = deps.getConfig ?? ((type) => type === "dummy" ? getDummyConfig() : getBallConfig(type));
    this.createMatch =
      deps.createMatch ?? ((a, b, ca, cb) => new Match(a, b, ca, cb));
    this.now = deps.now ?? (() => performance.now());
  }

  get state(): GameState {
    return this._state;
  }

  /** The active match, or null when not running. Exposed for rendering. */
  get match(): Match | null {
    return this.currentMatch;
  }

  /** The active controllers ([0]=ballA, [1]=ballB). Empty when not running. */
  get controllers(): readonly BallController[] {
    return this._controllers;
  }

  /**
   * Begin a match for the two selected ball types. Loads both AI controllers,
   * then starts the match only if this start is still the most recent one and
   * hasn't been superseded by Stop or another Start. Ignored unless in SETUP.
   */
  async start(
    selection: Selection,
    dummyModes?: { a?: DummyMode; b?: DummyMode },
  ): Promise<void> {
    if (this._state !== "setup") return;
    const myRun = ++this.runId;
    this._matchDoneNotified = false;
    this.setState("loading");

    const [typeA, typeB] = selection;
    const configA = typeA === "dummy" ? getDummyConfig(dummyModes?.a) : this.getConfig(typeA);
    const configB = typeB === "dummy" ? getDummyConfig(dummyModes?.b) : this.getConfig(typeB);

    let controllers: BallController[];
    try {
      controllers = await Promise.all([
        this.deps.loadController(configA),
        this.deps.loadController(configB),
      ]);
    } catch {
      // loadController is expected to always resolve, but stay safe.
      if (this.runId === myRun) this.setState("setup");
      return;
    }

    // Superseded by a Stop or a newer Start while we were loading (both bump
    // runId), so this loaded controllers belong to a stale run — discard them.
    if (this.runId !== myRun) {
      for (const c of controllers) c.dispose?.();
      return;
    }

    const [controllerA, controllerB] = controllers;
    this._controllers = controllers;
    this.currentMatch = this.createMatch(
      configA,
      configB,
      controllerA,
      controllerB,
    );
    this.deps.renderer.addBall(this.currentMatch.ballA, configA.color);
    const colorB = typeA === typeB ? configB.altColor : configB.color;
    this.deps.renderer.addBall(this.currentMatch.ballB, colorB);

    this.accumulator = 0;
    this.last = this.now();
    this.setState("running");
  }

  /**
   * Stop the current match (or cancel a pending load) and clear the arena,
   * returning to SETUP. Safe to call in any state.
   */
  stop(): void {
    // Invalidate any in-flight load so it can't start a stale match.
    this.runId++;
    if (this._winTimer !== null) {
      clearTimeout(this._winTimer);
      this._winTimer = null;
    }
    this._matchDoneNotified = false;
    this.disposeControllers();
    this.currentMatch = null;
    this.deps.renderer.clear();
    this.accumulator = 0;
    this.last = this.now();
    if (this._state !== "setup") this.setState("setup");
  }

  /**
   * Advance the simulation using a fixed timestep. No-op unless RUNNING. When
   * the match ends, balls freeze (stepping stops) but the arena stays on screen
   * until the user stops — so they can see the result.
   */
  tick(now: number = this.now()): void {
    if (this._state !== "running" || !this.currentMatch) return;

    this.accumulator += now - this.last;
    this.last = now;

    let steps = 0;
    while (this.accumulator >= MS_PER_TICK && steps < MAX_STEPS_PER_FRAME) {
      if (!this.currentMatch.done) this.currentMatch.step();
      this.accumulator -= MS_PER_TICK;
      steps += 1;
    }
    // Drop any unsimulated backlog rather than spiralling next frame.
    if (this.accumulator > MS_PER_TICK) this.accumulator = 0;

    // Notify once when match first ends, then run the auto-clear countdown.
    if (this.currentMatch.done && !this._matchDoneNotified) {
      this._matchDoneNotified = true;
      const raw = this.currentMatch.winner;
      const winner: "1" | "2" | "draw" =
        raw === "a" ? "1" : raw === "b" ? "2" : "draw";
      this.deps.onMatchDone?.(winner);
      this.startClearCountdown();
    }
  }

  /**
   * Run the post-match countdown: emit 5, 4, 3, 2, 1 one second apart, then
   * wipe the arena. Uses a recursive timeout so a Stop cancels it cleanly.
   */
  private startClearCountdown(): void {
    let secondsLeft = WIN_CLEAR_SECONDS;
    this.deps.onClearCountdown?.(secondsLeft);
    const tickDown = (): void => {
      secondsLeft -= 1;
      if (secondsLeft <= 0) {
        this._winTimer = null;
        this.stop();
        return;
      }
      this.deps.onClearCountdown?.(secondsLeft);
      this._winTimer = setTimeout(tickDown, 1000);
    };
    this._winTimer = setTimeout(tickDown, 1000);
  }

  private disposeControllers(): void {
    for (const c of this._controllers) c.dispose?.();
    this._controllers = [];
  }

  private setState(state: GameState): void {
    this._state = state;
    this.deps.onStateChange?.(state);
  }
}
