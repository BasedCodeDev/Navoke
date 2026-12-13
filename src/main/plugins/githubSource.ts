import { once } from "node:events";
import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fromBuffer, type Entry, type ZipFile } from "yauzl";
import { PLUGIN_MANIFEST_FILE, WORKFLOW_PLUGIN_API_VERSION, pluginManifestSchema } from "./types";

const semver: {
  valid(version: string): string | null;
  gt(left: string, right: string): boolean;
} = require("semver");

const MiB = 1024 * 1024;
const manifestLimit = 256 * 1024;

export function isNewerVersion(candidate: string, installed: string): boolean {
  return Boolean(semver.valid(candidate) && semver.valid(installed) && semver.gt(candidate, installed));
}

// The caller owns the empty staging directory and removes it on failure or cancellation.
export async function downloadGithubPlugin(url: string, destination: string) {
  const match = /^https:\/\/github\.com\/([a-z0-9][a-z0-9-]*)\/([a-z0-9_.-]+)\/?$/i.exec(url.trim());
  const repo = match?.[2].replace(/\.git$/i, "");
  if (!match || !repo || /^\.+$/.test(repo)) {
    throw new Error("Enter a public GitHub repository URL such as https://github.com/owner/repository.");
  }

  const repository = `${match[1]}/${repo}`;
  const ref = await getBytes(`https://api.github.com/repos/${repository}/git/ref/heads/main`, MiB);
  const commit: unknown = JSON.parse(ref.toString("utf8"))?.object?.sha;
  if (typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("GitHub did not return a valid commit for main.");
  }

  const archive = await getBytes(`https://codeload.github.com/${repository}/zip/${commit}`, 64 * MiB);
  await extractPlugin(archive, destination);
  const manifestPath = path.join(destination, PLUGIN_MANIFEST_FILE);
  if (!(await fs.stat(manifestPath).catch(() => null))?.isFile()) {
    throw new Error("The repository must contain plugin.json at its root.");
  }
  const manifest = pluginManifestSchema.parse(JSON.parse(await fs.readFile(manifestPath, "utf8")));
  validateSegment(manifest.id);
  if (!semver.valid(manifest.version)) throw new Error("plugin.json must specify a semantic version.");
  if (manifest.pluginApiVersion !== WORKFLOW_PLUGIN_API_VERSION) {
    throw new Error(`Incompatible plugin API version. Expected ${WORKFLOW_PLUGIN_API_VERSION}.`);
  }

  const entrypoint = manifest.entrypoint.replace(/^\.\//, "").split("/");
  entrypoint.forEach(validateSegment);
  if (!(await fs.stat(path.join(destination, ...entrypoint)).catch(() => null))?.isFile()) {
    throw new Error("The compiled plugin entrypoint is missing from the repository.");
  }
  return { url: `https://github.com/${repository}`, commit, manifest };
}

async function getBytes(url: string, limit: number): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { "User-Agent": "Navoke" },
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`GitHub download failed (HTTP ${response.status}). Check that the repository is public and has a main branch.`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error("GitHub download exceeds the size limit.");
    }
    chunks.push(value);
  }
}

// Apply Windows restrictions on both platforms, including device names and alternate data streams.
function validateSegment(segment: string) {
  if (!segment || /[<>:"/\\|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\.|$)/i.test(segment)) {
    throw new Error("Unsafe path in GitHub plugin.");
  }
}

async function extractPlugin(bytes: Buffer, destination: string) {
  const zip = await new Promise<ZipFile>((resolve, reject) => {
    fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (error, file) => error ? reject(error) : resolve(file));
  });
  try {
    if (zip.entryCount > 10_000) throw new Error("Too many files in GitHub plugin.");
    let root: string | undefined;
    let size = 0;
    for (let i = 0; i < zip.entryCount; i++) {
      const next = once(zip, "entry");
      zip.readEntry();
      const [entry] = await next as [Entry];
      const directory = entry.fileName.endsWith("/");
      const type = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (type && type !== (directory ? 0o040000 : 0o100000)) {
        throw new Error("GitHub plugins cannot contain symbolic links or special files.");
      }
      const [wrapper, ...parts] = entry.fileName.replace(/\/$/, "").split("/");
      root ??= wrapper;
      if (!wrapper || root !== wrapper || (!directory && !parts.length)) {
        throw new Error("Expected a single GitHub archive root.");
      }
      parts.forEach(validateSegment);
      size += entry.uncompressedSize;
      if (size > 256 * MiB || (parts[0]?.toLowerCase() === PLUGIN_MANIFEST_FILE && entry.uncompressedSize > manifestLimit)) {
        throw new Error("GitHub plugin exceeds the extracted size limit.");
      }
      const target = path.join(destination, ...parts);
      await fs.mkdir(directory ? target : path.dirname(target), { recursive: true });
      if (directory) continue;
      const stream = await new Promise<Readable>((resolve, reject) => {
        zip.openReadStream(entry, (error, input) => error ? reject(error) : resolve(input));
      });
      await pipeline(stream, createWriteStream(target, { flags: "wx" }));
    }
  } finally {
    zip.close();
  }
}
