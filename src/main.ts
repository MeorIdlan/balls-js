import { getBallConfig } from "./config/BallConfig";
import { Match } from "./game/Match";
import { Renderer } from "./renderer/Renderer";
import { HumanController } from "./controllers/HumanController";
import { ScriptedController } from "./controllers/ScriptedController";
import { PHYSICS } from "./config/BallConfig";

/**
 * Live game entry point. Pixi.js is initialised FIRST so it claims the primary
 * WebGL context (TF.js, when a DQNController is used, takes a secondary one).
 *
 * The live game NEVER trains — it only runs physics, controller inference, and
 * rendering. Swap a controller for a `DQNController.load(...)` to use trained
 * weights once they exist.
 */
async function main(): Promise<void> {
  const mount = document.getElementById("app")!;
  const renderer = await Renderer.create(mount); // Pixi first (primary WebGL).

  const swordConfig = getBallConfig("sword");
  const daggerConfig = getBallConfig("dagger");

  // Player drives the sword; a scripted AI drives the dagger until weights exist.
  const human = new HumanController(swordConfig);
  const ai = new ScriptedController(daggerConfig);

  const match = new Match(swordConfig, daggerConfig, human, ai);
  renderer.addBall(match.ballA, 0x4aa3ff);
  renderer.addBall(match.ballB, 0xff5a5a);

  const msPerTick = 1000 / PHYSICS.tickRate;
  let accumulator = 0;
  let last = performance.now();

  renderer.app.ticker.add(() => {
    const now = performance.now();
    accumulator += now - last;
    last = now;

    while (accumulator >= msPerTick) {
      if (!match.done) match.step();
      accumulator -= msPerTick;
    }
    renderer.render();
  });
}

main().catch((err) => console.error(err));
