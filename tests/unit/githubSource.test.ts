import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { archive } from "../helpers/githubArchive";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadGithubPlugin, isNewerVersion } from "../../src/main/plugins/githubSource";

const url = "https://github.com/acme/tool";
const commit = "a".repeat(40);
const manifest = {
  id: "example.tool", name: "Example", version: "1.2.0", pluginApiVersion: "1",
  entrypoint: "dist/index.js", workflows: ["example.run"], capabilities: ["browser"]
};

describe("GitHub plugin preview", () => {
  let destination: string;
  const request = vi.fn();
  beforeEach(() => {
    destination = fs.mkdtempSync(path.join(os.tmpdir(), "github-plugin-"));
    vi.stubGlobal("fetch", request.mockReset());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    fs.rmSync(destination, { recursive: true, force: true });
  });

  function mockArchive(files: Parameters<typeof archive>[0]) {
    request.mockResolvedValueOnce(Response.json({ object: { sha: commit } }))
      .mockResolvedValueOnce(new Response(archive(files)));
  }

  it.each(["1", "2"])("pins main and reads API %s without executing plugin code", async (pluginApiVersion) => {
    const candidate = { ...manifest, pluginApiVersion };
    mockArchive([
      ["plugin.json", JSON.stringify(candidate)], ["dist/index.js", "throw Error('never execute')"],
      ["assets/data", "sample"]
    ]);
    await expect(downloadGithubPlugin(url + ".git/", destination)).resolves.toEqual({ url, commit, manifest: candidate });
    expect(request.mock.calls.map(([link]) => link)).toEqual([
      "https://api.github.com/repos/acme/tool/git/ref/heads/main",
      `https://codeload.github.com/acme/tool/zip/${commit}`
    ]);
    expect(fs.readFileSync(path.join(destination, "assets/data"), "utf8")).toBe("sample");
  });

  it.each(["http://github.com/a/b", url + "/tree/main", url + "?token=abc", "https://github.com.evil/a/b",
    "https://user@github.com/a/b", "https://github.com/a/.."])("rejects %s before fetching", async (link) => {
    await expect(downloadGithubPlugin(link, destination)).rejects.toThrow(/public GitHub/);
    expect(request).not.toHaveBeenCalled();
  });

  it("reports an unavailable repository without credentials or redirects", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(downloadGithubPlugin(url, destination)).rejects.toThrow(/404.*public/);
    expect(request.mock.calls[0][1]).toMatchObject({ credentials: "omit", redirect: "error" });
    expect(request).toHaveBeenCalledOnce();
  });

  it.each([
    ["../escape", 0o100644], ["link", 0o120777], ["C:/bad", 0o100644], ["foo\\bar", 0o100644], ["NUL.js", 0o100644]
  ] as const)("rejects unsafe archive entry %s", async (name, mode) => {
    mockArchive([[name, "invalid", mode]]);
    await expect(downloadGithubPlugin(url, destination)).rejects.toThrow(/path|link|file ?name|backslash/i);
    expect(fs.readdirSync(destination)).toEqual([]);
  });

  it.each([
    [{ version: "unstable" }, /semantic version/],
    [{ pluginApiVersion: "99" }, /incompatible/i],
    [{ entrypoint: "../index.js" }, /unsafe/i],
    [{ entrypoint: "src/missing.js" }, /compiled/]
  ] as const)("rejects invalid plugin metadata %j", async (patch, error) => {
    mockArchive([["plugin.json", JSON.stringify({ ...manifest, ...patch })]]);
    await expect(downloadGithubPlugin(url, destination)).rejects.toThrow(error);
  });

  it("rejects oversized metadata", async () => {
    mockArchive([["plugin.json", " ".repeat(256 * 1024 + 1)]]);
    await expect(downloadGithubPlugin(url, destination)).rejects.toThrow(/size limit/);
  });
});

it("offers only strictly newer semantic versions", () => {
  expect(isNewerVersion("1.2.1", "1.2.0")).toBe(true);
  expect(isNewerVersion("1.10.0", "1.9.0")).toBe(true);
  expect(isNewerVersion("1.2.0", "1.2.0")).toBe(false);
  expect(isNewerVersion("1.2.0+build2", "1.2.0+build1")).toBe(false);
  expect(isNewerVersion("1.2.0-beta.1", "1.2.0")).toBe(false);
  expect(isNewerVersion("1.2.0", "1.2.0-beta.1")).toBe(true);
  expect(isNewerVersion("unstable", "1.2.0")).toBe(false);
});
