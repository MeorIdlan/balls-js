import { describe, it, expect } from "vitest";
import Matter from "matter-js";
import { Physics } from "../src/game/Physics";
import { Ball } from "../src/game/Ball";
import { getBallConfig, getDummyConfig, ARENA } from "../src/config/BallConfig";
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

  it("static dummy spawns at arena center and does not move under gravity", () => {
    const physics = new Physics();
    const dummy = new Ball(getDummyConfig("static"), { x: 0, y: 0, vx: 0, vy: 0 });
    physics.addBall(dummy, SPAWN_POINTS.b);

    const cx = ARENA.width / 2;
    const cy = ARENA.height / 2;
    expect(dummy.body.x).toBeCloseTo(cx);
    expect(dummy.body.y).toBeCloseTo(cy);

    // Run 120 ticks — a static body must not fall.
    for (let i = 0; i < 120; i++) physics.step();
    expect(dummy.body.x).toBeCloseTo(cx);
    expect(dummy.body.y).toBeCloseTo(cy);
  });

  it("static dummy does not move when a normal ball collides with it", () => {
    const physics = new Physics();
    const dummy = new Ball(getDummyConfig("static"), { x: 0, y: 0, vx: 0, vy: 0 });
    const learner = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });
    physics.addBall(dummy, SPAWN_POINTS.a);
    physics.addBall(learner, SPAWN_POINTS.b);

    const beforeX = dummy.body.x;
    const beforeY = dummy.body.y;
    for (let i = 0; i < 180; i++) physics.step();
    expect(dummy.body.x).toBeCloseTo(beforeX);
    expect(dummy.body.y).toBeCloseTo(beforeY);
  });

  it("free dummy falls more slowly than a normal ball under gravity", () => {
    const physics = new Physics();
    const dummy = new Ball(getDummyConfig("free"), { x: 0, y: 0, vx: 0, vy: 0 });
    const normal = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });

    const startY = ARENA.height * 0.25;
    physics.addBall(dummy, { x: ARENA.width * 0.3, y: startY });
    physics.addBall(normal, { x: ARENA.width * 0.7, y: startY });

    // Zero out the random initial velocity so only gravity drives the comparison.
    Matter.Body.setVelocity(physics.bodyOf(dummy)!, { x: 0, y: 0 });
    Matter.Body.setVelocity(physics.bodyOf(normal)!, { x: 0, y: 0 });

    for (let i = 0; i < 60; i++) physics.step();
    // Both fall, but the free dummy falls noticeably less due to gravity counter-force.
    expect(dummy.body.y).toBeGreaterThan(startY);
    expect(normal.body.y).toBeGreaterThan(startY);
    expect(dummy.body.y).toBeLessThan(normal.body.y);
  });

  it("circle dummy orbits around arena center", () => {
    const physics = new Physics();
    const dummy = new Ball(getDummyConfig("circle"), { x: 0, y: 0, vx: 0, vy: 0 });
    physics.addBall(dummy, SPAWN_POINTS.b);

    const cx = ARENA.width / 2;
    const cy = ARENA.height / 2;
    const cfg = dummy.config.dummy!;

    // After many steps the dummy should remain on the circle (constant distance from center).
    for (let i = 0; i < 100; i++) physics.step();
    const dist = Math.hypot(dummy.body.x - cx, dummy.body.y - cy);
    expect(dist).toBeCloseTo(cfg.circleRadius, 0);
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

  describe("floor rescue (dummy matches)", () => {
    it("does not rescue in a normal match (rescueStuckBalls=false)", () => {
      const physics = new Physics();
      const ball = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });
      physics.addBall(ball, SPAWN_POINTS.a);
      const body = physics.bodyOf(ball)!;
      // Force ball into rescue zone with near-zero vy.
      Matter.Body.setPosition(body, { x: ARENA.width / 2, y: ARENA.height * 0.9 });
      Matter.Body.setVelocity(body, { x: 5, y: 0 });
      physics.step();
      // vy should remain near zero — no rescue fired.
      expect(Math.abs(ball.body.vy)).toBeLessThan(3);
    });

    it("kicks a floor-hugging ball upward when rescueStuckBalls=true", () => {
      const physics = new Physics({ rescueStuckBalls: true });
      const ball = new Ball(getBallConfig("sword"), { x: 0, y: 0, vx: 0, vy: 0 });
      physics.addBall(ball, SPAWN_POINTS.a);
      const body = physics.bodyOf(ball)!;
      // Force the ball into rescue zone with near-zero vy.
      Matter.Body.setPosition(body, { x: ARENA.width / 2, y: ARENA.height * 0.9 });
      Matter.Body.setVelocity(body, { x: 5, y: 0.5 });
      physics.step();
      // After rescue the ball should be moving upward (vy < 0 in screen coords).
      expect(ball.body.vy).toBeLessThan(0);
    });

    it("does not rescue the dummy ball itself", () => {
      const physics = new Physics({ rescueStuckBalls: true });
      const dummy = new Ball(getDummyConfig("static"), { x: 0, y: 0, vx: 0, vy: 0 });
      physics.addBall(dummy, { x: ARENA.width / 2, y: ARENA.height / 2 });
      const body = physics.bodyOf(dummy)!;
      Matter.Body.setPosition(body, { x: ARENA.width / 2, y: ARENA.height * 0.9 });
      const vyBefore = body.velocity.y;
      physics.step();
      // Dummy is static so velocity is always 0; rescue must not have changed this.
      expect(dummy.body.vy).toBeCloseTo(vyBefore);
    });
  });
});
