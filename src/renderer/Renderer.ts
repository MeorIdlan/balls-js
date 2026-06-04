import { Application, Container } from "pixi.js";
import { ARENA } from "../config/BallConfig";
import { ArenaView } from "./ArenaView";
import { BallView } from "./BallView";
import type { Ball } from "../game/Ball";

/**
 * Pixi.js renderer. Initialised FIRST so it claims the primary WebGL context
 * (TF.js then uses a secondary context — see specs/start.md).
 *
 * The renderer is read-only over game state: it draws what physics/game logic
 * produced and never influences the simulation.
 */
export class Renderer {
  readonly app: Application;
  private readonly stage = new Container();
  private readonly ballViews: BallView[] = [];

  private constructor(app: Application) {
    this.app = app;
    this.app.stage.addChild(this.stage);
    this.stage.addChild(new ArenaView().display);
  }

  /** Async factory — Pixi v8 initialisation is asynchronous. */
  static async create(mount: HTMLElement): Promise<Renderer> {
    const app = new Application();
    await app.init({
      width: ARENA.width,
      height: ARENA.height,
      background: "#0d0d12",
      antialias: true,
    });
    mount.appendChild(app.canvas);
    return new Renderer(app);
  }

  addBall(ball: Ball, color: number): void {
    const view = new BallView(ball, color);
    this.ballViews.push(view);
    this.stage.addChild(view.display);
  }

  /** Draw a single frame from current ball state. */
  render(): void {
    for (const view of this.ballViews) view.sync();
  }
}
