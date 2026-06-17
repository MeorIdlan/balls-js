import { describe, it, expect, vi, afterEach } from "vitest";
import { Match } from "../src/game/Match";
import { getBallConfig, getDummyConfig, DUMMY } from "../src/config/BallConfig";
import type { BallController } from "../src/controllers/BallController";
import type { StateVector } from "../src/types";

afterEach(() => {
  vi.restoreAllMocks();
});

/** Controller that always returns a fixed action. */
class Fixed implements BallController {
  constructor(private action: number) {}
  getAction(_s: StateVector): number {
    return this.action;
  }
}

function place(match: Match) {
  // Put A just left of B, facing right (+x), within sword reach.
  match.ballA.body.x = 100;
  match.ballA.body.y = 100;
  match.ballA.body.vx = 5;
  match.ballA.body.vy = 0;
  match.ballB.body.x =
    100 + match.ballA.config.radius + match.ballB.config.radius + 10;
  match.ballB.body.y = 100;
  match.ballB.body.vx = 0;
  match.ballB.body.vy = 0;
}

/**
 * Step a match until the sword combo is no longer active (returns after the
 * thrust fires) or until `maxTicks` is reached. Returns aggregated comboHits.
 */
function runComboToCompletion(
  match: Match,
  actionFirst: number,
  maxTicks = 120,
): { comboHits: number; comboCompleted: boolean; hpAfter: number } {
  let totalHits = 0;
  let comboCompleted = false;
  let tick = 0;
  let action = actionFirst;
  while (tick < maxTicks) {
    const res = match.stepLogic(action, 0);
    totalHits += res.eventsA.comboHits;
    comboCompleted = comboCompleted || res.eventsA.comboCompleted;
    action = 0; // only press combo on first tick
    tick++;
    if (!match.ballA.comboActive && tick > 1) break;
  }
  return { comboHits: totalHits, comboCompleted, hpAfter: match.ballB.health };
}

describe("Match", () => {
  it("lands a sword combo on an in-range opponent and accumulates bonus damage", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(1), // A fires combo
      new Fixed(0), // B waits
    );
    place(match);
    const startHp = match.ballB.health;
    const { comboHits, comboCompleted, hpAfter } = runComboToCompletion(
      match,
      1,
    );
    expect(comboHits).toBeGreaterThan(0);
    expect(hpAfter).toBeLessThan(startHp);
    expect(comboCompleted).toBe(true);
    expect(match.ballA.bonusDamage).toBeGreaterThan(0);
    expect(match.ballA.ability1CooldownTicks).toBeGreaterThan(0); // on cooldown now
  });

  it("combo locks the ball: action is ignored mid-combo", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(1),
      new Fixed(0),
    );
    place(match);
    // Start the combo.
    match.stepLogic(1, 0);
    expect(match.ballA.comboActive).toBe(true);
    // Even if we send action=1 again while combo is running, a second combo
    // cannot start — the cooldown also prevents it.
    const res = match.stepLogic(1, 0);
    expect(res.eventsA.wastedAbility).toBe(false); // action was silently ignored
    expect(match.ballA.comboActive).toBe(true);
  });

  it("flags a wasted ability when the combo is fired on cooldown", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    place(match);
    // Put sword on cooldown manually.
    match.ballA.setAbility1Cooldown(50);
    const res = match.stepLogic(1, 0);
    expect(res.eventsA.wastedAbility).toBe(true);
    expect(match.ballA.comboActive).toBe(false);
  });

  it("applies a bleed instance from a dagger orbit hit", () => {
    const match = new Match(
      getBallConfig("dagger"),
      getBallConfig("sword"),
      new Fixed(0),
      new Fixed(0),
    );
    // Place sword opponent exactly on a dagger orbit position at tick 0 (phase 0).
    const dg = getBallConfig("dagger").dagger!;
    match.ballA.body.x = 100;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 1;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 100 + dg.orbitRadius;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    match.stepLogic(0, 0);
    expect(match.ballB.activeBleedCount).toBeGreaterThan(0);
    expect(match.ballA.bonusBleedDamage).toBeGreaterThan(0);
  });

  it("spawns projectile daggers and hits opponent on contact", () => {
    // Zero the random throw spread so the fanned daggers fly straight ahead and
    // reliably reach the opponent (the test verifies projectile hits, not spread).
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const dg = getBallConfig("dagger").dagger!;
    const match = new Match(
      getBallConfig("dagger"),
      getBallConfig("sword"),
      new Fixed(1), // throw at angle 0 (action 1 = 0°)
      new Fixed(0),
    );
    match.ballA.body.x = 200;
    match.ballA.body.y = 300;
    match.ballA.body.vx = 1;
    match.ballA.body.vy = 0;
    // Place opponent ~6 ticks away at thrownSpeed=16 so daggers are in flight.
    match.ballB.body.x = 300;
    match.ballB.body.y = 300;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;

    const startHp = match.ballB.health;
    // Throw on tick 0.
    match.stepLogic(1, 0);
    // Daggers should be in flight (not yet at opponent 100px away).
    expect(match.thrownDaggers.length).toBeGreaterThan(0);

    // Advance until daggers reach the opponent or expire.
    let hit = false;
    for (let t = 0; t < dg.thrownLifetimeTicks; t++) {
      match.stepLogic(0, 0);
      if (match.ballB.health < startHp) {
        hit = true;
        break;
      }
    }
    expect(hit).toBe(true);
  });

  it("despawns thrown daggers that leave the arena", () => {
    const match = new Match(
      getBallConfig("dagger"),
      getBallConfig("sword"),
      new Fixed(1),
      new Fixed(0),
    );
    // Place dagger ball near right edge, opponent far away so daggers miss.
    match.ballA.body.x = 900;
    match.ballA.body.y = 360;
    match.ballA.body.vx = 1;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 50;
    match.ballB.body.y = 50;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    match.stepLogic(1, 0); // throws daggers rightward (action 1 = 0°)
    const initial = match.thrownDaggers.length;
    expect(initial).toBeGreaterThan(0);
    // After enough ticks daggers cross the arena boundary and despawn.
    for (let t = 0; t < 120; t++) match.stepLogic(0, 0);
    expect(match.thrownDaggers.length).toBe(0);
  });

  it("parries projectiles entering the sword slash arc during a combo", () => {
    // Deterministic throw: spread 0 → daggers fly exactly along the aim.
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    match.ballA.body.x = 200;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 1; // facing +x, toward the dagger ball
    match.ballA.body.vy = 0;
    match.ballB.body.x = 300;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    const startHp = match.ballA.health;
    // A starts a combo aimed at +x (action 1 = 0 rad); B throws leftward (action 5 = π).
    match.stepLogic(1, 5);
    expect(match.ballA.comboActive).toBe(true);
    expect(match.thrownDaggers.length).toBeGreaterThan(0);
    // The daggers fly into the slash arc and are parried before reaching A.
    for (let t = 0; t < 20; t++) {
      match.stepLogic(0, 0);
      if (match.thrownDaggers.length === 0) break;
    }
    expect(match.thrownDaggers.length).toBe(0);
    expect(match.ballA.health).toBe(startHp);
  });

  it("despawns projectiles entering the shield hitbox during special mode", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const match = new Match(
      getBallConfig("shield"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    match.ballA.body.x = 200;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 0;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 300;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    const startHp = match.ballA.health;
    // A activates the shield special (action 1, shieldAngle defaults to 0 = +x);
    // B throws leftward (action 5 = π) into the shield arc.
    match.stepLogic(1, 5);
    expect(match.ballA.isInShieldSpecial).toBe(true);
    expect(match.thrownDaggers.length).toBeGreaterThan(0);
    for (let t = 0; t < 20; t++) {
      match.stepLogic(0, 0);
      if (match.thrownDaggers.length === 0) break;
    }
    expect(match.thrownDaggers.length).toBe(0);
    expect(match.ballA.health).toBe(startHp);
  });

  it("does not parry projectiles when not in combo or shield special", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const match = new Match(
      getBallConfig("shield"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    match.ballA.body.x = 200;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 0;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 300;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    const startHp = match.ballA.health;
    // A waits (no special); B throws leftward into A. The projectile is NOT
    // parried and lands a hit.
    match.stepLogic(0, 5);
    expect(match.ballA.isInShieldSpecial).toBe(false);
    let hit = false;
    for (let t = 0; t < 20; t++) {
      match.stepLogic(0, 0);
      if (match.ballA.health < startHp) {
        hit = true;
        break;
      }
    }
    expect(hit).toBe(true);
  });

  it("ends the match and yields terminal rewards when a ball dies", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("dagger"),
      new Fixed(0),
      new Fixed(0),
    );
    place(match);
    match.ballB.takeDamage(getBallConfig("dagger").maxHealth); // kill B
    const res = match.stepLogic(0, 0);
    expect(res.done).toBe(true);
    expect(res.rewardA).toBeGreaterThan(8);
    expect(res.rewardB).toBeLessThan(-8);
  });

  it("deals contact damage when the shield arc overlaps the opponent", () => {
    const match = new Match(
      getBallConfig("shield"),
      getBallConfig("sword"),
      new Fixed(0),
      new Fixed(0),
    );
    const sh = getBallConfig("shield").shield!;
    // Shield A faces +x; place B inside the arc band (arcOffset..arcOffset+thickness).
    match.ballA.body.x = 100;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 5;
    match.ballA.body.vy = 0;
    match.ballB.body.x = 100 + sh.arcOffset + sh.arcThickness / 2;
    match.ballB.body.y = 100;
    match.ballB.body.vx = 0;
    match.ballB.body.vy = 0;
    const startHp = match.ballB.health;
    const res = match.stepLogic(0, 0);
    expect(match.ballB.health).toBeLessThan(startHp);
    expect(res.eventsA.damageDealt).toBeGreaterThan(0);
  });

  it("only deals shield contact damage once per entry into the hitbox", () => {
    const match = new Match(
      getBallConfig("shield"),
      getBallConfig("sword"),
      new Fixed(0),
      new Fixed(0),
    );
    const sh = getBallConfig("shield").shield!;
    match.ballA.body.x = 100;
    match.ballA.body.y = 100;
    match.ballA.body.vx = 5;
    match.ballA.body.vy = 0;
    const inside = () => {
      match.ballB.body.x = 100 + sh.arcOffset + sh.arcThickness / 2;
      match.ballB.body.y = 100;
      match.ballB.body.vx = 0;
      match.ballB.body.vy = 0;
    };
    const outside = () => {
      // Far away, well outside the arc band.
      match.ballB.body.x = 600;
      match.ballB.body.y = 600;
    };

    inside();
    const first = match.stepLogic(0, 0);
    expect(first.eventsA.damageDealt).toBeGreaterThan(0);

    // Staying inside on the next tick deals no further damage.
    inside();
    const second = match.stepLogic(0, 0);
    expect(second.eventsA.damageDealt).toBe(0);

    // Leaving the hitbox re-arms the contact.
    outside();
    match.stepLogic(0, 0);

    // Re-entering deals damage again.
    inside();
    const third = match.stepLogic(0, 0);
    expect(third.eventsA.damageDealt).toBeGreaterThan(0);
  });

  it("dummy deals contact damage on entry and sets dummyContactHits", () => {
    const match = new Match(
      getBallConfig("sword"),
      getDummyConfig("static"),
      new Fixed(0),
      new Fixed(0),
    );
    // Place sword inside the combined radius of sword + dummy (touching).
    const combined = getBallConfig("sword").radius + getDummyConfig("static").radius;
    match.ballA.body.x = DUMMY.circleRadius; // dummy is at arena center; move A close
    match.ballA.body.y = 0;
    match.ballB.body.x = DUMMY.circleRadius + combined - 1; // overlapping
    match.ballB.body.y = 0;

    // Swap: in Match, ballB is the dummy. Put learner (A) at center and dummy (B) next to it.
    match.ballA.body.x = 200;
    match.ballA.body.y = 200;
    match.ballB.body.x = 200 + combined - 1;
    match.ballB.body.y = 200;

    const startHp = match.ballA.health;
    const res = match.stepLogic(0, 0);
    expect(res.eventsA.dummyContactHits).toBe(1);
    expect(match.ballA.health).toBeLessThan(startHp);
    expect(match.ballA.health).toBeGreaterThanOrEqual(1); // clamped
  });

  it("dummy contact damage fires only on entry, not every overlapping tick", () => {
    const match = new Match(
      getBallConfig("sword"),
      getDummyConfig("static"),
      new Fixed(0),
      new Fixed(0),
    );
    const combined = getBallConfig("sword").radius + getDummyConfig("static").radius;
    match.ballA.body.x = 200;
    match.ballA.body.y = 200;
    match.ballB.body.x = 200 + combined - 1;
    match.ballB.body.y = 200;

    const res1 = match.stepLogic(0, 0);
    expect(res1.eventsA.dummyContactHits).toBe(1);

    // Stay touching — should NOT fire again.
    const res2 = match.stepLogic(0, 0);
    expect(res2.eventsA.dummyContactHits).toBe(0);
  });

  it("learner never dies from dummy contact, regardless of how long they touch", () => {
    const match = new Match(
      getBallConfig("sword"),
      getDummyConfig("static"),
      new Fixed(0),
      new Fixed(0),
    );
    // Place learner so it overlaps the dummy but NOT in the sword's passive hitbox
    // (which could kill the dummy via escalating bonusDamage). Put the dummy above
    // the learner so the sword's +x facing hitbox doesn't reach it.
    const combined = getBallConfig("sword").radius + getDummyConfig("static").radius;
    match.ballA.body.x = 300;
    match.ballA.body.y = 300;
    match.ballA.body.vx = 1; // facing +x so hitbox is away from dummy (dummy is above)
    match.ballA.body.vy = 0;
    match.ballB.body.x = 300;
    match.ballB.body.y = 300 - (combined - 1); // dummy directly above, outside sword hitbox

    // The dummy contact fires once on entry. Even if the learner stays in contact for
    // 1800 ticks, it can never drop below 1 HP.
    for (let t = 0; t < 1800; t++) {
      match.stepLogic(0, 0);
    }
    expect(match.ballA.health).toBeGreaterThanOrEqual(1);
    expect(match.ballA.alive).toBe(true);
  });

  it("counts a sword passive contact hit toward the combo bonus accumulator", () => {
    const match = new Match(
      getBallConfig("sword"),
      getBallConfig("sword"),
      new Fixed(0),
      new Fixed(0),
    );
    place(match); // A faces +x with B inside the rectangle passive hitbox
    const sw = getBallConfig("sword").sword!;
    expect(match.ballA.bonusDamage).toBe(0);
    match.stepLogic(0, 0); // A waits — only the passive contact fires
    expect(match.ballA.bonusDamage).toBeCloseTo(sw.bonusDamagePerHit);
  });
});
