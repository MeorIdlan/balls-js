import Matter from "matter-js";
import { ARENA } from "../config/BallConfig";

const { Bodies } = Matter;

/**
 * Builds the four static walls that fully enclose the rectangular arena.
 * Balls bounce off these with full restitution — boundaries are the only thing
 * that contains the otherwise physics-driven motion.
 */
export function createArenaWalls(): Matter.Body[] {
  const { width, height, wallThickness: t, wallRestitution } = ARENA;
  const opts = { isStatic: true, restitution: wallRestitution, friction: 0 };
  const half = t / 2;
  return [
    Bodies.rectangle(width / 2, -half, width + t * 2, t, opts), // top
    Bodies.rectangle(width / 2, height + half, width + t * 2, t, opts), // bottom
    Bodies.rectangle(-half, height / 2, t, height + t * 2, opts), // left
    Bodies.rectangle(width + half, height / 2, t, height + t * 2, opts), // right
  ];
}

/** Two opposite spawn points used to place the two balls at match start. */
export const SPAWN_POINTS = {
  a: { x: ARENA.width * 0.2, y: ARENA.height * 0.5 },
  b: { x: ARENA.width * 0.8, y: ARENA.height * 0.5 },
} as const;
