import { Container, Graphics } from "pixi.js";
import type { Ball } from "../game/Ball";
import { facingAngle } from "../game/Ability";

/**
 * Visual for a single ball: the body circle, a weapon indicator that faces the
 * direction of travel, and a simple health bar. VFX hooks (bleed stacks,
 * particle emitters, shader filters) attach here in future.
 */
export class BallView {
  readonly display = new Container();
  private readonly body = new Graphics();
  private readonly weapon = new Graphics();
  private readonly healthBar = new Graphics();
  private readonly ball: Ball;

  constructor(ball: Ball, color: number) {
    this.ball = ball;
    this.body.circle(0, 0, ball.config.radius).fill(color);
    this.weapon.rect(0, -2, ball.config.radius + 16, 4).fill(0xffffff);
    this.display.addChild(this.body, this.weapon, this.healthBar);
  }

  /** Update transforms and health bar from the ball's current state. */
  sync(): void {
    this.display.x = this.ball.body.x;
    this.display.y = this.ball.body.y;

    // Weapon faces velocity direction (or the decoupled shield angle).
    this.weapon.rotation = this.ball.isInShieldSpecial
      ? this.ball.shieldAngle
      : facingAngle(this.ball.body);

    const r = this.ball.config.radius;
    const frac = Math.max(0, this.ball.health / this.ball.config.maxHealth);
    this.healthBar.clear();
    this.healthBar.rect(-r, -r - 10, r * 2, 4).fill(0x222222);
    this.healthBar.rect(-r, -r - 10, r * 2 * frac, 4).fill(0x33dd55);
  }
}
