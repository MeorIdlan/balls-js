import Matter from "matter-js";
import type { Ball } from "./Ball";
import { ARENA, PHYSICS } from "../config/BallConfig";
import { createArenaWalls } from "./Arena";

const { Engine, World, Bodies, Body } = Matter;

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

  constructor() {
    this.engine = Engine.create();
    this.engine.gravity.y = PHYSICS.gravityY;
    this.engine.gravity.x = 0;
    World.add(this.engine.world, createArenaWalls());
  }

  /** Create a circular body for a ball at a spawn point with random velocity. */
  addBall(ball: Ball, spawn: { x: number; y: number }): Matter.Body {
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
    Engine.update(this.engine, deltaMs);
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

  /** Reset both balls to spawn points with fresh random velocities. */
  respawn(ball: Ball, spawn: { x: number; y: number }): void {
    const body = this.bodies.get(ball);
    if (!body) return;
    Body.setPosition(body, { x: spawn.x, y: spawn.y });
    this.giveRandomVelocity(body);
    this.syncBall(ball);
  }
}

export { ARENA };
