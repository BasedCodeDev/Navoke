import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli, type CliDeps } from "../../src/cli";
import { installGithubPlugin, previewGithubPlugin, rollbackPlugin } from "../../src/renderer/lib/api";

const url = "https://github.com/example/navoke-plugin";
const preview = {
  url,
  commit: "1".repeat(40),
  token: "private-review-token",
  manifest: { id: "sample", name: "Sample", version: "1.2.0", capabilities: ["browser"] },
  existing: { version: "1.2.0" }
};

function cli(confirmPlugin: CliDeps["confirmPlugin"]) {
  const stdout = vi.fn();
  const stderr = vi.fn();
  const request = vi.fn().mockResolvedValueOnce({ preview }).mockResolvedValueOnce({ plugin: {} });
  const deps: CliDeps = {
    stdout, stderr, request, confirmPlugin,
    discoverRuntime: async () => ({ source: "flag", apiUrl: "http://api" })
  };
  return { stdout, stderr, request, invoke: (source = url) => runCli(["plugin-install", source], deps) };
}

describe("GitHub plugin CLI", () => {
  it("reviews the replacement once and sends only the approved token", async () => {
    const approve = vi.fn().mockResolvedValue(true);
    const { invoke, request } = cli(approve);
    expect(await invoke()).toBe(0);
    expect(approve).toHaveBeenCalledTimes(1);
    const prompt = approve.mock.calls[0][0];
    for (const detail of [url, preview.commit, "Sample", "1.2.0", "browser", "Navoke's permissions", "local or bundled", "Replace"]) {
      expect(prompt).toContain(detail);
    }
    expect(request.mock.calls).toEqual([
      ["http://api", "POST", "/api/plugins/github/preview", { url }],
      ["http://api", "POST", "/api/plugins/github/install", { token: preview.token }]
    ]);
  });

  it("does not install after a negative answer", async () => {
    const { invoke, request, stdout } = cli(async () => false);
    expect(await invoke()).toBe(0);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stdout.mock.calls[0][0])).toMatchObject({ cancelled: true });
  });

  it("returns a non-interactive review without exposing its token or installing", async () => {
    const { invoke, request, stderr } = cli(null);
    expect(await invoke()).toBe(1);
    expect(request).toHaveBeenCalledTimes(1);
    const output = stderr.mock.calls[0][0];
    expect(output).not.toContain(preview.token);
    expect(JSON.parse(output)).toMatchObject({
      error: { code: "approval_required", message: expect.stringContaining("Plugins tab") },
      preview: { url, commit: preview.commit, manifest: preview.manifest, existing: preview.existing }
    });
  });

  it.each(["/home/dev/plugin", "C:\\plugins\\example"])("preserves local directory installation for %s", async (path) => {
    const { invoke, request } = cli(null);
    expect(await invoke(path)).toBe(0);
    expect(request.mock.calls).toEqual([["http://api", "POST", "/api/plugins/install", { path }]]);
  });
});

describe("Plugins tab API", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("previews by URL or installed ID, then installs by token and rolls back by ID", async () => {
    vi.stubGlobal("window", { navoke: { getConfig: async () => ({ apiBaseUrl: "http://api" }) } });
    const fetch = vi.fn().mockImplementation(async () => Response.json({ preview }));
    vi.stubGlobal("fetch", fetch);
    const pluginId = preview.manifest.id;
    expect(await previewGithubPlugin({ url })).toEqual({ preview });
    await previewGithubPlugin({ pluginId });
    await installGithubPlugin(preview.token);
    await rollbackPlugin(pluginId);
    expect(fetch.mock.calls.map(([endpoint, init]) => [endpoint, init.method, JSON.parse(init.body)])).toEqual([
      ["http://api/api/plugins/github/preview", "POST", { url }],
      ["http://api/api/plugins/github/preview", "POST", { pluginId }],
      ["http://api/api/plugins/github/install", "POST", { token: preview.token }],
      ["http://api/api/plugins/rollback", "POST", { pluginId }]
    ]);
  });
});
