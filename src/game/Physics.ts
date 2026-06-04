import Matter from "matter-js";
import type { Ball } from "./Ball";
import { ARENA, PHYSICS } from "../config/BallConfig";
import { createArenaWalls } from "./Arena";

const { Engine, World, Bodies, Body } = Matter;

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
