import Matter from "matter-js";
import type { Ball } from "./Ball";
import { ARENA, PHYSICS } from "../config/BallConfig";
import { createArenaWalls } from "./Arena";

const { Engine, World, Bodies, Body } = Matter;

const ARENA_CENTER = { x: ARENA.width / 2, y: ARENA.height / 2 } as const;

/** Clamp `v` into the inclusive range [min, max]. */
function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Matter.js world wrapper. Owns the engine, the enclosing arena walls, and the
 * mapping between Ball entities and their physics bodies.
 *
 * Balls NEVER receive movement input — this class only mirrors physics output
 * back onto each Ball's BodyState after every step.
 */
export class Physics {
  readonly engine: Matter.Engine;
  private readonly bodies = new Map<Ball, Matter.Body>();
  /** Current orbit angle (radians) for each circle-mode dummy. */
  private readonly circleAngles = new Map<Ball, number>();
  private readonly rescueStuckBalls: boolean;

  constructor(opts?: { rescueStuckBalls?: boolean }) {
    this.rescueStuckBalls = opts?.rescueStuckBalls ?? false;
    this.engine = Engine.create();
    this.engine.gravity.y = PHYSICS.gravityY;
    this.engine.gravity.x = 0;
    World.add(this.engine.world, createArenaWalls());
  }

  /** Create a circular body for a ball at a spawn point with random velocity. */
  addBall(ball: Ball, spawn: { x: number; y: number }): Matter.Body {
    const dm = ball.config.dummy;
    if (dm && (dm.mode === "static" || dm.mode === "circle")) {
      const startAngle = Math.random() * Math.PI * 2;
      const startX =
        dm.mode === "circle"
          ? ARENA_CENTER.x + Math.cos(startAngle) * dm.circleRadius
          : ARENA_CENTER.x;
      const startY =
        dm.mode === "circle"
          ? ARENA_CENTER.y + Math.sin(startAngle) * dm.circleRadius
          : ARENA_CENTER.y;
      const body = Bodies.circle(startX, startY, ball.config.radius, {
        restitution: PHYSICS.ballRestitution,
        friction: PHYSICS.friction,
        frictionAir: PHYSICS.frictionAir,
        mass: ball.config.mass,
        isStatic: true,
      });
      World.add(this.engine.world, body);
      this.bodies.set(ball, body);
      if (dm.mode === "circle") this.circleAngles.set(ball, startAngle);
      this.syncBall(ball);
      return body;
    }

    const body = Bodies.circle(spawn.x, spawn.y, ball.config.radius, {
      restitution: PHYSICS.ballRestitution,
      friction: PHYSICS.friction,
      frictionAir: PHYSICS.frictionAir,
      mass: ball.config.mass,
    });
    this.giveRandomVelocity(body);
    World.add(this.engine.world, body);
    this.bodies.set(ball, body);
    this.syncBall(ball);
    return body;
  }

  /** Assign a random initial velocity vector of fixed magnitude. */
  giveRandomVelocity(body: Matter.Body): void {
    const angle = Math.random() * Math.PI * 2;
    Body.setVelocity(body, {
      x: Math.cos(angle) * PHYSICS.spawnSpeed,
      y: Math.sin(angle) * PHYSICS.spawnSpeed,
    });
  }

  /** Advance the simulation by one fixed tick and sync all ball states. */
  step(deltaMs: number = 1000 / PHYSICS.tickRate): void {
    // Apply per-tick counter-force to free-mode dummies to weaken gravity.
    // Must include gravity.scale (Matter.js default: 0.001) to match the actual
    // gravitational force: F_grav = mass * gravity.y * gravity.scale.
    for (const [ball, body] of this.bodies) {
      const dm = ball.config.dummy;
      if (dm?.mode === "free") {
        const gScale = this.engine.gravity.scale ?? 0.001;
        const counterForce = ball.config.mass * this.engine.gravity.y * gScale * (1 - dm.gravityScale);
        Body.applyForce(body, body.position, { x: 0, y: -counterForce });
      }
    }

    Engine.update(this.engine, deltaMs);

    // Advance circle-mode dummies along their orbit path.
    for (const [ball, body] of this.bodies) {
      const dm = ball.config.dummy;
      if (dm?.mode === "circle") {
        const angle = (this.circleAngles.get(ball) ?? 0) + dm.circleAngularSpeed;
        this.circleAngles.set(ball, angle);
        Body.setPosition(body, {
          x: ARENA_CENTER.x + Math.cos(angle) * dm.circleRadius,
          y: ARENA_CENTER.y + Math.sin(angle) * dm.circleRadius,
        });
      }
    }

    // Rescue floor-hugging balls in dummy matches. Triggers when the ball is in
    // the bottom zone AND has lost nearly all vertical speed (nearly horizontal
    // trajectory). Kick it upward in a random direction so training doesn't
    // stall with the learner pinned to the floor.
    if (this.rescueStuckBalls) {
      const floorY = ARENA.height * PHYSICS.floorRescueZone;
      for (const [ball, body] of this.bodies) {
        if (ball.config.dummy) continue;
        if (
          body.position.y > floorY &&
          Math.abs(body.velocity.y) < PHYSICS.floorRescueVyThreshold
        ) {
          // Angle in [225°, 315°] — upward arc, at least 45° from horizontal.
          const angle = Math.PI * (1.25 + Math.random() * 0.5);
          Body.setVelocity(body, {
            x: Math.cos(angle) * PHYSICS.spawnSpeed,
            y: Math.sin(angle) * PHYSICS.spawnSpeed,
          });
        }
      }
    }

    for (const ball of this.bodies.keys()) this.syncBall(ball);
  }

  /** Copy a body's physics output back onto its Ball's BodyState. */
  private syncBall(ball: Ball): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    ball.body.x = body.position.x;
    ball.body.y = body.position.y;
    ball.body.vx = body.velocity.x;
    ball.body.vy = body.velocity.y;
  }

  bodyOf(ball: Ball): Matter.Body | undefined {
    return this.bodies.get(ball);
  }

  /**
   * Freeze a ball in place: zero velocity and disable gravity effect for this
   * body. Call unfreeze() to return to normal physics.
   */
  freeze(ball: Ball): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    Body.setVelocity(body, { x: 0, y: 0 });
    Body.setStatic(body, true);
  }

  /**
   * Restore a previously frozen ball to a dynamic physics body.
   * Velocity is zeroed so the body doesn't jump on unfreeze.
   */
  unfreeze(ball: Ball): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    Body.setStatic(body, false);
    Body.setVelocity(body, { x: 0, y: 0 });
    ball.body.vx = 0;
    ball.body.vy = 0;
  }

  /**
   * Nudge a ball's position by `distance` pixels along `angle` (radians).
   * Uses ball.body as the position source so stepLogic-only tests (no physics.step())
   * remain correct. Also updates the underlying physics body for real matches.
   * Used during the sword combo's advance phase.
   */
  nudge(ball: Ball, angle: number, distance: number): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    // Clamp to the arena interior so combo advance can't push a frozen ball
    // through a wall (the body is static during a combo and won't collide).
    const r = ball.config.radius;
    const newX = clamp(
      ball.body.x + Math.cos(angle) * distance,
      r,
      ARENA.width - r,
    );
    const newY = clamp(
      ball.body.y + Math.sin(angle) * distance,
      r,
      ARENA.height - r,
    );
    Body.setPosition(body, { x: newX, y: newY });
    ball.body.x = newX;
    ball.body.y = newY;
  }

  /**
   * Apply a forward dash velocity to a ball along `angle` at `speed` px/tick.
   * Restores dynamic mode first if the ball was frozen.
   * Writes velocity directly to ball.body so stepLogic-only tests see the change.
   */
  dash(ball: Ball, angle: number, speed: number): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    if (body.isStatic) Body.setStatic(body, false);
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    Body.setVelocity(body, { x: vx, y: vy });
    ball.body.vx = vx;
    ball.body.vy = vy;
  }

  /** Reset a ball to its spawn point. Dummies restore to center/circle-start. */
  respawn(ball: Ball, spawn: { x: number; y: number }): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    const dm = ball.config.dummy;
    if (dm && (dm.mode === "static" || dm.mode === "circle")) {
      const startAngle = Math.random() * Math.PI * 2;
      const newX =
        dm.mode === "circle"
          ? ARENA_CENTER.x + Math.cos(startAngle) * dm.circleRadius
          : ARENA_CENTER.x;
      const newY =
        dm.mode === "circle"
          ? ARENA_CENTER.y + Math.sin(startAngle) * dm.circleRadius
          : ARENA_CENTER.y;
      Body.setPosition(body, { x: newX, y: newY });
      if (dm.mode === "circle") this.circleAngles.set(ball, startAngle);
    } else {
      Body.setPosition(body, { x: spawn.x, y: spawn.y });
      this.giveRandomVelocity(body);
    }
    this.syncBall(ball);
  }
}

export { ARENA };
