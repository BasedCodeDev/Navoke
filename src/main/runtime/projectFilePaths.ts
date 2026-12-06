import fs from "node:fs";
import path from "node:path";
import { shortRunId } from "./paths";

export function relativeWithin(parent: string, candidate: string, paths: typeof path.posix | typeof path.win32 = path): string | null {
  const relative = paths.relative(parent, candidate);
  if (relative === ".." || relative.startsWith(".." + paths.sep) || paths.isAbsolute(relative)) return null;
  return relative;
}

export function isRealPathWithin(root: string, candidate: string): boolean {
  if (relativeWithin(root, candidate) === null) return false;
  try {
    return relativeWithin(fs.realpathSync(root), fs.realpathSync(candidate)) !== null;
  } catch {
    return false;
  }
}

export function encodeProjectPath(root: string, value: string): string {
  if (!path.isAbsolute(value)) return value;
  const relative = relativeWithin(root, value);
  return relative ? "./" + relative.split(path.sep).join("/") : value;
}

export function resolveProjectPath(root: string, value: string): string | null {
  const parts = value.slice(2).split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || /[\\:\0]/.test(part))) return null;
  const candidate = path.join(root, ...parts);
  // Check the nearest existing ancestor as a run or artifact may be registered before creation.
  let ancestor = candidate;
  while (ancestor !== root) {
    try {
      fs.lstatSync(ancestor);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
      ancestor = path.dirname(ancestor);
    }
  }
  return isRealPathWithin(root, ancestor) ? candidate : null;
}

function legacyParts(value: string): string[] | null {
  const paths = path.posix.isAbsolute(value) && !value.startsWith("//") ? path.posix : path.win32;
  if (!paths.isAbsolute(value)) return null;
  const parts = value.slice(paths.parse(value).root.length).split(paths === path.win32 ? /[\\/]/ : "/");
  return parts.some((part) => !part || part === "." || part === ".." || /[\\:\0]/.test(part)) ? null : parts;
}

function isRunFolder(name: string, id: string): boolean {
  return name.endsWith("-" + shortRunId(id));
}

export function recoverRunDir(root: string, stored: string, id: string): string | null {
  const name = legacyParts(stored)?.at(-1);
  if (!name || !isRunFolder(name, id)) return null;
  const candidate = path.join(root, name);
  try {
    return isRealPathWithin(root, candidate) && fs.statSync(candidate).isDirectory() ? candidate : null;
  } catch {
    return null;
  }
}

export function legacyArtifactRelativePath(stored: string, runId: string): string | null {
  const parts = legacyParts(stored);
  if (!parts) return null;
  // Only recover paths anchored to this run’s known layouts. A filename alone is ambiguous.
  const index = parts.findIndex((part, i) => {
    const legacyStorage = (part === ".navoke" || part === ".blink") && parts[i + 1] === "artifacts"
      && parts[i + 2] === runId && i + 3 < parts.length;
    const runArtifact = isRunFolder(part, runId) &&
      ((parts[i + 1] === "artifacts" && i + 2 < parts.length) || parts[i + 1] === "run-inputs.json");
    return legacyStorage || runArtifact;
  });
  if (index < 0) return null;
  const relative = parts.slice(index);
  if (relative[0] === ".blink") relative[0] = ".navoke";
  return relative.join("/");
}

export function recoverArtifactPath(root: string, stored: string, runId: string, oldRunDir: string | null, runDir: string | null): string | null {
  let relative: string | null = null;
  if (oldRunDir && runDir && !oldRunDir.startsWith("./")) {
    const paths = path.posix.isAbsolute(oldRunDir) && !oldRunDir.startsWith("//") ? path.posix : path.win32;
    if (legacyParts(stored) && paths.isAbsolute(stored)) {
      const suffix = relativeWithin(oldRunDir, stored, paths);
      if (suffix) {
        const encoded = encodeProjectPath(root, path.join(runDir, ...suffix.split(paths.sep)));
        if (encoded.startsWith("./")) relative = encoded.slice(2);
      }
    }
  }
  relative ??= legacyArtifactRelativePath(stored, runId);
  if (!relative) return null;
  const candidate = resolveProjectPath(root, "./" + relative);
  try {
    return candidate && fs.statSync(candidate).isFile() ? candidate : null;
  } catch {
    return null;
  }
}
