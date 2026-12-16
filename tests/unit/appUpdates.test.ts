import { createHash, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRelease, downloadRelease, recheck, selectRelease, verifiedDigest } from "../../src/main/updates/releases";
import { swapAndProbe } from "../../src/main/updates/watchdog";
import { AppUpdater } from "../../src/main/updates/updater";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pem = publicKey.export({ format: "pem", type: "spki" }).toString();
const linux = "Navoke-Setup-0.10.0-linux-x64.run";
const windows = "Navoke-Setup-0.10.0-x64.exe";
const contents = "abcdef";
const digest = createHash("sha256").update(contents).digest("hex");
const checksum = Buffer.from(digest + "  " + linux + "\n");
const signature = sign(null, checksum, privateKey);
const data = {
  tag_name: "v0.10.0", prerelease: false, draft: false, body: "Notes",
  assets: [linux, windows].flatMap(name => ["", ".sha256", ".sha256.sig"].map(ext => ({ name: name + ext, size: 6 })))
};
const release = selectRelease(data, "0.9.0", "linux")!;
const dirs: string[] = [];
function temp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "update-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  vi.unstubAllGlobals();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("application updates", () => {
  it("selects the exact signed x64 installer for a newer stable tag", () => {
    expect(release).toMatchObject({ name: linux, version: "0.10.0", notes: "Notes" });
    expect(selectRelease(data, "0.9.0", "win32")?.name).toBe(windows);
    for (const override of [{ prerelease: true }, { draft: true }, { tag_name: "v1.0.0-beta" }, { tag_name: "../v1.0.0" }]) {
      expect(selectRelease({ ...data, ...override }, "0.1.0", "linux")).toBeNull();
    }
    for (const installed of ["0.10.0", "1.0.0"]) expect(selectRelease(data, installed, "linux")).toBeNull();
    expect(() => selectRelease({ ...data, assets: data.assets.slice(0, 2) }, "0.1.0", "linux")).toThrow(/signature/);
    expect(() => selectRelease({ ...data, assets: [...data.assets, data.assets[0]] }, "0.1.0", "linux")).toThrow(/unique/);
  });

  it("rejects redirects off GitHub, HTTP errors and oversized metadata", async () => {
    const get = vi.fn()
      .mockResolvedValueOnce(Response.redirect("https://example.org/installer"))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response("x".repeat(1024 * 1024 + 1)));
    vi.stubGlobal("fetch", get);
    for (const reason of [/location/, /403/, /size/]) await expect(checkRelease("0.9.0", "linux")).rejects.toThrow(reason);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("binds the Ed25519 signature to the exact checksum bytes, platform and version", () => {
    expect(verifiedDigest(linux, checksum, signature, pem)).toBe(digest);
    expect(() => verifiedDigest(windows, checksum, signature, pem)).toThrow(/installer/);
    expect(() => verifiedDigest(linux.replace("0.10", "1.10"), checksum, signature, pem)).toThrow(/installer/);
    expect(() => verifiedDigest(linux, checksum.subarray(0, -1), signature, pem)).toThrow(/signature/);
    expect(() => verifiedDigest(linux, checksum, Buffer.alloc(64), pem)).toThrow(/signature/);
  });

  it.each(["abcdef", "abc", "abcdeg", "abcdefg"])("streams %s and promotes only a verified file", async body => {
    const get = vi.fn(async (url: URL) => {
      if (url.pathname.endsWith(".sig")) return new Response(new Uint8Array(signature));
      if (url.pathname.endsWith(".sha256")) return new Response(new Uint8Array(checksum));
      return new Response(new ReadableStream({
        start(controller) {
          for (const part of [body.slice(0, 2), body.slice(2)]) controller.enqueue(Buffer.from(part));
          controller.close();
        }
      }));
    });
    vi.stubGlobal("fetch", get);
    const dir = temp();
    const file = path.join(dir, "installer");
    const progress = vi.fn();
    const result = downloadRelease(release, pem, file, progress);
    if (body === contents) {
      expect(await result).toBe(digest);
      expect(progress.mock.calls.flat()).toEqual([33, 100]);
      await recheck(file, digest);
      fs.writeFileSync(file, "changed");
      await expect(recheck(file, digest)).rejects.toThrow(/changed/);
    } else {
      await expect(result).rejects.toThrow(/checksum|size/);
      expect(fs.readdirSync(dir)).toEqual([]);
    }
  });

  it("disables installation from source and reports a rollback without retrying", async () => {
    const host = { version: "0.3.0", packaged: false, dataPaths: () => [], busy: () => false, notify: vi.fn(), quit: vi.fn() };
    const app = new AppUpdater(host);
    app.startup(true);
    expect(app.state.phase).toBe("rollback");
    await app.check();
    expect(app.state.phase).toBe("error");
    await app.download();
    await app.install();
    expect(host.quit).not.toHaveBeenCalled();
  });

  it.each(["success", "rename", "startup"])("keeps the prior app through %s", async mode => {
    const dir = temp();
    const root = path.join(dir, "app");
    const transaction = path.join(dir, "tx");
    fs.mkdirSync(root);
    fs.mkdirSync(transaction);
    fs.writeFileSync(path.join(root, "version"), "old");
    if (mode !== "rename") {
      fs.mkdirSync(path.join(transaction, "new"));
      fs.writeFileSync(path.join(transaction, "new/version"), "new");
    }
    const swap = swapAndProbe(root, transaction, async () => {
      expect(fs.readFileSync(path.join(transaction, "previous/version"), "utf8")).toBe("old");
      if (mode === "startup") throw Error("crash");
    });
    if (mode === "success") await swap;
    else await expect(swap).rejects.toThrow(mode === "startup" ? /crash/ : /ENOENT/);
    expect(fs.readFileSync(path.join(root, "version"), "utf8")).toBe(mode === "success" ? "new" : "old");
  });
});
