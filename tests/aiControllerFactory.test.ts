import { describe, it, expect, vi } from "vitest";
import {
  weightsPathFor,
  createAIController,
  type ControllerLoader,
} from "../src/app/aiControllerFactory";
import { getBallConfig } from "../src/config/BallConfig";
import { ScriptedController } from "../src/controllers/ScriptedController";
import type { BallController } from "../src/controllers/BallController";

describe("weightsPathFor", () => {
  it("builds a base-aware v2 model path for each ball type", () => {
    const base = import.meta.env.BASE_URL; // "/" under vitest/vite defaults
    expect(weightsPathFor("sword")).toBe(`${base}weights/sword-agent-v2/model.json`);
    expect(weightsPathFor("shield")).toBe(`${base}weights/shield-agent-v2/model.json`);
    expect(weightsPathFor("dagger")).toBe(`${base}weights/dagger-agent-v2/model.json`);
  });
});

describe("createAIController", () => {
  it("returns the loaded controller when loading succeeds", async () => {
    const loaded: BallController = { getAction: () => 0 };
    const loadFn: ControllerLoader = vi.fn(async () => loaded);

    const controller = await createAIController(getBallConfig("sword"), loadFn);

    expect(controller).toBe(loaded);
    expect(loadFn).toHaveBeenCalledWith(
      getBallConfig("sword"),
      weightsPathFor("sword"),
    );
  });

  it("falls back to a ScriptedController when loading fails", async () => {
    const loadFn: ControllerLoader = vi.fn(async () => {
      throw new Error("no weights");
    });

    const controller = await createAIController(getBallConfig("dagger"), loadFn);

    expect(controller).toBeInstanceOf(ScriptedController);
  });
});
