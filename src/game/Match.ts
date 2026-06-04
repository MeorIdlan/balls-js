import type { BallConfig } from "../config/BallConfig";
import { Ball } from "./Ball";
import { Physics } from "./Physics";
import { SPAWN_POINTS } from "./Arena";
import type { BallController } from "../controllers/BallController";
import { encodeState } from "../ai/StateEncoder";
import { decodeAction } from "../ai/ActionDecoder";
import { BleedInstance } from "./BleedInstance";
import {
  facingAngle,
  angleTo,
  angularDistance,
  isInArc,
  canFire,
  applyDamageWithShield,
} from "./Ability";
import {
  emptyEvents,
  computeReward,
  outcomeFor,
  type TickEvents,
} from "./Reward";

export interface StepResult {
  actionA: number;
  actionB: number;
  eventsA: TickEvents;
  eventsB: TickEvents;
  rewardA: number;
  rewardB: number;
  done: boolean;
}

/**
 * Orchestrates a single 1v1 match: it owns the two balls, the physics world,
 * and the per-tick game loop described in specs/start.md.
 *
 * Combat resolution here is a faithful-but-simplified scaffold:
 *  - the sword combo resolves its hits on the firing tick (the no-cancel,
 *    multi-tick animation is a future refinement),
 *  - thrown daggers use an instantaneous raycast approximation rather than
 *    travelling projectile entities.
 * Both are isolated behind this class so they can be deepened without touching
 * the AI, physics, or rendering layers.
 */
export class Match {
  readonly physics: Physics;
  readonly ballA: Ball;
  readonly ballB: Ball;
  private readonly controllerA: BallController;
  private readonly controllerB: BallController;
  private tickCount = 0;
  done = false;

  constructor(
    configA: BallConfig,
    configB: BallConfig,
    controllerA: BallController,
    controllerB: BallController,
    physics: Physics = new Physics(),
  ) {
    this.physics = physics;
    this.controllerA = controllerA;
    this.controllerB = controllerB;
    this.ballA = new Ball(configA, { x: 0, y: 0, vx: 0, vy: 0 });
    this.ballB = new Ball(configB, { x: 0, y: 0, vx: 0, vy: 0 });
    this.physics.addBall(this.ballA, SPAWN_POINTS.a);
    this.physics.addBall(this.ballB, SPAWN_POINTS.b);
  }

  reset(): void {
    this.ballA.resetForMatch();
    this.ballB.resetForMatch();
    this.physics.respawn(this.ballA, SPAWN_POINTS.a);
    this.physics.respawn(this.ballB, SPAWN_POINTS.b);
    this.tickCount = 0;
    this.done = false;
  }

  /** One full tick: physics → decide → execute → passives → bleeds → cooldowns. */
  step(): StepResult {
    this.physics.step();
    const stateA = encodeState(this.ballA, this.ballB);
    const stateB = encodeState(this.ballB, this.ballA);
    const actionA = this.controllerA.getAction(stateA);
    const actionB = this.controllerB.getAction(stateB);
    return this.stepLogic(actionA, actionB);
  }

  /**
   * Run all non-physics tick logic for the given actions. Exposed separately so
   * deterministic tests can position balls and drive actions without physics.
   */
  stepLogic(actionA: number, actionB: number): StepResult {
    const eventsA = emptyEvents();
    const eventsB = emptyEvents();

    this.executeAction(this.ballA, actionA, this.ballB, eventsA, eventsB);
    this.executeAction(this.ballB, actionB, this.ballA, eventsB, eventsA);

    this.resolvePassives(this.ballA, this.ballB, eventsA, eventsB);
    this.resolvePassives(this.ballB, this.ballA, eventsB, eventsA);

    // Bleeds afflict the ball that stores them; credit the opponent.
    const bleedOnA = this.ballA.tickBleeds();
    const bleedOnB = this.ballB.tickBleeds();
    eventsA.damageTaken += bleedOnA;
    eventsB.damageTaken += bleedOnB;
    eventsB.bleedDamageDealt += bleedOnA; // B's daggers bleed A
    eventsA.bleedDamageDealt += bleedOnB;
    eventsB.opponentBleedStacks = this.ballA.activeBleedCount;
    eventsA.opponentBleedStacks = this.ballB.activeBleedCount;

    this.ballA.tickCooldowns();
    this.ballB.tickCooldowns();
    this.tickCount += 1;

    // Shield idle-special penalty: in special mode but blocked nothing.
    if (this.ballA.config.shield && this.ballA.isInShieldSpecial && eventsA.damageAbsorbedFraction === 0) {
      eventsA.idleSpecial = true;
    }
    if (this.ballB.config.shield && this.ballB.isInShieldSpecial && eventsB.damageAbsorbedFraction === 0) {
      eventsB.idleSpecial = true;
    }

    this.done = !this.ballA.alive || !this.ballB.alive;
    const outcomeA = outcomeFor(this.ballA, this.ballB);
    const outcomeB = outcomeFor(this.ballB, this.ballA);

    return {
      actionA,
      actionB,
      eventsA,
      eventsB,
      rewardA: computeReward(this.ballA.config, eventsA, outcomeA),
      rewardB: computeReward(this.ballB.config, eventsB, outcomeB),
      done: this.done,
    };
  }

  // -- ability execution -----------------------------------------------------

  private executeAction(
    self: Ball,
    action: number,
    opp: Ball,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): void {
    const decoded = decodeAction(self.config, action);
    switch (decoded.kind) {
      case "wait":
      case "noop":
        return;
      case "combo":
        this.fireCombo(self, opp, selfEv, oppEv);
        return;
      case "activateSpecial":
        if (canFire(self.ability1CooldownTicks)) {
          self.enterShieldSpecial();
          self.setAbility1Cooldown(self.config.shield!.specialCooldownTicks);
        } else {
          selfEv.wastedAbility = true;
        }
        return;
      case "aimShield":
        self.shieldAngle = decoded.angle;
        return;
      case "throw":
        this.throwDaggers(self, opp, decoded.angle, selfEv, oppEv);
        return;
    }
  }

  private fireCombo(self: Ball, opp: Ball, selfEv: TickEvents, oppEv: TickEvents): void {
    const sw = self.config.sword!;
    if (!canFire(self.ability1CooldownTicks)) {
      selfEv.wastedAbility = true;
      return;
    }
    self.setAbility1Cooldown(sw.comboCooldownTicks);
    const facing = facingAngle(self.body);
    let hits = 0;

    const totalSwings = sw.arcSwings + 1; // arcs + thrust
    for (let i = 0; i < totalSwings; i++) {
      const isThrust = i === totalSwings - 1;
      const halfAngle = isThrust ? Math.PI / 12 : sw.arcHalfAngle;
      const base = isThrust ? sw.thrustDamage : sw.comboArcDamage;
      const inRange = isInArc(
        self.body,
        facing,
        halfAngle,
        sw.reach,
        self.config.radius,
        opp.body,
        opp.config.radius,
      );
      if (inRange) {
        const applied = this.applyHit(self, opp, base + self.bonusDamage, selfEv, oppEv);
        if (applied > 0) {
          hits += 1;
          self.addBonusDamage(sw.bonusDamagePerHit);
        }
      }
    }
    selfEv.comboHits = hits;
    selfEv.comboCompleted = hits === totalSwings;
    if (hits === 0) selfEv.wastedAbility = true;
  }

  private throwDaggers(
    self: Ball,
    opp: Ball,
    arcCenter: number,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): void {
    const dg = self.config.dagger!;
    if (!canFire(self.ability1CooldownTicks)) {
      selfEv.wastedAbility = true;
      return;
    }
    self.setAbility1Cooldown(dg.throwCooldownTicks);
    const toOpp = angleTo(self.body, opp.body);
    const dist = Math.hypot(opp.body.x - self.body.x, opp.body.y - self.body.y);

    for (let i = 0; i < dg.daggersPerThrow; i++) {
      const spread = (Math.random() * 2 - 1) * dg.throwArcHalfWidth;
      const theta = arcCenter + spread;
      const diff = angularDistance(theta, toOpp);
      const forward = Math.cos(diff) > 0;
      const perpendicular = dist * Math.sin(diff);
      if (forward && perpendicular <= opp.config.radius) {
        this.applyDaggerHit(self, opp, dg.thrownDamage, selfEv, oppEv);
      }
    }
  }

  // -- passive resolution ----------------------------------------------------

  private resolvePassives(self: Ball, opp: Ball, selfEv: TickEvents, oppEv: TickEvents): void {
    if (self.config.sword) {
      const sw = self.config.sword;
      const facing = facingAngle(self.body);
      if (
        isInArc(self.body, facing, sw.arcHalfAngle, sw.reach, self.config.radius, opp.body, opp.config.radius)
      ) {
        this.applyHit(self, opp, sw.passiveContactDamage + self.bonusDamage, selfEv, oppEv);
      }
    }
    if (self.config.dagger) {
      const dg = self.config.dagger;
      const phase = this.tickCount * dg.orbitSpeed;
      for (const a of [phase, phase + Math.PI]) {
        const dx = self.body.x + Math.cos(a) * dg.orbitRadius;
        const dy = self.body.y + Math.sin(a) * dg.orbitRadius;
        if (Math.hypot(opp.body.x - dx, opp.body.y - dy) <= opp.config.radius) {
          this.applyDaggerHit(self, opp, dg.orbitContactDamage, selfEv, oppEv);
          break; // at most one orbit hit per tick
        }
      }
    }
  }

  // -- shared damage application --------------------------------------------

  private applyHit(self: Ball, opp: Ball, rawDamage: number, selfEv: TickEvents, oppEv: TickEvents): number {
    const hitAngle = angleTo(opp.body, self.body); // from target toward attacker
    const res = applyDamageWithShield(opp, rawDamage, hitAngle);
    selfEv.damageDealt += res.applied;
    oppEv.damageTaken += res.applied;
    if (res.blocked) {
      oppEv.damageAbsorbedFraction += res.absorbed / rawDamage;
    }
    return res.applied;
  }

  private applyDaggerHit(self: Ball, opp: Ball, rawDamage: number, selfEv: TickEvents, oppEv: TickEvents): void {
    const dg = self.config.dagger!;
    this.applyHit(self, opp, rawDamage + self.bonusDamage, selfEv, oppEv);
    opp.addBleed(new BleedInstance(dg.baseBleedPerTick + self.bonusBleedDamage, dg.bleedTickInterval, dg.bleedDurationTicks));
    self.addBonusBleed(dg.bonusBleedPerHit);
  }
}
