import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { pluginManifestSchema, type PluginManifest } from "./types";

export interface GithubSource {
  downloadGithubPlugin(url: string, destination: string): Promise<{ url: string; commit: string; manifest: PluginManifest }>;
  isNewerVersion(candidate: string, installed: string): boolean;
}

const revisionSchema = z.object({
  version: pluginManifestSchema.shape.version,
  github: z.object({ url: z.string(), commit: z.string(), directory: z.string().uuid() }).optional()
});
const stateSchema = z.object({ active: revisionSchema, previous: revisionSchema.optional() });
export type Revision = z.infer<typeof revisionSchema>;
export type RevisionState = z.infer<typeof stateSchema>;

// A local install stays at its legacy path. GitHub revisions use unique paths
// even when the versions match, avoiding stale Node module and asset caches.
export function revisionDir(root: string, revision: Revision): string {
  return revision.github ? path.join(root, ".revisions", revision.github.directory) : path.join(root, revision.version);
}

export function readRevisions(root: string): RevisionState | undefined {
  const file = path.join(root, ".active.json");
  if (!fs.existsSync(file)) return undefined;
  return stateSchema.parse(JSON.parse(fs.readFileSync(file, "utf8")));
}

export function saveRevisions(root: string, state: RevisionState): void {
  const temporary = path.join(root, `.active-${randomUUID()}.tmp`);
  fs.writeFileSync(temporary, JSON.stringify(stateSchema.parse(state)), { flag: "wx" });
  fs.renameSync(temporary, path.join(root, ".active.json"));
}

export function discardDirectory(directory: string): void {
  try {
    fs.rmSync(directory, { recursive: true, force: true });
  } catch (error) {
    // Never undo a committed activation if a retired file is locked.
    console.warn("Could not remove unused plugin files", directory, error);
  }
}

// Verify all staged files, including imported helpers, before loading code.
export function snapshotDigest(directory: string): string {
  const hash = createHash("sha256");
  function visit(root: string): void {
    for (const name of fs.readdirSync(root).sort()) {
      const file = path.join(root, name);
      const stat = fs.lstatSync(file);
      hash.update(JSON.stringify([path.relative(directory, file), stat.isDirectory(), stat.size]));
      if (stat.isDirectory()) visit(file);
      else if (stat.isFile()) hash.update(fs.readFileSync(file));
      else throw new Error("Unexpected link or special file in plugin snapshot.");
    }
  }
  visit(directory);
  return hash.digest("hex");
}
