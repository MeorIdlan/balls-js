import { Renderer } from "./renderer/Renderer";
import { createAIController } from "./app/aiControllerFactory";
import { Game, type GameState, type Selection } from "./app/Game";
import { DQN, BALL_CONFIGS, DUMMY_CONFIG } from "./config/BallConfig";
import type { Ball } from "./game/Ball";
import type { BallType, DummyMode } from "./types";

const ANGLE_NAMES = ["0°", "45°", "90°", "135°", "180°", "225°", "270°", "315°"];

function actionLabels(type: BallType | "dummy"): string[] {
  if (type === "sword") return ["Wait", ...ANGLE_NAMES.map((a) => `Combo ${a}`)];
  if (type === "dagger") return ["Wait", ...ANGLE_NAMES.map((a) => `Throw ${a}`)];
  if (type === "dummy") return ["Wait"];
  return ["Wait", "Special", ...ANGLE_NAMES.map((a) => `Aim ${a}`)];
}

function getAnyConfig(type: BallType | "dummy") {
  return type === "dummy" ? DUMMY_CONFIG : BALL_CONFIGS[type];
}

/**
 * Live game entry point — single responsive screen.
 *
 * Layout: left navbar | center arena (Pixi, scales to fit) | right stats panel.
 *
 * Pixi is initialised first so it claims the primary WebGL context. TF.js
 * uses a secondary context for the DQN controllers.
 */

const BALL_TYPES: readonly (BallType | "dummy")[] = ["sword", "shield", "dagger", "dummy"];

/** Convert a hex number color (e.g. 0x4aa3ff) to a CSS string (#4aa3ff). */
function colorToCSS(c: number): string {
  return "#" + c.toString(16).padStart(6, "0");
}

// ---------------------------------------------------------------------------
// DOM refs (all exist after index.html loads)
// ---------------------------------------------------------------------------
const leftPanel = document.getElementById("left-panel")!;
const rightPanel = document.getElementById("right-panel")!;
const arenaMount = document.getElementById("app")!;
const winnerBanner = document.getElementById("winner-banner")!;
const winnerTitleEl = document.getElementById("winner-title-text")!;
const winnerSubEl = document.getElementById("winner-sub-text")!;

// ---------------------------------------------------------------------------
// Build left navbar (persistent, state-driven enable/disable)
// ---------------------------------------------------------------------------

function buildSelect(initial: BallType | "dummy"): HTMLSelectElement {
  const select = document.createElement("select");
  for (const type of BALL_TYPES) {
    const opt = document.createElement("option");
    opt.value = type;
    opt.textContent = type[0].toUpperCase() + type.slice(1);
    if (type === initial) opt.selected = true;
    select.appendChild(opt);
  }
  return select;
}

function buildModeSelect(): HTMLSelectElement {
  const sel = document.createElement("select");
  const modes: [DummyMode, string][] = [
    ["static", "Static (center)"],
    ["circle", "Circle orbit"],
    ["free", "Free float"],
  ];
  for (const [value, label] of modes) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = label;
    sel.appendChild(opt);
  }
  sel.style.display = "none";
  return sel;
}

const leftSelect = buildSelect("sword");
const rightSelect = buildSelect("dagger");
const leftModeSelect = buildModeSelect();
const rightModeSelect = buildModeSelect();
const startBtn = document.createElement("button");
startBtn.textContent = "Start Match";

const stopBtn = document.createElement("button");
stopBtn.className = "stop";
stopBtn.textContent = "Stop Match";
stopBtn.style.display = "none";

const trainingToggleBtn = document.createElement("button");
trainingToggleBtn.className = "secondary";
trainingToggleBtn.textContent = "Training Details";

const trainingDetailsEl = document.createElement("div");
trainingDetailsEl.id = "training-details";

function buildLeftPanel(): void {
  leftPanel.innerHTML = "";

  const title = document.createElement("h1");
  title.textContent = "Ball Battle";
  leftPanel.appendChild(title);

  // Match controls section
  const controls = document.createElement("div");
  controls.className = "nav-section";

  const leftSlot = document.createElement("div");
  leftSlot.className = "slot";
  const leftLabel = document.createElement("label");
  leftLabel.textContent = "Ball 1";
  leftSlot.append(leftLabel, leftSelect, leftModeSelect);

  const rightSlot = document.createElement("div");
  rightSlot.className = "slot";
  const rightLabel = document.createElement("label");
  rightLabel.textContent = "Ball 2";
  rightSlot.append(rightLabel, rightSelect, rightModeSelect);

  controls.append(leftSlot, rightSlot, startBtn, stopBtn);
  leftPanel.appendChild(controls);

  const divider = document.createElement("div");
  divider.className = "nav-divider";
  leftPanel.appendChild(divider);

  // Training section
  const trainSection = document.createElement("div");
  trainSection.className = "nav-section";
  trainSection.append(trainingToggleBtn, trainingDetailsEl);
  leftPanel.appendChild(trainSection);
}

function setNavState(state: GameState): void {
  const busy = state === "loading";
  const running = state === "running";
  leftSelect.disabled = busy || running;
  rightSelect.disabled = busy || running;
  leftModeSelect.disabled = busy || running;
  rightModeSelect.disabled = busy || running;
  startBtn.disabled = busy || running;
  startBtn.textContent = busy ? "Loading…" : "Start Match";
  stopBtn.style.display = running || busy ? "block" : "none";
  startBtn.style.display = running ? "none" : "block";
}

leftSelect.addEventListener("change", () => {
  leftModeSelect.style.display = leftSelect.value === "dummy" ? "" : "none";
});
rightSelect.addEventListener("change", () => {
  rightModeSelect.style.display = rightSelect.value === "dummy" ? "" : "none";
});

// ---------------------------------------------------------------------------
// Right stats panel
// ---------------------------------------------------------------------------

function buildRightPanel(): void {
  rightPanel.innerHTML = "";
  const h2 = document.createElement("h2");
  h2.textContent = "Match Stats";
  rightPanel.appendChild(h2);

  const placeholder = document.createElement("div");
  placeholder.className = "stats-placeholder";
  placeholder.id = "stats-placeholder";
  placeholder.textContent = "Start a match to see live stats.";
  rightPanel.appendChild(placeholder);
}

function createBallStatsCard(
  slot: "1" | "2",
  ballType: BallType | "dummy",
  color: string,
): HTMLElement {
  const labels = actionLabels(ballType);
  const qRows = labels
    .map(
      (label, i) => `
    <div class="q-row" id="q-row-${slot}-${i}">
      <span class="q-label">${label}</span>
      <div class="q-bar-bg"><div class="q-bar-fill" id="q-bar-${slot}-${i}" style="width:0%"></div></div>
      <span class="q-val" id="q-val-${slot}-${i}">—</span>
    </div>`,
    )
    .join("");

  const card = document.createElement("div");
  card.className = "ball-stats-card";
  card.id = `stats-${slot}`;
  card.innerHTML = `
    <h3 style="color:${color}">
      Ball ${slot}
      <span class="ball-tag">${ballType}</span>
    </h3>
    <div class="health-bar-wrap"><div class="health-bar-fill" id="hbar-${slot}" style="background:${color};width:100%"></div></div>
    <div class="stat-section">Vitals</div>
    <div class="stat-row"><span>Health</span><span id="s-hp-${slot}">—</span></div>
    <div class="stat-row"><span>Position</span><span id="s-pos-${slot}">—</span></div>
    <div class="stat-row"><span>Speed</span><span id="s-spd-${slot}">—</span></div>
    <div class="stat-row"><span>Ability CD</span><span id="s-cd-${slot}">—</span></div>
    <div class="stat-section">Bonuses</div>
    <div id="s-bonus-${slot}"></div>
    <div class="stat-section">Status</div>
    <div id="s-status-${slot}"></div>
    <div class="stat-section">Q-Values</div>
    <div class="q-chart">${qRows}</div>
  `;
  return card;
}

function updateQValues(
  slot: "1" | "2",
  color: string,
  data: { qValues: number[]; chosenAction: number } | null | undefined,
): void {
  if (!data) return;
  const { qValues, chosenAction } = data;
  const n = qValues.length;
  if (n === 0) return;

  const min = Math.min(...qValues);
  const max = Math.max(...qValues);
  const range = max === min ? 1 : max - min;

  for (let i = 0; i < n; i++) {
    const bar = document.getElementById(`q-bar-${slot}-${i}`) as HTMLElement | null;
    const val = document.getElementById(`q-val-${slot}-${i}`);
    const row = document.getElementById(`q-row-${slot}-${i}`);
    if (!bar || !val || !row) continue;

    const norm = (qValues[i] - min) / range;
    bar.style.width = `${(norm * 100).toFixed(1)}%`;
    bar.style.background = i === chosenAction ? color : "#2e2e4a";
    val.textContent = qValues[i].toFixed(2);
    row.classList.toggle("q-chosen", i === chosenAction);
  }
}

function updateBallStats(slot: "1" | "2", ball: Ball, maxHealth: number): void {
  const hp = document.getElementById(`s-hp-${slot}`);
  const pos = document.getElementById(`s-pos-${slot}`);
  const spd = document.getElementById(`s-spd-${slot}`);
  const cd = document.getElementById(`s-cd-${slot}`);
  const bonus = document.getElementById(`s-bonus-${slot}`);
  const status = document.getElementById(`s-status-${slot}`);
  const hbar = document.getElementById(`hbar-${slot}`) as HTMLElement | null;
  if (!hp || !pos || !spd || !cd || !bonus || !status || !hbar) return;

  const frac = Math.max(0, ball.health / maxHealth);
  hbar.style.width = `${(frac * 100).toFixed(1)}%`;
  hp.textContent = `${ball.health.toFixed(0)} / ${maxHealth}`;
  pos.textContent = `(${ball.body.x.toFixed(0)}, ${ball.body.y.toFixed(0)})`;
  const speed = Math.hypot(ball.body.vx, ball.body.vy);
  spd.textContent = `${speed.toFixed(1)} px/t`;
  cd.textContent =
    ball.ability1CooldownTicks > 0
      ? `${ball.ability1CooldownTicks} ticks`
      : "Ready";

  // Bonuses
  bonus.innerHTML = "";
  if (ball.config.sword) {
    const row = document.createElement("div");
    row.className = "stat-row";
    row.innerHTML = `<span>Combo bonus dmg</span><span>+${ball.bonusDamage.toFixed(1)}</span>`;
    bonus.appendChild(row);
  }
  if (ball.config.dagger) {
    const r1 = document.createElement("div");
    r1.className = "stat-row";
    r1.innerHTML = `<span>Bleed bonus dps</span><span>+${ball.bonusBleedDamage.toFixed(2)}</span>`;
    bonus.appendChild(r1);
    const r2 = document.createElement("div");
    r2.className = "stat-row";
    r2.innerHTML = `<span>Active bleed stacks</span><span>${ball.activeBleedCount}</span>`;
    bonus.appendChild(r2);
    if (ball.totalBleedDps > 0) {
      const r3 = document.createElement("div");
      r3.className = "stat-row";
      r3.innerHTML = `<span>Current bleed dps</span><span>${ball.totalBleedDps.toFixed(2)}</span>`;
      bonus.appendChild(r3);
    }
  }
  if (ball.config.shield) {
    const r1 = document.createElement("div");
    r1.className = "stat-row";
    r1.innerHTML = `<span>Blocks</span><span>${ball.blockCount}</span>`;
    bonus.appendChild(r1);
    const r2 = document.createElement("div");
    r2.className = "stat-row";
    r2.innerHTML = `<span>Shield reduction</span><span>${(ball.shieldReduction() * 100).toFixed(1)}%</span>`;
    bonus.appendChild(r2);
  }

  // Status tags
  status.innerHTML = "";
  if (ball.activeBleedCount > 0) {
    const tag = document.createElement("span");
    tag.className = "debuff-tag";
    tag.textContent = `Bleeding ×${ball.activeBleedCount}`;
    status.appendChild(tag);
  }
  if (ball.isInShieldSpecial) {
    const tag = document.createElement("span");
    tag.className = "buff-tag";
    tag.textContent = `Shield Special (${ball.shieldSpecialTicksRemaining}t)`;
    status.appendChild(tag);
  }
  if (status.innerHTML === "" && bonus.innerHTML === "") {
    status.textContent = "—";
  }
}

// ---------------------------------------------------------------------------
// Training details fetch + render
// ---------------------------------------------------------------------------

let trainingDetailsOpen = false;
let trainingDetailsFetched = false;

async function fetchAndRenderTrainingDetails(): Promise<void> {
  trainingDetailsEl.innerHTML = "";
  for (const type of BALL_TYPES) {
    const card = document.createElement("div");
    card.className = "ball-info-card";
    card.innerHTML = `<h3>${type}</h3><div style="color:#4a4a6a;font-size:11px">Loading…</div>`;
    trainingDetailsEl.appendChild(card);

    void loadBallDetails(type, card);
  }
}

async function loadBallDetails(
  type: BallType | "dummy",
  card: HTMLElement,
): Promise<void> {
  if (type === "dummy") {
    const cfg = DUMMY_CONFIG;
    card.innerHTML = `<h3 style="color:${colorToCSS(cfg.color)}">Dummy</h3>
      <div class="info-section-title">Ball</div>
      ${infoRow("Max health", String(cfg.maxHealth))}
      ${infoRow("Radius", String(cfg.radius))}
      ${infoRow("Mass", String(cfg.mass))}
      <div class="info-section-title">Notes</div>
      <div style="color:#4a4a6a;font-size:11px">Immortal training dummy. No abilities, no weights.</div>`;
    return;
  }
  const base = (import.meta.env.BASE_URL as string).endsWith("/")
    ? (import.meta.env.BASE_URL as string)
    : `${import.meta.env.BASE_URL as string}/`;
  const modelUrl = `${base}weights/${type}-agent-v2/model.json`;
  const metaUrl = `${base}weights/${type}-agent-v2/metadata.json`;

  const [modelRes, metaRes] = await Promise.allSettled([
    fetch(modelUrl).then((r) => (r.ok ? r.json() : null)),
    fetch(metaUrl).then((r) => (r.ok ? r.json() : null)),
  ]);
  const model = modelRes.status === "fulfilled" ? modelRes.value : null;
  const meta = metaRes.status === "fulfilled" ? metaRes.value : null;

  const cfg = BALL_CONFIGS[type];
  const dqnCfg = DQN;

  let html = `<h3 style="color:${colorToCSS(BALL_CONFIGS[type].color)}">${type[0].toUpperCase() + type.slice(1)}</h3>`;

  // Ball stats
  html += `<div class="info-section-title">Ball</div>`;
  html += infoRow("Max health", String(cfg.maxHealth));
  html += infoRow("Radius", String(cfg.radius));
  html += infoRow("Mass", String(cfg.mass));
  html += infoRow("Action space", String(cfg.actionSpaceSize));

  // Network
  html += `<div class="info-section-title">Network</div>`;
  html += infoRow(
    "Architecture",
    `18 → ${dqnCfg.hiddenUnits} → ${dqnCfg.hiddenUnits} → ${cfg.actionSpaceSize}`,
  );
  html += infoRow("Learning rate", String(dqnCfg.learningRate));
  html += infoRow("γ (discount)", String(dqnCfg.gamma));
  html += infoRow("Batch size", String(dqnCfg.batchSize));
  html += infoRow(
    "Buffer size",
    String(dqnCfg.replayBufferSize.toLocaleString()),
  );
  html += infoRow("Target sync", `every ${dqnCfg.targetSyncInterval} steps`);

  // Training metadata (from sidecar)
  if (meta) {
    html += `<div class="info-section-title">Training Run</div>`;
    if (meta.trained)
      html += infoRow(
        "Date",
        new Date(meta.trained as string).toLocaleString(),
      );
    if (meta.stage) html += infoRow("Stage", String(meta.stage));
    if (meta.episodes != null)
      html += infoRow("Episodes", (meta.episodes as number).toLocaleString());
    if (meta.steps != null)
      html += infoRow("Train steps", (meta.steps as number).toLocaleString());
    if (meta.finalEpsilon != null)
      html += infoRow("Final ε", (meta.finalEpsilon as number).toFixed(4));
  } else if (model) {
    html += `<div class="info-section-title">Training Run</div>`;
    html += `<div style="color:#4a4a6a;font-size:11px">No metadata.json (run training to generate)</div>`;
  } else {
    html += `<div style="color:#4a4a6a;font-size:11px;margin-top:6px">No trained weights found for this ball.</div>`;
  }

  // Ability params
  if (cfg.sword) {
    html += `<div class="info-section-title">Sword Params</div>`;
    html += infoRow(
      "Arc half-angle",
      `${((cfg.sword.arcHalfAngle * 180) / Math.PI).toFixed(0)}°`,
    );
    html += infoRow(
      "Arc band",
      `${cfg.sword.arcInnerOffset}–${cfg.sword.arcOuterOffset} px`,
    );
    html += infoRow("Slash advance", `${cfg.sword.slashAdvanceDistance} px`);
    html += infoRow("Combo arc dmg", String(cfg.sword.comboArcDamage));
    html += infoRow("Thrust dmg", String(cfg.sword.thrustDamage));
    html += infoRow("Bonus/hit", String(cfg.sword.bonusDamagePerHit));
    html += infoRow("Combo CD", `${cfg.sword.comboCooldownTicks} ticks`);
  }
  if (cfg.dagger) {
    html += `<div class="info-section-title">Dagger Params</div>`;
    html += infoRow("Orbit radius", String(cfg.dagger.orbitRadius));
    html += infoRow("Orbit speed", `${cfg.dagger.orbitSpeed} rad/t`);
    html += infoRow("Thrown dmg", String(cfg.dagger.thrownDamage));
    html += infoRow("Daggers/throw", String(cfg.dagger.daggersPerThrow));
    html += infoRow("Bleed dps/stack", String(cfg.dagger.baseBleedPerTick));
    html += infoRow("Bleed duration", `${cfg.dagger.bleedDurationTicks} ticks`);
    html += infoRow("Throw CD", `${cfg.dagger.throwCooldownTicks} ticks`);
  }
  if (cfg.shield) {
    html += `<div class="info-section-title">Shield Params</div>`;
    html += infoRow(
      "Asymptotic cap",
      `${(cfg.shield.asymptoticCap * 100).toFixed(0)}%`,
    );
    html += infoRow(
      "Special reduction penalty",
      `−${(cfg.shield.specialReductionPenalty * 100).toFixed(0)}%`,
    );
    html += infoRow("Contact damage", String(cfg.shield.contactDamage));
    html += infoRow(
      "Special duration",
      `${cfg.shield.specialDurationTicks} ticks`,
    );
    html += infoRow("Special CD", `${cfg.shield.specialCooldownTicks} ticks`);
    html += infoRow(
      "Passive arc",
      `±${((cfg.shield.passiveArcHalfWidth * 180) / Math.PI).toFixed(0)}°`,
    );
    html += infoRow(
      "Special arc",
      `±${((cfg.shield.specialArcHalfWidth * 180) / Math.PI).toFixed(0)}°`,
    );
  }

  card.innerHTML = html;
}

function infoRow(label: string, value: string): string {
  return `<div class="info-row"><span>${label}</span><span>${value}</span></div>`;
}

trainingToggleBtn.addEventListener("click", () => {
  trainingDetailsOpen = !trainingDetailsOpen;
  trainingDetailsEl.classList.toggle("open", trainingDetailsOpen);
  trainingToggleBtn.classList.toggle("active", trainingDetailsOpen);
  if (trainingDetailsOpen && !trainingDetailsFetched) {
    trainingDetailsFetched = true;
    void fetchAndRenderTrainingDetails();
  }
});

// ---------------------------------------------------------------------------
// Main bootstrap
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  // Pixi first (primary WebGL context).
  const renderer = await Renderer.create(arenaMount);

  // ResizeObserver keeps the arena filling the center column.
  const ro = new ResizeObserver(() => {
    const w = arenaMount.parentElement!.clientWidth;
    const h = arenaMount.parentElement!.clientHeight;
    // Account for padding on arena-wrap (16px each side → 32px total).
    const pw = w - 32;
    const ph = h - 32;
    arenaMount.style.width = `${pw}px`;
    arenaMount.style.height = `${ph}px`;
    renderer.resize(pw, ph);
  });
  ro.observe(arenaMount.parentElement!);
  // Trigger once immediately.
  {
    const w = arenaMount.parentElement!.clientWidth - 32;
    const h = arenaMount.parentElement!.clientHeight - 32;
    arenaMount.style.width = `${w}px`;
    arenaMount.style.height = `${h}px`;
    renderer.resize(w, h);
  }

  let currentBall1Type: BallType | "dummy" = leftSelect.value as BallType | "dummy";
  let currentBall2Type: BallType | "dummy" = rightSelect.value as BallType | "dummy";
  let activeColor1 = "";
  let activeColor2 = "";

  const game = new Game({
    renderer,
    loadController: (config) => createAIController(config),
    onStateChange: (state) => {
      setNavState(state);
      if (state === "setup") {
        winnerBanner.classList.remove("visible");
        buildRightPanel(); // reset to placeholder
      }
      if (state === "running") {
        // Build stats cards for current match
        const placeholder = document.getElementById("stats-placeholder");
        placeholder?.remove();
        currentBall1Type = leftSelect.value as BallType | "dummy";
        currentBall2Type = rightSelect.value as BallType | "dummy";
        const cfg1 = getAnyConfig(currentBall1Type);
        const cfg2 = getAnyConfig(currentBall2Type);
        const color1 = colorToCSS(cfg1.color);
        const color2 = colorToCSS(
          currentBall1Type === currentBall2Type ? cfg2.altColor : cfg2.color,
        );
        activeColor1 = color1;
        activeColor2 = color2;
        rightPanel.appendChild(
          createBallStatsCard("1", currentBall1Type, color1),
        );
        rightPanel.appendChild(
          createBallStatsCard("2", currentBall2Type, color2),
        );
      }
    },
    onMatchDone: (winner) => {
      if (winner === "draw") {
        winnerTitleEl.textContent = "Draw!";
        winnerSubEl.textContent = "Both balls survived… or neither did.";
      } else {
        const type = winner === "1" ? currentBall1Type : currentBall2Type;
        const name = type[0].toUpperCase() + type.slice(1);
        winnerTitleEl.textContent = `${name} Wins!`;
      }
      winnerBanner.classList.add("visible");
    },
    onClearCountdown: (secondsLeft) => {
      winnerSubEl.textContent = `Clearing arena in ${secondsLeft} second${
        secondsLeft === 1 ? "" : "s"
      }…`;
    },
  });

  startBtn.addEventListener("click", () => {
    const selection: Selection = [
      leftSelect.value as BallType | "dummy",
      rightSelect.value as BallType | "dummy",
    ];
    void game.start(selection, {
      a: leftSelect.value === "dummy" ? (leftModeSelect.value as DummyMode) : undefined,
      b: rightSelect.value === "dummy" ? (rightModeSelect.value as DummyMode) : undefined,
    });
  });
  stopBtn.addEventListener("click", () => game.stop());

  buildLeftPanel();
  buildRightPanel();
  setNavState(game.state);

  // Main loop: step simulation + render + update stats panel.
  renderer.app.ticker.add(() => {
    game.tick(performance.now());
    renderer.render(game.match);

    // Update live stats if a match is active.
    if (game.match) {
      const { ballA, ballB } = game.match;
      updateBallStats("1", ballA, ballA.config.maxHealth);
      updateBallStats("2", ballB, ballB.config.maxHealth);
      const [ctrl1, ctrl2] = game.controllers;
      updateQValues("1", activeColor1, ctrl1?.getLastQValues?.());
      updateQValues("2", activeColor2, ctrl2?.getLastQValues?.());
    }
  });
}

main().catch((err) => console.error(err));
