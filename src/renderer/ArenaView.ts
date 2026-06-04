import { Container, Graphics } from "pixi.js";
import { ARENA } from "../config/BallConfig";

/** Draws the arena background and boundary walls. */
export class ArenaView {
  readonly display = new Container();

  constructor() {
    const g = new Graphics();
    g.rect(0, 0, ARENA.width, ARENA.height).stroke({ width: 4, color: 0x3a3a55 });
    this.display.addChild(g);
  }
}
