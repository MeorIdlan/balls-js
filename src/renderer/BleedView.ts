import { Container } from "pixi.js";

/**
 * Placeholder visual indicator for bleed stacks on a ball (future VFX hook).
 * Intended to render small stack pips or a particle emitter scaled by the
 * number of active BleedInstances on the target.
 */
export class BleedView {
  readonly display = new Container();

  /** Update the indicator for the given active bleed stack count. */
  update(_stackCount: number): void {
    // TODO: wire @pixi/particle-emitter — see specs/start.md (future VFX).
  }
}
