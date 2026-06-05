import type { BallConfig } from "../config/BallConfig";
import { getBallConfig, PHYSICS } from "../config/BallConfig";
import type { BallController } from "../controllers/BallController";
import { Match } from "../game/Match";
import type { Ball } from "../game/Ball";
import type { BallType } from "../types";

export type GameState = "setup" | "loading" | "running";

/** The two ball-type selections (left, right). Two slots for now. */
export type Selection = [BallType, BallType];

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
  /** Defaults to `getBallConfig`. */
  getConfig?: (type: BallType) => BallConfig;
  /** Defaults to `new Match(...)`. */
  createMatch?: MatchFactory;
  /** Notified on every state transition (for UI updates). */
  onStateChange?: (state: GameState) => void;
  /**
   * Called once when the match ends (before the auto-clear countdown).
   * "left" / "right" refers to the ball positions chosen at match start.
   */
  onMatchDone?: (winner: "left" | "right" | "draw") => void;
  /**
   * Called each second of the post-match countdown with the whole seconds
   * remaining before the arena is wiped (5, 4, 3, 2, 1). Not called at 0 —
   * the arena is cleared instead.
   */
  onClearCountdown?: (secondsLeft: number) => void;
  /** Ball colors [left, right]. */
  colors?: [number, number];
  /** Source of monotonic time in ms; defaults to `performance.now`. */
  now?: () => number;
}

const DEFAULT_COLORS: [number, number] = [0x4aa3ff, 0xff5a5a];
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
  private readonly getConfig: (type: BallType) => BallConfig;
  private readonly createMatch: MatchFactory;
  private readonly colors: [number, number];
  private readonly now: () => number;

  private _state: GameState = "setup";
  private runId = 0;
  private currentMatch: Match | null = null;
  private controllers: BallController[] = [];
  private accumulator = 0;
  private last = 0;
  private _matchDoneNotified = false;
  private _winTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: GameDeps) {
    this.deps = deps;
    this.getConfig = deps.getConfig ?? getBallConfig;
    this.createMatch =
      deps.createMatch ?? ((a, b, ca, cb) => new Match(a, b, ca, cb));
    this.colors = deps.colors ?? DEFAULT_COLORS;
    this.now = deps.now ?? (() => performance.now());
  }

  get state(): GameState {
    return this._state;
  }

  /** The active match, or null when not running. Exposed for rendering. */
  get match(): Match | null {
    return this.currentMatch;
  }

  /**
   * Begin a match for the two selected ball types. Loads both AI controllers,
   * then starts the match only if this start is still the most recent one and
   * hasn't been superseded by Stop or another Start. Ignored unless in SETUP.
   */
  async start(selection: Selection): Promise<void> {
    if (this._state !== "setup") return;
    const myRun = ++this.runId;
    this._matchDoneNotified = false;
    this.setState("loading");

    const [typeA, typeB] = selection;
    const configA = this.getConfig(typeA);
    const configB = this.getConfig(typeB);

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
    this.controllers = controllers;
    this.currentMatch = this.createMatch(
      configA,
      configB,
      controllerA,
      controllerB,
    );
    this.deps.renderer.addBall(this.currentMatch.ballA, this.colors[0]);
    this.deps.renderer.addBall(this.currentMatch.ballB, this.colors[1]);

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
      const winner: "left" | "right" | "draw" =
        raw === "a" ? "left" : raw === "b" ? "right" : "draw";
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
    for (const c of this.controllers) c.dispose?.();
    this.controllers = [];
  }

  private setState(state: GameState): void {
    this._state = state;
    this.deps.onStateChange?.(state);
  }
}
