import { describe, it, expect, vi } from "vitest";
import { Game, type GameDeps, type RendererLike } from "../src/app/Game";
import type { Match } from "../src/game/Match";
import type { BallController } from "../src/controllers/BallController";
import type { BallConfig } from "../src/config/BallConfig";

function fakeController(dispose = vi.fn()): BallController {
  return { getAction: () => 0, dispose };
}

function fakeMatch(): Match & { step: ReturnType<typeof vi.fn> } {
  return {
    ballA: {} as never,
    ballB: {} as never,
    done: false,
    step: vi.fn(),
  } as unknown as Match & { step: ReturnType<typeof vi.fn> };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function makeGame(overrides: Partial<GameDeps> = {}) {
  const addBall = vi.fn();
  const clear = vi.fn();
  const renderer: RendererLike = { addBall, clear };
  const match = fakeMatch();
  let nowValue = 1000;
  const deps: GameDeps = {
    renderer,
    loadController: vi.fn(async () => fakeController()),
    createMatch: () => match,
    getConfig: (t) => ({ type: t }) as unknown as BallConfig,
    now: () => nowValue,
    ...overrides,
  };
  const game = new Game(deps);
  return { game, addBall, clear, match, deps, setNow: (n: number) => (nowValue = n) };
}

describe("Game lifecycle", () => {
  it("starts a match: adds both balls and enters running", async () => {
    const { game, addBall } = makeGame();
    await game.start(["sword", "dagger"]);
    expect(game.state).toBe("running");
    expect(game.match).not.toBeNull();
    expect(addBall).toHaveBeenCalledTimes(2);
  });

  it("stop disposes controllers, clears the arena and returns to setup", async () => {
    const disposes = [vi.fn(), vi.fn()];
    let i = 0;
    const { game, clear } = makeGame({
      loadController: vi.fn(async () => fakeController(disposes[i++])),
    });
    await game.start(["sword", "dagger"]);
    game.stop();
    expect(game.state).toBe("setup");
    expect(game.match).toBeNull();
    expect(clear).toHaveBeenCalled();
    for (const d of disposes) expect(d).toHaveBeenCalled();
  });

  it("does not start a stale match when stopped while loading", async () => {
    const d = deferred<void>();
    const dispose = vi.fn();
    const { game, addBall } = makeGame({
      loadController: vi.fn(() => d.promise.then(() => fakeController(dispose))),
    });

    const startPromise = game.start(["sword", "dagger"]);
    expect(game.state).toBe("loading");
    game.stop(); // cancel mid-load
    d.resolve();
    await startPromise;

    expect(game.state).toBe("setup");
    expect(game.match).toBeNull();
    expect(addBall).not.toHaveBeenCalled();
    expect(dispose).toHaveBeenCalledTimes(2); // both loaded controllers disposed
  });

  it("ignores a second start while the first is still loading", async () => {
    const d = deferred<void>();
    const loadController = vi.fn(() => d.promise.then(() => fakeController()));
    const { game } = makeGame({ loadController });

    void game.start(["sword", "dagger"]);
    void game.start(["shield", "shield"]); // ignored: already loading
    expect(loadController).toHaveBeenCalledTimes(2); // 2 balls, single start

    d.resolve();
  });

  it("steps the match while running and freezes when the match is done", async () => {
    const { game, match, setNow } = makeGame();
    setNow(1000);
    await game.start(["sword", "dagger"]);

    game.tick(1100); // ~100ms elapsed → several fixed steps (capped)
    expect(match.step).toHaveBeenCalled();

    match.step.mockClear();
    match.done = true;
    setNow(1100);
    game.tick(1300);
    expect(match.step).not.toHaveBeenCalled();
  });

  it("does not step when not running", () => {
    const { game, match } = makeGame();
    game.tick(2000);
    expect(match.step).not.toHaveBeenCalled();
  });
});
