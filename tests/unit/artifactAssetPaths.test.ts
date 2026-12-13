import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveArtifactAssetPath } from "../../src/main/api/server";

describe("artifact asset paths", () => {
  const assetDir = path.resolve("runs", "run-1", "artifacts", "model-assets");
  const artifactPath = path.join(assetDir, "model.obj");

  it("resolves sibling model assets under the artifact directory", () => {
    expect(resolveArtifactAssetPath(artifactPath, "material.mtl")).toBe(
      path.join(assetDir, "material.mtl")
    );
  });

  it("rejects traversal outside the artifact asset directory", () => {
    expect(() => resolveArtifactAssetPath(artifactPath, "..\\trace.zip")).toThrow("outside the artifact directory");
  });
});
