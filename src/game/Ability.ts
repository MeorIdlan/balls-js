import type { Ball, BodyState } from "./Ball";

export interface Point {
  x: number;
  y: number;
}

/** Direction a ball faces = direction of its current velocity. */
export function facingAngle(body: BodyState): number {
  return Math.atan2(body.vy, body.vx);
}

/** Smallest absolute angle between two directions, in [0, PI]. */
export function angularDistance(a: number, b: number): number {
  let d = Math.abs(a - b) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/** Angle of the vector from `from` to `to`. */
export function angleTo(from: Point, to: Point): number {
  return Math.atan2(to.y - from.y, to.x - from.x);
}

/**
 * Whether `target` lies within a wedge of half-angle `halfAngle` centred on
 * `facing`, within `reach` beyond the two radii.
 */
export function isInArc(
  selfPos: Point,
  facing: number,
  halfAngle: number,
  reach: number,
  selfRadius: number,
  targetPos: Point,
  targetRadius: number,
): boolean {
  const dist = Math.hypot(targetPos.x - selfPos.x, targetPos.y - selfPos.y);
  const surfaceGap = dist - selfRadius - targetRadius;
  if (surfaceGap > reach) return false;
  const toTarget = angleTo(selfPos, targetPos);
  return angularDistance(facing, toTarget) <= halfAngle;
}

/**
 * Whether `target` overlaps an annular wedge centred on `facing`: an arc of
 * half-angle `halfAngle` whose radial band runs from `innerOffset` to
 * `outerOffset` (both measured in px from `selfPos`). Used for the sword's
 * slash hitbox, which is defined by explicit inner/outer radii rather than a
 * surface reach.
 */
export function isInArcBand(
  selfPos: Point,
  facing: number,
  halfAngle: number,
  innerOffset: number,
  outerOffset: number,
  targetPos: Point,
  targetRadius: number,
): boolean {
  const dist = Math.hypot(targetPos.x - selfPos.x, targetPos.y - selfPos.y);
  // The target circle must overlap the radial band [innerOffset, outerOffset].
  if (dist - targetRadius > outerOffset) return false;
  if (dist + targetRadius < innerOffset) return false;
  const toTarget = angleTo(selfPos, targetPos);
  return angularDistance(facing, toTarget) <= halfAngle;
}

/** An ability can fire only when its cooldown has fully elapsed. */
export function canFire(cooldownTicks: number): boolean {
  return cooldownTicks <= 0;
}

/**
 * Whether a circular `target` overlaps an axis-aligned-then-rotated rectangle
 * hitbox emanating from `selfPos` along `facing`.
 *
 * The rectangle starts `offset` px from the centre, extends `length` px along
 * the facing direction, and is `width` px wide (centred on the axis).
 *
 * Detection: transform target into the hitbox's local frame (rotate by -facing),
 * then do a standard circle-vs-AABB overlap test.
 */
export function isInRectHitbox(
  selfPos: Point,
  facing: number,
  offset: number,
  length: number,
  width: number,
  targetPos: Point,
  targetRadius: number,
): boolean {
  // Translate to self origin
  const dx = targetPos.x - selfPos.x;
  const dy = targetPos.y - selfPos.y;
  // Rotate into hitbox local frame
  const cos = Math.cos(-facing);
  const sin = Math.sin(-facing);
  const lx = dx * cos - dy * sin; // along facing axis
  const ly = dx * sin + dy * cos; // perpendicular axis
  // AABB of hitbox in local frame: x in [offset, offset+length], y in [-width/2, width/2]
  const nearX = offset;
  const farX = offset + length;
  const halfW = width / 2;
  // Closest point on AABB to circle centre
  const cx = Math.max(nearX, Math.min(farX, lx));
  const cy = Math.max(-halfW, Math.min(halfW, ly));
  return Math.hypot(lx - cx, ly - cy) <= targetRadius;
}

export interface DamageResult {
  /** Damage actually applied to health after shield reduction. */
  applied: number;
  /** Damage absorbed by the shield (0 if not blocked). */
  absorbed: number;
  /** Whether the shield blocked (and the block was registered). */
  blocked: boolean;
}

/**
 * Apply `rawDamage` to `target`, accounting for a Shield ball's directional
 * block. `hitAngle` is the direction from the target's centre toward the source
 * of the hit. If the target is a Shield and the hit lands within its currently
 * active shield arc, damage is reduced by the asymptotic curve (or the special
 * flat value) and a block is registered, advancing the curve.
 */
export function applyDamageWithShield(
  target: Ball,
  rawDamage: number,
  hitAngle: number,
): DamageResult {
  const shield = target.config.shield;
  if (!shield) {
    target.takeDamage(rawDamage);
    return { applied: rawDamage, absorbed: 0, blocked: false };
  }

  const facing = target.isInShieldSpecial
    ? target.shieldAngle
    : facingAngle(target.body);
  const halfWidth = target.isInShieldSpecial
    ? shield.specialArcHalfWidth
    : shield.passiveArcHalfWidth;

  const blocks = angularDistance(facing, hitAngle) <= halfWidth;
  if (!blocks) {
    target.takeDamage(rawDamage);
    return { applied: rawDamage, absorbed: 0, blocked: false };
  }

  const reduction = target.shieldReduction();
  const applied = rawDamage * (1 - reduction);
  const absorbed = rawDamage - applied;
  target.takeDamage(applied);
  target.registerBlock();
  return { applied, absorbed, blocked: true };
}
