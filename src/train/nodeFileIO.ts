import * as tf from "@tensorflow/tfjs";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Dependency-free Node filesystem IO handlers for saving/loading TF.js models
 * during headless training. We avoid `@tensorflow/tfjs-node` (native binary +
 * duplicate-kernel-registration noise) by implementing the small `tf.io`
 * handler contract directly against `node:fs`.
 *
 * A saved model is a directory containing `model.json` + `weights.bin`, matching
 * the layout `tf.loadLayersModel` expects, so browser-side `localstorage://` /
 * `indexeddb://` loading conventions still apply for live play.
 */
const WEIGHTS_FILE = "weights.bin";

export interface TrainingMetadata {
  /** ISO date string when training completed. */
  trained: string;
  /** Total number of episodes trained. */
  episodes: number;
  /** Total training gradient steps. */
  steps: number;
  /** Epsilon at the final episode. */
  finalEpsilon: number;
  /** "self-play" or "cross-play". */
  stage: string;
  /** Ball type that this model controls. */
  type: string;
}

export function nodeFileSaveHandler(dir: string): tf.io.IOHandler {
  return {
    save: async (artifacts: tf.io.ModelArtifacts) => {
      fs.mkdirSync(dir, { recursive: true });
      const modelJSON = {
        modelTopology: artifacts.modelTopology,
        format: artifacts.format,
        generatedBy: artifacts.generatedBy,
        convertedBy: artifacts.convertedBy,
        weightsManifest: [
          { paths: [WEIGHTS_FILE], weights: artifacts.weightSpecs },
        ],
      };
      fs.writeFileSync(path.join(dir, "model.json"), JSON.stringify(modelJSON));
      fs.writeFileSync(
        path.join(dir, WEIGHTS_FILE),
        Buffer.from(artifacts.weightData as ArrayBuffer),
      );
      return {
        modelArtifactsInfo: {
          dateSaved: new Date(),
          modelTopologyType: "JSON",
        },
      };
    },
  };
}

export function nodeFileLoadHandler(dir: string): tf.io.IOHandler {
  return {
    load: async (): Promise<tf.io.ModelArtifacts> => {
      const modelJSON = JSON.parse(
        fs.readFileSync(path.join(dir, "model.json"), "utf8"),
      );
      const manifest = modelJSON.weightsManifest[0];
      const buf = fs.readFileSync(path.join(dir, manifest.paths[0]));
      const weightData = buf.buffer.slice(
        buf.byteOffset,
        buf.byteOffset + buf.byteLength,
      );
      return {
        modelTopology: modelJSON.modelTopology,
        weightSpecs: manifest.weights,
        weightData,
        format: modelJSON.format,
      };
    },
  };
}

/**
 * Write a training metadata sidecar JSON file alongside model.json.
 * The file is also written to `publicDir` (public/weights/…) if provided,
 * so the browser can fetch it for the training-details panel.
 */
export function writeMetadata(
  dir: string,
  meta: TrainingMetadata,
  publicDir?: string,
): void {
  const json = JSON.stringify(meta, null, 2);
  fs.writeFileSync(path.join(dir, "metadata.json"), json, "utf8");
  if (publicDir) {
    fs.mkdirSync(publicDir, { recursive: true });
    fs.writeFileSync(path.join(publicDir, "metadata.json"), json, "utf8");
  }
}
