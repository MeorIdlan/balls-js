import { Container, Graphics } from "pixi.js";
import type { Ball } from "../game/Ball";
import type { Match, ThrownDagger } from "../game/Match";
import { facingAngle } from "../game/Ability";

/**
 * Visual for a single ball: the body circle and weapon hitbox rectangles.
 *
 * Health bars and direction indicators are deliberately omitted — that
 * information lives in the stats panel instead.
 *
 * Weapon visuals:
 *  - Sword ball: animated combo (swept arc hitbox + sword) or a faint idle indicator
 *  - Dagger ball: two orbiting daggers; thrown daggers rendered in flight
 *  - Shield ball: arc wedge showing the active shield coverage
 */
export class BallView {
  readonly display = new Container();
  private readonly body: Graphics;
  private readonly weaponLayer = new Container();
  private readonly ball: Ball;

  constructor(ball: Ball, color: number) {
    this.ball = ball;
    this.body = new Graphics();
    this.body.circle(0, 0, ball.config.radius).fill(color);
    this.display.addChild(this.body, this.weaponLayer);
  }

  /** Update transforms and weapon visuals from the ball's current state. */
  sync(match: Match | null = null): void {
    this.display.x = this.ball.body.x;
    this.display.y = this.ball.body.y;

    this.weaponLayer.removeChildren().forEach((c) => c.destroy());

    const facing = this.ball.isInShieldSpecial
      ? this.ball.shieldAngle
      : facingAngle(this.ball.body);

    if (this.ball.config.sword && match) {
      this.drawSwordWeapons(facing);
    }
    if (this.ball.config.dagger && match) {
      this.drawDaggerWeapons(match);
    }
    if (this.ball.config.shield) {
      this.drawShieldWeapon(facing);
    }
  }

  // ---------------------------------------------------------------------------
  // Sword weapon rendering
  // ---------------------------------------------------------------------------

  private drawSwordWeapons(facing: number): void {
    const sw = this.ball.config.sword!;

    if (this.ball.comboActive) {
      // During a combo, the sword follows the animated combo angle and the
      // swept arc is the damaging hitbox (rendered during slash phases).
      const swordAngle = this.ball.comboSwordAngle;
      const phaseKind = this.ball.comboPhaseKind;

      if (phaseKind === "slash") {
        // Draw the full swept arc wedge — this is the damaging hitbox band.
        const inner = sw.arcInnerOffset;
        const outer = sw.arcOuterOffset;
        const center = this.ball.comboFacing;
        const start = center - sw.arcHalfAngle;
        const end = center + sw.arcHalfAngle;
        const steps = Math.max(8, Math.ceil(sw.arcHalfAngle * 2 * 12));
        const g = new Graphics();
        g.moveTo(Math.cos(start) * inner, Math.sin(start) * inner);
        for (let i = 0; i <= steps; i++) {
          const a = start + (i / steps) * (end - start);
          g.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
        }
        for (let i = steps; i >= 0; i--) {
          const a = start + (i / steps) * (end - start);
          g.lineTo(Math.cos(a) * inner, Math.sin(a) * inner);
        }
        g.closePath();
        g.fill({ color: 0xffcc00, alpha: 0.45 });
        this.weaponLayer.addChild(g);
      }

      // Draw the sword (rectangle) at the current animated angle.
      const gs = new Graphics();
      gs.rect(
        sw.hitboxOffset,
        -sw.hitboxWidth / 2,
        sw.hitboxLength,
        sw.hitboxWidth,
      ).fill({ color: 0xffe066, alpha: 0.95 });
      gs.rotation = swordAngle;
      this.weaponLayer.addChild(gs);
      return;
    }

    // Idle: faint rectangle hitbox indicator pointing along travel direction.
    const gp = new Graphics();
    gp.rect(
      sw.hitboxOffset,
      -sw.hitboxWidth / 2,
      sw.hitboxLength,
      sw.hitboxWidth,
    ).stroke({ color: 0xffe066, alpha: 0.22, width: 1 });
    gp.rotation = facing;
    this.weaponLayer.addChild(gp);
  }

  // ---------------------------------------------------------------------------
  // Dagger weapon rendering
  // ---------------------------------------------------------------------------

  private drawDaggerWeapons(match: Match): void {
    const dg = this.ball.config.dagger!;
    const isBallA = match.ballA === this.ball;
    const phase = match.currentTick * dg.orbitSpeed;

    // Draw two orbiting daggers using configured dimensions.
    for (const angle of [phase, phase + Math.PI]) {
      const ox = Math.cos(angle) * dg.orbitRadius;
      const oy = Math.sin(angle) * dg.orbitRadius;
      const g = new Graphics();
      g.rect(
        -dg.orbitDaggerLength / 2,
        -dg.orbitDaggerWidth / 2,
        dg.orbitDaggerLength,
        dg.orbitDaggerWidth,
      ).fill(0xcc88ff);
      g.x = ox;
      g.y = oy;
      g.rotation = angle;
      this.weaponLayer.addChild(g);
    }

    // Draw in-flight thrown daggers at their world positions (offset to local space).
    const myDaggers = match.thrownDaggers.filter(
      (d: ThrownDagger) => d.ownedByA === isBallA,
    );
    for (const d of myDaggers) {
      const angle = Math.atan2(d.vy, d.vx);
      const g = new Graphics();
      g.rect(
        -dg.thrownDaggerLength / 2,
        -dg.thrownDaggerWidth / 2,
        dg.thrownDaggerLength,
        dg.thrownDaggerWidth,
      ).fill(0xee99ff);
      // Convert world position to local space (weaponLayer is relative to ball centre).
      g.x = d.x - this.ball.body.x;
      g.y = d.y - this.ball.body.y;
      g.rotation = angle;
      this.weaponLayer.addChild(g);
    }
  }

  // ---------------------------------------------------------------------------
  // Shield weapon rendering
  // ---------------------------------------------------------------------------

  private drawShieldWeapon(facing: number): void {
    const sh = this.ball.config.shield!;
    const halfWidth = this.ball.isInShieldSpecial
      ? sh.specialArcHalfWidth
      : sh.passiveArcHalfWidth;

    const innerR = sh.arcOffset;
    const outerR = sh.arcOffset + sh.arcThickness;
    const alpha = this.ball.isInShieldSpecial ? 0.75 : 0.45;
    const color = this.ball.isInShieldSpecial ? 0x66ccff : 0x88bbff;

    // Draw the shield arc as a filled wedge (outer arc - inner arc).
    const g = new Graphics();
    const steps = Math.max(8, Math.ceil(halfWidth * 2 * 12));
    const startAngle = facing - halfWidth;
    const endAngle = facing + halfWidth;

    // Build arc path: outer arc forward, inner arc backward.
    g.moveTo(Math.cos(startAngle) * outerR, Math.sin(startAngle) * outerR);
    for (let i = 0; i <= steps; i++) {
      const a = startAngle + (i / steps) * (endAngle - startAngle);
      g.lineTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
    }
    for (let i = steps; i >= 0; i--) {
      const a = startAngle + (i / steps) * (endAngle - startAngle);
      g.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
    }
    g.closePath();
    g.fill({ color, alpha });
    g.stroke({ color, alpha: alpha + 0.2, width: 1.5 });

    this.weaponLayer.addChild(g);
  }
}
