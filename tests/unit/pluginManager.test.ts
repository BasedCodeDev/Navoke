import { ApiServer } from "../../src/main/api/server";
import { runCli } from "../../src/cli";
import { createWorkflowRegistry } from "../../src/main/workflows";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PluginManager } from "../../src/main/plugins/pluginManager";
import { WORKFLOW_PLUGIN_API_VERSION, pluginManifestSchema } from "../../src/main/plugins/types";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("PluginManager", () => {
  it("rejects a retired capability before loading code and allows an in-place upgrade", async () => {
    const root = tempDir("navoke-upgrade-");
    const manager = new PluginManager(root);
    const source = createPluginSource("vendor.example", "0.1.0", "vendor.example.workflow");
    const file = path.join(source, "plugin.json");
    const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.writeFileSync(file, JSON.stringify({ ...manifest, capabilities: ["extension.browser"] }));
    await expect(manager.installFromPath(source)).rejects.toThrow(/Install an updated plugin/);
    fs.cpSync(source, path.join(manager.rootDir, manifest.id, manifest.version), { recursive: true });
    await manager.reload();
    expect(manager.listPlugins()[0].error).toMatch(/^This plugin requires the retired Chrome extension\. Install an updated plugin/);
    expect(manager.listWorkflowRegistrations()).toHaveLength(0);
    await manager.installFromPath(createPluginSource(manifest.id, "0.2.0", "vendor.example.workflow"));
    expect(manager.listWorkflowRegistrations()[0].plugin.version).toBe("0.2.0");
  });

  it("recognizes older workflows that declared only browser routing in the UI", async () => {
    const manager = new PluginManager(tempDir("navoke-upgrade-"));
    const source = createPluginSource("vendor.example", "0.1.0", "vendor.example.workflow");
    const entry = path.join(source, "dist", "index.js");
    fs.writeFileSync(entry, fs.readFileSync(entry, "utf8").replace("inputFields: []", 'inputFields: [], uiCapabilities: ["extension.tabRouting"]'));
    fs.cpSync(source, path.join(manager.rootDir, "vendor.example", "0.1.0"), { recursive: true });
    await manager.reload();
    expect(manager.listPlugins()[0].error).toMatch(/^This plugin requires the retired Chrome extension\. Install an updated plugin/);
    expect(manager.listWorkflowRegistrations()).toHaveLength(0);
  });

  it("explains why a standalone-only profile workflow cannot run", async () => {
    const manager = new PluginManager(tempDir("navoke-standalone-"));
    const source = createPluginSource("vendor.example", "0.1.0", "vendor.example.workflow");
    const entry = path.join(source, "dist", "index.js");
    fs.writeFileSync(entry, fs.readFileSync(entry, "utf8").replace("inputFields: []", 'inputFields: [], uiCapabilities: ["browser.profile"]'));
    fs.cpSync(source, path.join(manager.rootDir, "vendor.example", "0.1.0"), { recursive: true });
    await manager.reload();
    expect(manager.listPlugins()[0].error).toContain("standalone browser profiles");
    expect(manager.listWorkflowRegistrations()).toHaveLength(0);
  });

  it("validates plugin manifests", () => {
    expect(
      pluginManifestSchema.safeParse({
        id: "vendor.example",
        name: "Vendor Example",
        version: "0.1.0",
        pluginApiVersion: WORKFLOW_PLUGIN_API_VERSION,
        entrypoint: "dist/index.js",
        workflows: ["vendor.example.workflow"],
        capabilities: ["filesystem.artifacts"]
      }).success
    ).toBe(true);

    expect(
      pluginManifestSchema.safeParse({
        id: "../bad",
        name: "Bad",
        version: "0.1.0",
        pluginApiVersion: WORKFLOW_PLUGIN_API_VERSION,
        entrypoint: "dist/index.js",
        workflows: ["bad.workflow"],
        capabilities: []
      }).success
    ).toBe(false);
  });

  it("installs and loads a trusted local workflow plugin", async () => {
    const userDataDir = tempDir("navoke-user-data-");
    const sourceDir = createPluginSource("vendor.example", "0.1.0", "vendor.example.workflow");
    const manager = new PluginManager(userDataDir);

    const result = await manager.installFromPath(sourceDir);

    expect(result.plugin.status).toBe("loaded");
    expect(manager.listPlugins()).toHaveLength(1);
    expect(manager.listWorkflowRegistrations()).toHaveLength(1);
    expect(manager.listWorkflowRegistrations()[0].plugin.id).toBe("vendor.example");
    expect(manager.listWorkflowRegistrations()[0].definition.manifest.id).toBe("vendor.example.workflow");
    expect(manager.listWorkflowRegistrations()[0].agentInstructions).toBeUndefined();
  });

  it("rejects undeclared, missing, unsafe or unusable guides without replacing the active plugin", async () => {
    const manager = new PluginManager(tempDir("navoke-guides-"));
    await manager.installFromPath(createPluginSource(id, "1.0.0", workflow));
    const install = (file: string, key = workflow) => {
      const source = createPluginSource(id, "1.0.1", workflow, { agentInstructions: { [key]: file } });
      fs.writeFileSync(path.join(source, "large.md"), "x".repeat(65537));
      fs.writeFileSync(path.join(source, "empty.md"), "# Just a heading");
      return manager.installFromPath(source);
    };
    await expect(install("missing.md", "vendor.other")).rejects.toThrow(/undeclared workflow/i);
    await expect(install("dist/index.js")).rejects.toThrow(/Markdown/);
    for (const file of ["../outside.md", "/root.md", "C:\\test.md", "missing.md", "empty.md", "large.md"]) {
      await expect(install(file)).rejects.toThrow(/agentInstructions/);
    }
    expect(manager.listWorkflowRegistrations()[0].plugin.version).toBe("1.0.0");
  });

  it("does not read through a guide directory linked outside the package", async () => {
    const manager = new PluginManager(tempDir("navoke-guides-"));
    const source = createPluginSource(id, "1.0.0", workflow, { agentInstructions: { [workflow]: "skills/guide.md" } });
    const outside = tempDir("navoke-outside-");
    fs.writeFileSync(path.join(outside, "guide.md"), "External content");
    fs.symlinkSync(outside, path.join(source, "skills"), "junction");
    await expect(manager.installFromPath(source)).rejects.toThrow(/agentInstructions/);
    expect(manager.listWorkflowRegistrations()).toEqual([]);
  });

  it("updates a local plugin with one registration and a reversible previous version", async () => {
    const root = tempDir("navoke-local-update-");
    const manager = new PluginManager(root);
    const install = (version: string) => manager.installFromPath(createPluginSource("vendor.example", version, "vendor.example.workflow"));
    await install("0.5.3");
    await install("0.5.4");
    const restart = new PluginManager(root);
    await restart.reload();
    expect(restart.listWorkflowRegistrations()).toHaveLength(1);
    expect(restart.listPlugins()[0]).toMatchObject({ version: "0.5.4", previousVersion: "0.5.3" });
    await restart.rollback("vendor.example");
    expect(restart.listPlugins()[0].version).toBe("0.5.3");
  });

  it("upgrades a compatible API 1 workflow to API 2 and can roll back", async () => {
    const manager = new PluginManager(tempDir("navoke-api-upgrade-"));
    const id = "vendor.example";
    await manager.installFromPath(createPluginSource(id, "0.1.0", id + ".workflow", { pluginApiVersion: "1" }));
    expect(manager.listWorkflowRegistrations()[0].plugin.apiVersion).toBe("1");
    await manager.installFromPath(createPluginSource(id, "0.2.0", id + ".workflow"));
    expect(manager.listWorkflowRegistrations()[0].plugin.apiVersion).toBe("2");
    await manager.rollback(id);
    expect(manager.listWorkflowRegistrations()[0].plugin.apiVersion).toBe("1");
  });

  it("keeps incompatible plugins installed but does not register their workflows", async () => {
    const userDataDir = tempDir("navoke-user-data-");
    const sourceDir = createPluginSource("vendor.incompatible", "0.1.0", "vendor.incompatible.workflow", {
      pluginApiVersion: "999"
    });
    const manager = new PluginManager(userDataDir);

    await manager.installFromPath(sourceDir);

    expect(manager.listPlugins()[0].status).toBe("incompatible");
    expect(manager.listWorkflowRegistrations()).toHaveLength(0);
  });

  it("marks duplicate workflow ids as failed", async () => {
    const userDataDir = tempDir("navoke-user-data-");
    const firstSource = createPluginSource("vendor.first", "0.1.0", "vendor.duplicate.workflow");
    const secondSource = createPluginSource("vendor.second", "0.1.0", "vendor.duplicate.workflow");
    const manager = new PluginManager(userDataDir);

    await manager.installFromPath(firstSource);
    await manager.installFromPath(secondSource);

    expect(manager.listPlugins().map((plugin) => plugin.status)).toEqual(["failed", "failed"]);
    expect(manager.listWorkflowRegistrations()).toHaveLength(0);
  });

  it("skips installed plugins in disabled mode and preserves the profile", async () => {
    const userDataDir = tempDir("navoke-user-data-");
    const installed = createPluginSource("vendor.installed", "0.1.0", "vendor.installed.workflow");
    const bundled = createPluginSource("vendor.official", "0.1.0", "vendor.official.workflow");
    const normal = new PluginManager(userDataDir);
    await normal.installFromPath(installed);

    const disabled = new PluginManager(userDataDir, { disabled: true });
    await disabled.reload();
    await expect(disabled.installFromPath(bundled)).rejects.toThrow(/plugins are disabled/);
    await expect(disabled.uninstall("vendor.installed")).rejects.toThrow(/plugins are disabled/);
    await disabled.reload();
    expect(disabled.listPlugins()).toEqual([]);
    expect(disabled.listWorkflowRegistrations()).toEqual([]);
    expect(fs.readdirSync(normal.rootDir)).toEqual(["vendor.installed"]);

    await normal.reload();
    expect(normal.listPlugins()[0].status).toBe("loaded");
  });

  it("starts empty and preserves existing installs and uninstalls across restarts", async () => {
    const dir = tempDir("navoke-user-data-");
    const manager = new PluginManager(dir);
    await manager.reload();
    expect(manager.listPlugins()).toEqual([]);
    await manager.installFromPath(createPluginSource(id, "1.0.0", workflow));
    const restart = new PluginManager(dir);
    await restart.reload();
    expect(restart.listPlugins()[0].pluginId).toBe(id);
    await restart.uninstall(id);
    await manager.reload();
    expect(manager.listPlugins()).toEqual([]);
  });

  it("previews without execution, pins approval to one snapshot and persists a reversible replacement", async () => {
    const { manager, remote, restart } = setup();
    await manager.installFromPath(createPluginSource(id, remote.version, workflow));
    const preview = await manager.previewGithub({ url });
    expect(preview?.existing).toEqual({ version: "1.0.0" });
    expect(fs.existsSync(remote.executionMarker)).toBe(false);
    expect(manager.listPlugins()[0].github).toBeUndefined();
    remote.version = "1.0.1";
    remote.commit = "b".repeat(40);
    const { plugin } = await manager.installGithub(preview!.token);
    expect(plugin).toMatchObject({ version: "1.0.0", github: { url, commit: "a".repeat(40) }, previousVersion: "1.0.0" });
    expect(fs.existsSync(remote.executionMarker)).toBe(true);
    await expect(manager.installGithub(preview!.token)).rejects.toThrow(/expired/);
    const next = await restart();
    expect(next.listPlugins()[0].github).toEqual(plugin.github);
    expect(next.listWorkflowRegistrations()).toHaveLength(1);
    await next.rollback(id);
    expect((await restart()).listPlugins()[0].github).toBeUndefined();
    await next.rollback(id);
    expect(next.listPlugins()[0].github).toEqual(plugin.github);
    await next.uninstall(id, "1.0.0");
    expect((await restart()).listPlugins()).toEqual([]);
  });

  it("checks only the original repository and keeps one previous copy through successful and failed updates", async () => {
    const { manager, remote, restart } = setup();
    const initial = await manager.installGithub((await manager.previewGithub({ url }))!.token);
    remote.commit = "b".repeat(40);
    expect(await manager.previewGithub({ pluginId: id })).toBeNull();
    remote.version = "1.0.1";
    remote.broken = true;
    await expect(manager.installGithub((await manager.previewGithub({ pluginId: id }))!.token)).rejects.toThrow(/invalid factory/);
    expect(manager.listPlugins()[0]).toBe(initial.plugin);
    expect((await restart()).listPlugins()[0].version).toBe("1.0.0");
    remote.broken = false;
    await manager.installGithub((await manager.previewGithub({ pluginId: id }))!.token);
    remote.version = "1.0.2";
    await manager.installGithub((await manager.previewGithub({ pluginId: id }))!.token);
    expect(fs.existsSync(initial.plugin.installPath)).toBe(false);
    const next = await restart();
    expect(next.listPlugins()).toMatchObject([{ version: "1.0.2", previousVersion: "1.0.1" }]);
    fs.unlinkSync(next.listPlugins()[0].manifestPath);
    await next.reload();
    expect(next.listPlugins()).toMatchObject([{ pluginId: id, status: "failed", previousVersion: "1.0.1" }]);
    await next.rollback(id);
    expect(next.listWorkflowRegistrations()[0].plugin.version).toBe("1.0.1");
    expect(next.listWorkflowRegistrations()).toHaveLength(1);
  });

  it("rejects stale, expired and modified reviews and refuses changes during active work", async () => {
    const { manager, remote } = setup();
    const stale = await manager.previewGithub({ url });
    await manager.installGithub((await manager.previewGithub({ url }))!.token);
    await expect(manager.installGithub(stale!.token)).rejects.toThrow(/changed/);
    remote.version = "1.0.1";
    const changed = await manager.previewGithub({ url });
    fs.appendFileSync(path.join(remote.destination, "dist", "index.js"), "\nthrow Error('should not run');");
    await expect(manager.installGithub(changed!.token)).rejects.toThrow(/changed/);
    const expired = await manager.previewGithub({ url });
    for (let i = 0; i < 8; i++) await manager.previewGithub({ url });
    await expect(manager.installGithub(expired!.token)).rejects.toThrow(/expired/);
    const update = await manager.previewGithub({ pluginId: id });
    remote.busy = true;
    await expect(manager.installGithub(update!.token)).rejects.toThrow(/Retry/);
    expect(manager.listWorkflowRegistrations()[0].plugin.version).toBe("1.0.0");
    remote.busy = false;
    await manager.installGithub((await manager.previewGithub({ pluginId: id }))!.token);
    remote.busy = true;
    await expect(manager.rollback(id)).rejects.toThrow(/Retry/);
    await expect(manager.uninstall(id)).rejects.toThrow(/Retry/);
  });

  it("serves review, install, update check and rollback with an immediately refreshed registry", async () => {
    const { manager, remote } = setup();
    const workflows = createWorkflowRegistry(manager);
    const server = new ApiServer({
      plugins: manager,
      workflows,
      async reloadWorkflows() {
        workflows.clear();
        for (const [key, value] of createWorkflowRegistry(manager)) workflows.set(key, value);
      }
    } as ConstructorParameters<typeof ApiServer>[0]);
    await server.start(0);
    async function post(route: string, body: object) {
      const response = await fetch(server.baseUrl + "/api/plugins/" + route, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
      });
      expect(response.ok).toBe(true);
      return response.json();
    }
    async function cli(...args: string[]) {
      const output: string[] = [];
      const code = await runCli(["--api-url", server.baseUrl, ...args], { stdout: line => output.push(line) });
      expect(code).toBe(0);
      return JSON.parse(output[0]);
    }
    try {
      const { preview } = await post("github/preview", { url });
      expect(workflows.size).toBe(0);
      await post("github/install", { token: preview.token });
      expect(workflows.get(workflow)?.plugin.version).toBe("1.0.0");
      const list = await cli("workflows");
      expect(list.workflows[0].agentInstructions).toEqual({ summary: "Use this workflow for testing." });
      const detail = await cli("workflow", "vendor.old");
      expect(detail.workflow.manifest.id).toBe(workflow);
      expect(detail.workflow.agentInstructions.markdown).toContain("Procedure for 1.0.0");
      expect(await post("github/preview", { pluginId: id })).toEqual({ preview: null });
      remote.version = "1.0.1";
      const update = await post("github/preview", { pluginId: id });
      await post("github/install", { token: update.preview.token });
      expect(workflows.get(workflow)?.plugin.version).toBe("1.0.1");
      const guide = async () => (await cli("workflow", workflow)).workflow.agentInstructions.markdown;
      expect(await guide()).toContain("Procedure for 1.0.1");
      await post("rollback", { pluginId: id });
      expect(workflows.get(workflow)?.plugin.version).toBe("1.0.0");
      expect(await guide()).toContain("Procedure for 1.0.0");
      const removed = await fetch(server.baseUrl + "/api/plugins/" + id, { method: "DELETE" });
      expect(removed.ok).toBe(true);
      expect(await (await fetch(server.baseUrl + "/api/workflows?id=vendor.old")).json()).toEqual([]);
    } finally {
      await server.stop();
    }
  });
});

const id = "vendor.example";
const workflow = "vendor.example.workflow";
const url = "https://github.com/vendor/example";

function setup() {
  const dir = tempDir("navoke-user-data-");
  const remote = {
    version: "1.0.0", commit: "a".repeat(40), busy: false, broken: false, destination: "",
    executionMarker: path.join(dir, "executed")
  };
  const options = {
    isBusy: (ids: string[]) => remote.busy && ids.includes(workflow),
    githubSource: {
      isNewerVersion: (candidate: string, installed: string) => candidate > installed,
      async downloadGithubPlugin(request: string, destination: string) {
        expect(request).toBe(url);
        remote.destination = destination;
        const source = createPluginSource(id, remote.version, workflow, { agentInstructions: { [workflow]: "guide.md" } });
        fs.cpSync(source, destination, { recursive: true });
        fs.writeFileSync(path.join(destination, "guide.md"), `# Test\n\nUse this workflow for testing.\n\nProcedure for ${remote.version}`);
        const entry = path.join(destination, "dist", "index.js");
        fs.appendFileSync(entry, remote.broken ? "throw Error('invalid factory');" :
          `require("node:fs").writeFileSync(${JSON.stringify(remote.executionMarker)}, "loaded");`);
        const manifest = pluginManifestSchema.parse(JSON.parse(fs.readFileSync(path.join(destination, "plugin.json"), "utf8")));
        return { url, commit: remote.commit, manifest };
      }
    }
  };
  return {
    manager: new PluginManager(dir, options), remote,
    async restart() {
      const manager = new PluginManager(dir, options);
      await manager.reload();
      return manager;
    }
  };
}

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function createPluginSource(
  pluginId: string,
  version: string,
  workflowId: string,
  overrides: Partial<{ pluginApiVersion: string; agentInstructions: Record<string, string> }> = {}
): string {
  const dir = tempDir("navoke-plugin-source-");
  const distDir = path.join(dir, "dist");
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "plugin.json"),
    `${JSON.stringify(
      {
        id: pluginId,
        name: pluginId,
        version,
        pluginApiVersion: overrides.pluginApiVersion ?? WORKFLOW_PLUGIN_API_VERSION,
        entrypoint: "dist/index.js",
        workflows: [workflowId],
        agentInstructions: overrides.agentInstructions,
        capabilities: ["filesystem.artifacts"]
      },
      null,
      2
    )}\n`,
    "utf8"
  );
  fs.writeFileSync(
    path.join(distDir, "index.js"),
    `
const schema = {
  safeParse(value) {
    return { success: true, data: value };
  }
};

module.exports = {
  createWorkflows() {
    return [{
      manifest: {
        id: ${JSON.stringify(workflowId)},
        aliases: ["vendor.old"],
        title: ${JSON.stringify(workflowId)},
        description: "Test plugin workflow",
        category: "utility",
        version: "0.1.0",
        concurrency: 1,
        inputFields: [],
        outputKinds: ["json"],
        requiresBrowser: false
      },
      inputSchema: schema,
      outputSchema: schema,
      async run() {
        return { ok: true };
      }
    }];
  }
};
`,
    "utf8"
  );
  return dir;
}
