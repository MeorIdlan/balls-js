import { describe, it, expect } from "vitest";
import { Physics } from "../src/game/Physics";
import { Ball } from "../src/game/Ball";
import { getBallConfig, ARENA } from "../src/config/BallConfig";
import { SPAWN_POINTS } from "../src/game/Arena";

describe("Physics", () => {
  it("creates a body for a ball and mirrors its state onto the entity", () => {
    const physics = new Physics();
    const ball = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });
    physics.addBall(ball, SPAWN_POINTS.a);
    expect(physics.bodyOf(ball)).toBeDefined();
    expect(ball.body.x).toBeCloseTo(SPAWN_POINTS.a.x);
    expect(ball.body.y).toBeCloseTo(SPAWN_POINTS.a.y);
  });

  it("gives a non-zero initial velocity at spawn", () => {
    const physics = new Physics();
    const ball = new Ball(getBallConfig("dagger"), {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    });
    physics.addBall(ball, SPAWN_POINTS.b);
    expect(Math.hypot(ball.body.vx, ball.body.vy)).toBeGreaterThan(0);
  });

  it("keeps the ball inside the arena walls after many steps", () => {
    const physics = new Physics();
    const ball = new Ball(getBallConfig("shield"), {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
    });
    physics.addBall(ball, SPAWN_POINTS.a);
    for (let i = 0; i < 600; i++) physics.step();
    const r = ball.config.radius;
    expect(ball.body.x).toBeGreaterThanOrEqual(-r);
    expect(ball.body.x).toBeLessThanOrEqual(ARENA.width + r);
    expect(ball.body.y).toBeGreaterThanOrEqual(-r);
    expect(ball.body.y).toBeLessThanOrEqual(ARENA.height + r);
  });

  it("clamps a nudge to the arena interior so a frozen ball can't cross a wall", () => {
    const physics = new Physics();
    const ball = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });
    physics.addBall(ball, SPAWN_POINTS.b);
    const r = ball.config.radius;
    // Park the ball next to the right wall, then nudge hard to the right.
    ball.body.x = ARENA.width - r;
    ball.body.y = ARENA.height / 2;
    physics.nudge(ball, 0, 500); // push +x well past the wall
    expect(ball.body.x).toBeCloseTo(ARENA.width - r);
    // Nudge hard upward past the top wall.
    physics.nudge(ball, -Math.PI / 2, 500);
    expect(ball.body.y).toBeCloseTo(r);
  });
});
