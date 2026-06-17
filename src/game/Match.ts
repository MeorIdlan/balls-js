import type { BallConfig, SwordParams } from "../config/BallConfig";
import { ARENA, DUMMY } from "../config/BallConfig";

const ARENA_CENTER = { x: ARENA.width / 2, y: ARENA.height / 2 } as const;
import { Ball } from "./Ball";
import type { ComboPhase } from "./Ball";
import { Physics } from "./Physics";
import { SPAWN_POINTS } from "./Arena";
import type { BallController } from "../controllers/BallController";
import { encodeState } from "../ai/StateEncoder";
import { decodeAction } from "../ai/ActionDecoder";
import { BleedInstance } from "./BleedInstance";
import {
  facingAngle,
  angleTo,
  isInArcBand,
  isInRectHitbox,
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
 * Combat resolution here is a faithful-but-simplified scaffold isolated behind
 * this class so it can be deepened without touching the AI, physics, or
 * rendering layers.
 */
/** A live thrown dagger flying across the arena. */
export interface ThrownDagger {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** True if this dagger was thrown by ballA, false for ballB. */
  ownedByA: boolean;
  /** Ticks until this dagger despawns regardless of collision. */
  ticksLeft: number;
}

export class Match {
  readonly physics: Physics;
  readonly ballA: Ball;
  readonly ballB: Ball;
  private readonly controllerA: BallController;
  private readonly controllerB: BallController;
  private _tickCount = 0;
  done = false;

  /** Live thrown daggers currently in flight. */
  thrownDaggers: ThrownDagger[] = [];

  get currentTick(): number {
    return this._tickCount;
  }

  /**
   * Which ball won the match.
   * Returns "a" / "b" / "draw" once done, null while still running.
   */
  get winner(): "a" | "b" | "draw" | null {
    if (!this.done) return null;
    if (this.ballA.alive && !this.ballB.alive) return "a";
    if (this.ballB.alive && !this.ballA.alive) return "b";
    return "draw";
  }

  constructor(
    configA: BallConfig,
    configB: BallConfig,
    controllerA: BallController,
    controllerB: BallController,
    physics?: Physics,
  ) {
    const hasDummy = !!(configA.dummy || configB.dummy);
    this.physics = physics ?? new Physics({ rescueStuckBalls: hasDummy });
    this.controllerA = controllerA;
    this.controllerB = controllerB;
    this.ballA = new Ball(configA, { x: 0, y: 0, vx: 0, vy: 0 });
    this.ballB = new Ball(configB, { x: 0, y: 0, vx: 0, vy: 0 });
    this.physics.addBall(this.ballA, SPAWN_POINTS.a);
    // Dummies spawn at arena center; Physics handles mode-specific positioning.
    this.physics.addBall(this.ballB, configB.dummy ? ARENA_CENTER : SPAWN_POINTS.b);
  }

  reset(): void {
    this.ballA.resetForMatch();
    this.ballB.resetForMatch();
    this.physics.respawn(this.ballA, SPAWN_POINTS.a);
    this.physics.respawn(this.ballB, this.ballB.config.dummy ? ARENA_CENTER : SPAWN_POINTS.b);
    this._tickCount = 0;
    this.done = false;
    this.thrownDaggers = [];
  }

  /** One full tick: physics → decide → execute → passives → bleeds → cooldowns. */
  step(): StepResult {
    this.physics.step();
    const stateA = encodeState(this.ballA, this.ballB);
    const stateB = encodeState(this.ballB, this.ballA);
    this.controllerA.setShieldSpecial?.(this.ballA.isInShieldSpecial);
    this.controllerB.setShieldSpecial?.(this.ballB.isInShieldSpecial);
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

    // Advance sword combo state machines before processing new actions.
    // While a combo is active the ball is locked — the incoming action is ignored.
    if (this.ballA.comboActive) {
      this.tickCombo(this.ballA, this.ballB, eventsA, eventsB);
    } else {
      this.executeAction(this.ballA, actionA, this.ballB, eventsA, eventsB);
    }
    if (this.ballB.comboActive) {
      this.tickCombo(this.ballB, this.ballA, eventsB, eventsA);
    } else {
      this.executeAction(this.ballB, actionB, this.ballA, eventsB, eventsA);
    }

    this.resolvePassives(this.ballA, this.ballB, eventsA, eventsB);
    this.resolvePassives(this.ballB, this.ballA, eventsB, eventsA);

    // Advance thrown daggers and resolve collisions.
    this.tickThrownDaggers(eventsA, eventsB);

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
    this._tickCount += 1;

    // Shield idle-special penalty: in special mode but blocked nothing.
    if (
      this.ballA.config.shield &&
      this.ballA.isInShieldSpecial &&
      eventsA.damageAbsorbedFraction === 0
    ) {
      eventsA.idleSpecial = true;
    }
    if (
      this.ballB.config.shield &&
      this.ballB.isInShieldSpecial &&
      eventsB.damageAbsorbedFraction === 0
    ) {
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
        this.startCombo(self, decoded.angle, opp, selfEv);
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

  // ---------------------------------------------------------------------------
  // Sword combo — multi-tick state machine
  // ---------------------------------------------------------------------------

  /**
   * Build the ordered phase list for a sword combo, aimed along `facing`.
   *
   * Slash groups alternate in hit count: 1, 2, 1, 2, … for arcSwings groups.
   * The sword sweeps between the two arc ends (endA / endB), flipping each
   * slash. Pause only happens BETWEEN groups (never within a 2-slash group),
   * and there is no pause before the final return + thrust.
   *
   * Example arcSwings=3 → groups [1,2,1] →
   *   prepare(centre→A) → slash(A→B) → pause → slash(B→A) → slash(A→B)
   *   → pause → slash(B→A) → return(end→centre) → thrust(launch)
   */
  private buildComboPhases(sw: SwordParams, facing: number): ComboPhase[] {
    // The swing is centred on the aim direction; the sword rests at and
    // thrusts along that same direction.
    const endA = facing - sw.arcHalfAngle;
    const endB = facing + sw.arcHalfAngle;
    const phases: ComboPhase[] = [];

    // Prepare: move the sword from centre to the first arc end.
    phases.push({
      kind: "prepare",
      ticks: sw.prepareTicks,
      fromAngle: facing,
      toAngle: endA,
    });

    let atEndA = true; // sword currently rests at endA after prepare
    for (let g = 0; g < sw.arcSwings; g++) {
      const slashCount = g % 2 === 0 ? 1 : 2;
      for (let s = 0; s < slashCount; s++) {
        const from = atEndA ? endA : endB;
        const to = atEndA ? endB : endA;
        phases.push({
          kind: "slash",
          ticks: sw.slashTicks,
          fromAngle: from,
          toAngle: to,
        });
        atEndA = !atEndA;
      }
      // Pause between groups only (not after the last group).
      if (g < sw.arcSwings - 1) {
        const at = atEndA ? endA : endB;
        phases.push({
          kind: "pause",
          ticks: sw.slashPauseTicks,
          fromAngle: at,
          toAngle: at,
        });
      }
    }

    // Return: move the sword from the resting arc end back to centre.
    const restEnd = atEndA ? endA : endB;
    phases.push({
      kind: "return",
      ticks: sw.returnTicks,
      fromAngle: restEnd,
      toAngle: facing,
    });
    // Thrust: instant launch forward.
    phases.push({
      kind: "thrust",
      ticks: 0,
      fromAngle: facing,
      toAngle: facing,
    });
    return phases;
  }

  /** Initiate a combo aimed at `angle` if the ability is ready. */
  private startCombo(self: Ball, angle: number, opp: Ball, selfEv: TickEvents): void {
    const sw = self.config.sword!;
    if (!canFire(self.ability1CooldownTicks)) {
      selfEv.wastedAbility = true;
      return;
    }
    // Penalise firing when the opponent is clearly beyond the slash's outer reach.
    const dist = Math.hypot(opp.body.x - self.body.x, opp.body.y - self.body.y);
    if (dist - opp.config.radius > sw.arcOuterOffset) {
      selfEv.wastedAbility = true;
    }
    self.setAbility1Cooldown(sw.comboCooldownTicks);
    self.comboFacing = angle;
    self.comboPhases = this.buildComboPhases(sw, angle);
    self.comboPhaseIdx = 0;
    self.comboActive = true;
    // Enter the first phase (prepare — no damage, opp not needed).
    this.enterComboPhase(self, self.comboPhases[0], null, null, null, sw);
  }

  /**
   * Enter a combo phase: set its timer/visual angle and apply entry effects.
   * Slash damage spawns instantly on entry; the thrust applies its rectangle
   * hit, launches the ball, and ends the combo.
   * `opp/selfEv/oppEv` are only needed for damage-applying phases.
   */
  private enterComboPhase(
    self: Ball,
    phase: ComboPhase,
    opp: Ball | null,
    selfEv: TickEvents | null,
    oppEv: TickEvents | null,
    sw: SwordParams | null,
  ): void {
    self.comboPhaseTicks = phase.ticks;
    self.comboPhaseTotalTicks = phase.ticks;
    self.comboSwordAngle = phase.fromAngle;

    if (phase.kind !== "thrust") {
      this.physics.freeze(self);
    }

    if (phase.kind === "slash" && opp && selfEv && oppEv) {
      // Damage spawns the instant the slash begins (the swept arc is the hitbox).
      this.fireSlashHit(self, opp, selfEv, oppEv, "slash");
    }

    if (phase.kind === "thrust") {
      if (opp && selfEv && oppEv && sw) {
        this.fireSlashHit(self, opp, selfEv, oppEv, "thrust");
        this.physics.dash(self, self.comboFacing, sw.thrustDashSpeed);
        selfEv.comboCompleted = true;
      }
      self.comboActive = false;
    }
  }

  /** Advance the combo state machine by one tick. */
  private tickCombo(
    self: Ball,
    opp: Ball,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): void {
    const sw = self.config.sword!;
    const phase = self.comboPhases[self.comboPhaseIdx];

    // Keep the ball frozen for every non-thrust phase.
    if (phase.kind !== "thrust") {
      this.physics.freeze(self);
    }

    // During a slash the ball drifts slightly forward along the aim direction,
    // spread evenly across the slash's ticks.
    if (phase.kind === "slash" && sw.slashTicks > 0) {
      const perTick = sw.slashAdvanceDistance / sw.slashTicks;
      if (perTick !== 0) {
        this.physics.nudge(self, self.comboFacing, perTick);
      }
    }

    self.comboPhaseTicks -= 1;
    // Interpolate the sword's visual angle across the phase.
    const elapsed = self.comboPhaseTotalTicks - self.comboPhaseTicks;
    const t =
      self.comboPhaseTotalTicks > 0
        ? Math.min(1, elapsed / self.comboPhaseTotalTicks)
        : 1;
    self.comboSwordAngle =
      phase.fromAngle + (phase.toAngle - phase.fromAngle) * t;

    if (self.comboPhaseTicks > 0) return;

    // Phase expired — advance to the next one.
    self.comboPhaseIdx += 1;
    if (self.comboPhaseIdx >= self.comboPhases.length) {
      // Should not normally happen — thrust ends the combo inline.
      self.comboActive = false;
      this.physics.unfreeze(self);
      return;
    }

    const next = self.comboPhases[self.comboPhaseIdx];
    this.enterComboPhase(self, next, opp, selfEv, oppEv, sw);
  }

  /**
   * Fire a single slash or thrust hit.
   * Slash detection: annular arc band (arcHalfAngle, arcInnerOffset →
   * arcOuterOffset) centred on the chosen aim.
   * Thrust detection: rectangle hitbox (hitboxOffset, hitboxLength, hitboxWidth).
   */
  private fireSlashHit(
    self: Ball,
    opp: Ball,
    selfEv: TickEvents,
    oppEv: TickEvents,
    kind: "slash" | "thrust",
  ): void {
    const sw = self.config.sword!;
    const inRange =
      kind === "slash"
        ? isInArcBand(
            self.body,
            self.comboFacing,
            sw.arcHalfAngle,
            sw.arcInnerOffset,
            sw.arcOuterOffset,
            opp.body,
            opp.config.radius,
          )
        : isInRectHitbox(
            self.body,
            self.comboFacing,
            sw.hitboxOffset,
            sw.hitboxLength,
            sw.hitboxWidth,
            opp.body,
            opp.config.radius,
          );

    if (!inRange) return;

    const base = kind === "slash" ? sw.comboArcDamage : sw.thrustDamage;
    const applied = this.applyHit(
      self,
      opp,
      base + self.bonusDamage,
      selfEv,
      oppEv,
    );
    if (applied > 0) {
      selfEv.comboHits += 1;
      self.addBonusDamage(sw.bonusDamagePerHit);
    }
  }

  // ---------------------------------------------------------------------------
  // Dagger throw — real projectiles
  // ---------------------------------------------------------------------------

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
    // Suppress unused param warning — opp kept for API consistency.
    void opp;
    void oppEv;
    self.setAbility1Cooldown(dg.throwCooldownTicks);

    for (let i = 0; i < dg.daggersPerThrow; i++) {
      const spread = (Math.random() * 2 - 1) * dg.throwArcHalfWidth;
      const theta = arcCenter + spread;
      this.thrownDaggers.push({
        x: self.body.x,
        y: self.body.y,
        vx: Math.cos(theta) * dg.thrownSpeed,
        vy: Math.sin(theta) * dg.thrownSpeed,
        ownedByA: self === this.ballA,
        ticksLeft: dg.thrownLifetimeTicks,
      });
    }
  }

  /** Advance all in-flight daggers and resolve hits/despawns. */
  private tickThrownDaggers(eventsA: TickEvents, eventsB: TickEvents): void {
    const remaining: ThrownDagger[] = [];
    for (const d of this.thrownDaggers) {
      d.x += d.vx;
      d.y += d.vy;
      d.ticksLeft -= 1;

      // Despawn at arena boundaries (walls are at edges of [0, width] x [0, height]).
      if (
        d.x < 0 ||
        d.x > ARENA.width ||
        d.y < 0 ||
        d.y > ARENA.height ||
        d.ticksLeft <= 0
      ) {
        continue; // despawn
      }

      const attacker = d.ownedByA ? this.ballA : this.ballB;
      const target = d.ownedByA ? this.ballB : this.ballA;
      const attEv = d.ownedByA ? eventsA : eventsB;
      const tgtEv = d.ownedByA ? eventsB : eventsA;

      // Parry: a sword in combo mode or a shield in special mode despawns any
      // incoming projectile that enters its active hitbox — no damage dealt.
      if (this.projectileIntercepted(target, d.x, d.y)) {
        continue; // despawn (parried)
      }

      const dist = Math.hypot(target.body.x - d.x, target.body.y - d.y);
      if (dist <= target.config.radius) {
        // Hit! Apply damage + bleed, then despawn.
        this.applyDaggerHit(
          attacker,
          target,
          attacker.config.dagger!.thrownDamage,
          attEv,
          tgtEv,
        );
        continue; // despawn after first valid hit
      }

      remaining.push(d);
    }
    this.thrownDaggers = remaining;
  }

  /**
   * Whether `defender` would parry a projectile at point (x, y).
   *
   * A Sword ball parries while a combo is executing: the projectile is despawned
   * if it lies within the slash arc band (centred on the locked combo aim).
   * A Shield ball parries while its special is active: the projectile is
   * despawned if it lies within the wide special shield arc band.
   * Projectiles are treated as points, consistent with the hit-detection above.
   */
  private projectileIntercepted(defender: Ball, x: number, y: number): boolean {
    const point = { x, y };
    if (defender.config.sword && defender.comboActive) {
      const sw = defender.config.sword;
      return isInArcBand(
        defender.body,
        defender.comboFacing,
        sw.arcHalfAngle,
        sw.arcInnerOffset,
        sw.arcOuterOffset,
        point,
        0,
      );
    }
    if (defender.config.shield && defender.isInShieldSpecial) {
      const sh = defender.config.shield;
      return isInArcBand(
        defender.body,
        defender.shieldAngle,
        sh.specialArcHalfWidth,
        sh.arcOffset,
        sh.arcOffset + sh.arcThickness,
        point,
        0,
      );
    }
    return false;
  }

  // -- passive resolution ----------------------------------------------------

  private resolvePassives(
    self: Ball,
    opp: Ball,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): void {
    if (self.config.sword) {
      const sw = self.config.sword;
      const facing = facingAngle(self.body);
      // The passive contact hitbox is disabled while a combo is executing.
      if (
        !self.comboActive &&
        isInRectHitbox(
          self.body,
          facing,
          sw.hitboxOffset,
          sw.hitboxLength,
          sw.hitboxWidth,
          opp.body,
          opp.config.radius,
        )
      ) {
        const applied = this.applyHit(
          self,
          opp,
          sw.passiveContactDamage + self.bonusDamage,
          selfEv,
          oppEv,
        );
        // A passive contact hit counts toward the combo bonus accumulator.
        if (applied > 0) self.addBonusDamage(sw.bonusDamagePerHit);
      }
    }
    if (self.config.shield) {
      const sh = self.config.shield;
      // The shield arc faces its aim while in special, otherwise velocity.
      const facing = self.isInShieldSpecial
        ? self.shieldAngle
        : facingAngle(self.body);
      const halfWidth = self.isInShieldSpecial
        ? sh.specialArcHalfWidth
        : sh.passiveArcHalfWidth;
      const overlapping = isInArcBand(
        self.body,
        facing,
        halfWidth,
        sh.arcOffset,
        sh.arcOffset + sh.arcThickness,
        opp.body,
        opp.config.radius,
      );
      // Deal damage only on entry into the hitbox; not while the opponent stays
      // inside. The opponent must leave and re-enter to be damaged again.
      if (overlapping && !self.shieldContactActive) {
        this.applyHit(self, opp, sh.contactDamage, selfEv, oppEv);
      }
      self.shieldContactActive = overlapping;
    }
    if (self.config.dagger) {
      const dg = self.config.dagger;
      const phase = this._tickCount * dg.orbitSpeed;
      for (const a of [phase, phase + Math.PI]) {
        const dx = self.body.x + Math.cos(a) * dg.orbitRadius;
        const dy = self.body.y + Math.sin(a) * dg.orbitRadius;
        if (Math.hypot(opp.body.x - dx, opp.body.y - dy) <= opp.config.radius) {
          this.applyDaggerHit(self, opp, dg.orbitContactDamage, selfEv, oppEv);
          break; // at most one orbit hit per tick
        }
      }
    }
    if (self.config.dummy) {
      const dist = Math.hypot(opp.body.x - self.body.x, opp.body.y - self.body.y);
      const touching = dist <= self.config.radius + opp.config.radius;
      if (touching && !self.dummyContactActive) {
        // Clamp so the learner never drops below 1 HP.
        const applied = Math.min(DUMMY.contactDamage, opp.health - 1);
        if (applied > 0) {
          opp.takeDamage(applied);
          oppEv.damageTaken += applied;
        }
        oppEv.dummyContactHits += 1;
      }
      self.dummyContactActive = touching;
    }
  }

  // -- shared damage application --------------------------------------------

  private applyHit(
    self: Ball,
    opp: Ball,
    rawDamage: number,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): number {
    const hitAngle = angleTo(opp.body, self.body); // from target toward attacker
    const res = applyDamageWithShield(opp, rawDamage, hitAngle);
    selfEv.damageDealt += res.applied;
    oppEv.damageTaken += res.applied;
    if (res.blocked) {
      oppEv.damageAbsorbedFraction += res.absorbed / rawDamage;
    }
    return res.applied;
  }

  private applyDaggerHit(
    self: Ball,
    opp: Ball,
    rawDamage: number,
    selfEv: TickEvents,
    oppEv: TickEvents,
  ): void {
    const dg = self.config.dagger!;
    this.applyHit(self, opp, rawDamage + self.bonusDamage, selfEv, oppEv);
    opp.addBleed(
      new BleedInstance(
        dg.baseBleedPerTick + self.bonusBleedDamage,
        dg.bleedTickInterval,
        dg.bleedDurationTicks,
      ),
    );
    self.addBonusBleed(dg.bonusBleedPerHit);
  }
}
