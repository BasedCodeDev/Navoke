import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream, createWriteStream, promises as fs } from "node:fs";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

const semver: { valid(v: string): string | null; gt(a: string, b: string): boolean } = require("semver");
const repo = "BasedCodeDev/Navoke";
const MiB = 1024 * 1024;
const releaseSchema = z.object({
  tag_name: z.string(),
  body: z.string().nullable(),
  draft: z.boolean(),
  prerelease: z.boolean(),
  assets: z.array(z.object({ name: z.string(), size: z.number().int().positive() }))
});

export interface Release {
  version: string;
  notes: string;
  name: string;
  url: string;
  size: number;
}

export function selectRelease(data: unknown, installed: string, platform: NodeJS.Platform): Release | null {
  const release = releaseSchema.parse(data);
  const version = release.tag_name.slice(1);
  if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name) ||
      semver.valid(version) !== version || !semver.gt(version, installed)) return null;
  if (platform !== "linux" && platform !== "win32") throw new Error("Unsupported update platform.");
  const name = `Navoke-Setup-${version}-${platform === "linux" ? "linux-x64.run" : "x64.exe"}`;
  const files = [name, name + ".sha256", name + ".sha256.sig"];
  if (files.some(file => release.assets.filter(asset => asset.name === file).length !== 1)) {
    throw new Error("The release is missing a unique installer, checksum or signature.");
  }
  const size = release.assets.find(asset => asset.name === name)!.size;
  if (size > 2048 * MiB) throw new Error("Installer exceeds the download limit.");
  return {
    version, name, size, notes: release.body?.trim().slice(0, 32000) || "No release notes provided.",
    url: `https://github.com/${repo}/releases/download/v${version}/${name}`
  };
}

// Use fixed release URLs, never URLs supplied by metadata or the renderer.
async function* bytes(url: string, limit: number, timeout: number) {
  const signal = AbortSignal.timeout(timeout);
  for (let redirects = 0; redirects <= 4; redirects++) {
    const target = new URL(url);
    if (target.protocol !== "https:" || !["api.github.com", "github.com", "release-assets.githubusercontent.com",
      "objects.githubusercontent.com"].includes(target.host)) throw new Error("Unexpected release download location.");
    const response = await fetch(target, {
      signal, redirect: "manual", credentials: "omit", headers: { "User-Agent": "Navoke" }
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        url = new URL(location, target).href;
        continue;
      }
      throw new Error(`GitHub update request failed (HTTP ${response.status}).`);
    }
    const reader = response.body.getReader();
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        total += value.length;
        if (total > limit) throw new Error("Update download exceeded the expected size.");
        yield value;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  throw new Error("Too many GitHub redirects.");
}

async function smallFile(url: string, limit: number) {
  const chunks = [];
  for await (const chunk of bytes(url, limit, 30_000)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export async function checkRelease(installed: string, platform: NodeJS.Platform) {
  const metadata = await smallFile(`https://api.github.com/repos/${repo}/releases/latest`, MiB);
  return selectRelease(JSON.parse(metadata.toString("utf8")), installed, platform);
}

export function verifiedDigest(name: string, checksum: Buffer, signature: Buffer, pem: string) {
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, checksum, key, signature)) {
    throw new Error("Invalid Navoke release signature.");
  }
  const text = checksum.toString("utf8").trimEnd();
  const digest = text.slice(0, 64);
  if (!/^[a-f0-9]{64}$/.test(digest) || text !== digest + "  " + name) {
    throw new Error("Signed checksum does not match this installer.");
  }
  return digest;
}

export async function downloadRelease(release: Release, pem: string, file: string, progress: (percent: number) => void) {
  const [checksum, signature] = await Promise.all([
    smallFile(release.url + ".sha256", 512), smallFile(release.url + ".sha256.sig", 64)
  ]);
  const digest = verifiedDigest(release.name, checksum, signature, pem);
  const hash = createHash("sha256");
  let received = 0;
  async function* stream() {
    for await (const chunk of bytes(release.url, release.size, 30 * 60_000)) {
      hash.update(chunk);
      received += chunk.length;
      progress(Math.floor(100 * received / release.size));
      yield chunk;
    }
  }
  const partial = file + ".part";
  try {
    await pipeline(stream(), createWriteStream(partial, { flags: "wx", mode: 0o600 }));
    if (received !== release.size || hash.digest("hex") !== digest) throw new Error("Installer checksum mismatch.");
    await fs.rename(partial, file);
    return digest;
  } finally {
    await fs.rm(partial, { force: true });
  }
}

export async function recheck(file: string, digest: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  if (hash.digest("hex") !== digest) throw new Error("Installer changed after verification.");
}
