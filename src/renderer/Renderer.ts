import { Application, Container } from "pixi.js";
import { ARENA } from "../config/BallConfig";
import { ArenaView } from "./ArenaView";
import { BallView } from "./BallView";
import type { Ball } from "../game/Ball";
import type { Match } from "../game/Match";

/**
 * Pixi.js renderer. Initialised FIRST so it claims the primary WebGL context
 * (TF.js then uses a secondary context — see specs/start.md).
 *
 * The renderer is read-only over game state: it draws what physics/game logic
 * produced and never influences the simulation.
 *
 * Call `resize(w, h)` (e.g. from a ResizeObserver) to scale the stage to fit
 * whatever container dimensions are available while keeping world coordinates
 * fixed at ARENA dimensions.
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
    const w = mount.clientWidth || ARENA.width;
    const h = mount.clientHeight || ARENA.height;
    await app.init({
      width: w,
      height: h,
      background: "#0d0d12",
      antialias: true,
    });
    // Canvas fills the mount container absolutely so layout flow is unaffected.
    const canvas = app.canvas as HTMLCanvasElement;
    canvas.style.position = "absolute";
    canvas.style.top = "0";
    canvas.style.left = "0";
    mount.appendChild(canvas);

    const r = new Renderer(app);
    r.resize(w, h);
    return r;
  }

  /**
   * Resize the Pixi viewport and scale the stage so the world fits.
   * Keeps world coordinates at ARENA dimensions; applies a uniform scale
   * and centres the arena within the viewport.
   */
  resize(w: number, h: number): void {
    this.app.renderer.resize(w, h);
    const scale = Math.min(w / ARENA.width, h / ARENA.height);
    this.stage.scale.set(scale);
    this.stage.x = (w - ARENA.width * scale) / 2;
    this.stage.y = (h - ARENA.height * scale) / 2;
  }

  addBall(ball: Ball, color: number): void {
    const view = new BallView(ball, color);
    this.ballViews.push(view);
    this.stage.addChild(view.display);
  }

  /**
   * Remove all ball views (the arena stays). Destroys each view's display to
   * free GPU resources so repeated start/stop cycles don't leak. Safe to call
   * with no balls present; rendering an empty arena afterwards is a no-op.
   */
  clear(): void {
    for (const view of this.ballViews) {
      this.stage.removeChild(view.display);
      view.display.destroy({ children: true });
    }
    this.ballViews.length = 0;
  }

  /** Draw a single frame from current ball state. */
  render(match: Match | null = null): void {
    for (const view of this.ballViews) view.sync(match);
  }
}
