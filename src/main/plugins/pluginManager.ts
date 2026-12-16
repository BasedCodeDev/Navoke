import { z } from "zod";
import { INTEGRATED_PROFILE, PROFILE_ERROR } from "../automation/managedBrowser";
import { randomUUID } from "node:crypto";
import {
  discardDirectory, readRevisions, revisionDir, saveRevisions, snapshotDigest,
  type GithubSource, type Revision, type RevisionState
} from "./pluginRevisions";
import fs from "node:fs";
import path from "node:path";
import { resolveProjectPath } from "../runtime/projectFilePaths";
import type { WorkflowDefinition, WorkflowRegistration } from "../runtime/types";
import { createWorkflowSdk, type WorkflowSdk } from "../workflowSdk";
import {
  PLUGIN_MANIFEST_FILE,
  RETIRED_BROWSER_MESSAGE,
  supportsPluginApi,
  type InstalledPluginRecord,
  type PluginInstallResult,
  type PluginManifest,
  parsePluginManifest
} from "./types";

interface LoadedPluginVersion {
  record: InstalledPluginRecord;
  workflows: WorkflowRegistration[];
}

interface PluginManagerOptions {
  disabled?: boolean;
  githubSource?: GithubSource;
  isBusy?: (workflowIds: string[]) => boolean;
}

interface PendingReview {
  manifest: PluginManifest;
  url: string;
  commit: string;
  directory: string;
  existing?: InstalledPluginRecord;
  expires: number;
  timer: NodeJS.Timeout;
  digest: string;
}

type WorkflowFactory = (sdk: WorkflowSdk) => WorkflowDefinition[] | Promise<WorkflowDefinition[]>;

export class PluginManager {
  private readonly pluginRoot: string;
  private readonly reviewRoot: string;
  private readonly previews = new Map<string, PendingReview>();
  private changing = false;
  private downloading = 0;
  private installedPlugins: InstalledPluginRecord[] = [];
  private workflowRegistrations: WorkflowRegistration[] = [];

  constructor(userDataDir: string, private readonly options: PluginManagerOptions = {}) {
    this.pluginRoot = path.join(userDataDir, "plugins");
    this.reviewRoot = path.join(userDataDir, "plugin-previews");
    if (!options.disabled) {
      for (const name of safeReadDirNames(this.reviewRoot)) {
        if (name.startsWith("preview-")) discardDirectory(path.join(this.reviewRoot, name));
      }
    }
  }

  get isChanging() { return this.changing; }

  get rootDir(): string {
    return this.pluginRoot;
  }

  listPlugins(): InstalledPluginRecord[] {
    return this.installedPlugins;
  }

  listWorkflowRegistrations(): WorkflowRegistration[] {
    return this.workflowRegistrations;
  }

  async reload(): Promise<void> {
    if (this.options.disabled) return;
    fs.mkdirSync(this.pluginRoot, { recursive: true });
    const sdk = createWorkflowSdk();
    const loaded: LoadedPluginVersion[] = [];
    for (const { manifestPath, state, id } of this.findPluginManifestPaths()) {
      const plugin = await this.loadPluginVersion(manifestPath, sdk);
      // A damaged revision must remain addressable by its real ID for recovery.
      if (state && (plugin.record.pluginId !== id || plugin.record.version !== state.active.version)) {
        plugin.workflows = [];
        Object.assign(plugin.record, {
          pluginId: id, version: state.active.version, status: "failed",
          error: plugin.record.error || "Plugin identity changed."
        });
      }
      this.decorate(plugin.record, state);
      loaded.push(plugin);
    }

    const deduplicated = failDuplicateWorkflowIds(loaded);
    this.installedPlugins = deduplicated
      .map((plugin) => plugin.record)
      .sort((a, b) => `${a.pluginId}@${a.version}`.localeCompare(`${b.pluginId}@${b.version}`));
    this.workflowRegistrations = deduplicated.flatMap((plugin) => plugin.workflows);
  }

  async previewGithub(request: { url?: unknown; pluginId?: unknown }) {
    this.ensureEnabled();
    const source = this.options.githubSource;
    if (!source) throw new Error("GitHub installs are unavailable.");
    const updating = request.pluginId !== undefined;
    if (updating && request.url !== undefined) throw new Error("Specify either a repository or an installed plugin.");
    const current = updating ? this.installedPlugins.find((entry) => entry.pluginId === request.pluginId) : undefined;
    const url = updating ? current?.github?.url : request.url;
    if (typeof url !== "string" || !url) throw new Error("A GitHub plugin repository is required.");
    if (this.previews.size + this.downloading >= 8) {
      const oldest = this.previews.entries().next().value;
      if (!oldest) throw new Error("Too many plugin downloads. Please retry later.");
      this.previews.delete(oldest[0]);
      clearTimeout(oldest[1].timer);
      discardDirectory(oldest[1].directory);
    }

    // Staging is outside the plugin search path. Restarting or cancelling never
    // makes an unapproved plugin discoverable.
    fs.mkdirSync(this.reviewRoot, { recursive: true });
    const directory = fs.mkdtempSync(path.join(this.reviewRoot, "preview-"));
    this.downloading++;
    let keep = false;
    try {
      const result = await source.downloadGithubPlugin(url, directory);
      const { manifest } = result;
      if (current && (manifest.id !== current.pluginId || result.url !== url)) {
        throw new Error("The repository no longer supplies the requested plugin.");
      }
      const existing = this.lookup(manifest.id);
      if (current && existing !== current) throw new Error("The installed plugin changed. Please check again.");
      if (existing?.github?.url.toLowerCase() === result.url.toLowerCase() &&
          !source.isNewerVersion(manifest.version, existing.version)) return null;

      const token = randomUUID();
      const digest = snapshotDigest(directory);
      const expires = Date.now() + 10 * 60 * 1000;
      const timer = setTimeout(() => {
        this.previews.delete(token);
        discardDirectory(directory);
      }, expires - Date.now()).unref();
      this.previews.set(token, { ...result, directory, existing, timer, expires, digest });
      keep = true;
      return {
        token, ...result,
        existing: existing && { version: existing.version, url: existing.github?.url }
      };
    } finally {
      this.downloading--;
      if (!keep) discardDirectory(directory);
    }
  }

  async installGithub(token: string): Promise<PluginInstallResult> {
    return this.change(async () => {
      const preview = this.previews.get(token);
      if (!preview) throw new Error("Invalid or expired review. Please review the plugin again.");
      this.previews.delete(token);
      clearTimeout(preview.timer);
      const { manifest, directory, url, commit, existing } = preview;
      const root = path.join(this.pluginRoot, manifest.id);
      const revision: Revision = { version: manifest.version, github: { url, commit, directory: randomUUID() } };
      const target = revisionDir(root, revision);
      let moved = false;
      try {
        if (preview.expires <= Date.now() || this.lookup(manifest.id) !== existing || snapshotDigest(directory) !== preview.digest) {
          throw new Error("Review expired or plugin changed. Please review the plugin again.");
        }
        this.assertIdle(existing);
        const previous = readRevisions(root)?.active ?? (existing && { version: existing.version });
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.renameSync(directory, target);
        moved = true;
        return await this.activate(manifest.id, { active: revision, previous }, existing);
      } catch (error) {
        if (moved) discardDirectory(target);
        throw error;
      } finally {
        if (!moved) discardDirectory(directory);
      }
    });
  }

  async rollback(pluginId: string): Promise<PluginInstallResult> {
    return this.change(async () => {
      const existing = this.lookup(pluginId);
      if (!existing) throw new Error("Plugin is not installed.");
      const state = readRevisions(path.join(this.pluginRoot, pluginId));
      if (!state?.previous) throw new Error("No previous version available.");
      this.assertIdle(existing);
      return this.activate(pluginId, { active: state.previous, previous: state.active }, existing);
    });
  }

  private async activate(id: string, state: RevisionState, existing?: InstalledPluginRecord): Promise<PluginInstallResult> {
    const root = path.join(this.pluginRoot, id);
    const old = readRevisions(root);
    const candidate = await this.loadPluginVersion(path.join(revisionDir(root, state.active), PLUGIN_MANIFEST_FILE), createWorkflowSdk());
    const plugin = candidate.record;
    if (plugin.status !== "loaded") throw new Error(plugin.error ?? "Plugin could not be loaded.");
    if (plugin.pluginId !== id || plugin.version !== state.active.version) throw new Error("Plugin identity changed.");
    const others = this.workflowRegistrations.filter((entry) => entry.plugin.id !== id);
    const duplicate = others.find((entry) => plugin.workflows.includes(entry.definition.manifest.id));
    if (duplicate) throw new Error(`Duplicate workflow id: ${duplicate.definition.manifest.id}`);
    // Async factories can yield while another run starts. Check again before
    // the synchronous commit point. The old registry stays live until then.
    this.assertIdle(existing);
    this.decorate(plugin, state);
    saveRevisions(root, state);
    this.installedPlugins = [...this.installedPlugins.filter((item) => item !== existing), plugin];
    this.workflowRegistrations = [...others, ...candidate.workflows];
    if (old?.previous && revisionDir(root, old.previous) !== plugin.installPath) {
      discardDirectory(revisionDir(root, old.previous));
    }
    return { plugin };
  }

  private decorate(plugin: InstalledPluginRecord, state?: RevisionState): void {
    if (!state) return;
    const github = state.active.github;
    if (github) plugin.github = { url: github.url, commit: github.commit };
    plugin.previousVersion = state.previous?.version;
  }

  private lookup(id: string): InstalledPluginRecord | undefined {
    const matches = this.installedPlugins.filter((plugin) => plugin.pluginId.toLowerCase() === id.toLowerCase());
    if (matches.length > 1 || (matches.length && matches[0].pluginId !== id)) {
      throw new Error("Conflicting installed plugin IDs or versions. Resolve the conflict before replacing.");
    }
    return matches[0];
  }

  private assertIdle(plugin?: InstalledPluginRecord): void {
    if (plugin && this.options.isBusy?.(plugin.workflows)) {
      throw new Error("Plugin has queued, running or paused work. Retry after the runs finish.");
    }
  }

  private ensureEnabled(): void {
    if (this.options.disabled) throw new Error("Workflow plugins are disabled for this launch.");
  }

  private async change<T>(operation: () => Promise<T>): Promise<T> {
    this.ensureEnabled();
    if (this.changing) throw new Error("Another plugin change is in progress. Please retry.");
    this.changing = true;
    try {
      return await operation();
    } finally {
      this.changing = false;
    }
  }

  async installFromPath(sourcePath: string): Promise<PluginInstallResult> {
    return this.change(async () => {
      const sourceDir = path.resolve(sourcePath);
      const manifest = readPluginManifest(path.join(sourceDir, PLUGIN_MANIFEST_FILE));
      // Reject broken local guides before copying a new version into the search path.
      readAgentInstructions(sourceDir, manifest);
      const targetDir = path.join(this.pluginRoot, manifest.id, manifest.version);
      const existing = this.lookup(manifest.id);
      const revisions = readRevisions(path.dirname(targetDir));
      if (fs.existsSync(targetDir) || revisions?.active.github || revisions?.previous?.github) {
        throw new Error(`Plugin ${manifest.id}@${manifest.version} is already installed.`);
      }

      fs.mkdirSync(path.dirname(targetDir), { recursive: true });
      if (existing) {
        this.assertIdle(existing);
        fs.mkdirSync(targetDir);
        try {
          fs.cpSync(sourceDir, targetDir, { recursive: true });
          return await this.activate(manifest.id, {
            active: { version: manifest.version }, previous: { version: existing.version }
          }, existing);
        } catch (error) {
          discardDirectory(targetDir);
          throw error;
        }
      }
      fs.cpSync(sourceDir, targetDir, { recursive: true });
      await this.reload();
      const plugin = this.installedPlugins.find((record) => record.pluginId === manifest.id && record.version === manifest.version);
      if (!plugin) throw new Error(`Installed plugin ${manifest.id}@${manifest.version} could not be loaded.`);
      return { plugin };
    });
  }

  async uninstall(pluginId: string, version?: string): Promise<void> {
    return this.change(async () => {
      const matches = this.installedPlugins.filter((plugin) =>
        plugin.pluginId === pluginId.trim() && (!version?.trim() || plugin.version === version.trim()));
      if (!matches.length) throw new Error("Plugin is not installed.");
      for (const plugin of matches) this.assertIdle(plugin);
      for (const plugin of matches) {
        const root = path.join(this.pluginRoot, plugin.pluginId);
        const target = readRevisions(root) || !version?.trim() ? root : plugin.installPath;
        assertPathInside(this.pluginRoot, target);
        fs.rmSync(target, { recursive: true, force: true });
      }
      await this.reload();
    });
  }

  private findPluginManifestPaths(): Array<{ id: string; manifestPath: string; state?: RevisionState }> {
    const paths: Array<{ id: string; manifestPath: string; state?: RevisionState }> = [];
    for (const pluginDirName of safeReadDirNames(this.pluginRoot).sort()) {
      const pluginDir = path.join(this.pluginRoot, pluginDirName);
      let state: RevisionState | undefined;
      try {
        state = readRevisions(pluginDir);
      } catch (error) {
        // A corrupt pointer must not activate older code or block unrelated plugins.
        console.warn("Could not read plugin revision state", pluginDir, error);
        continue;
      }
      if (state) {
        paths.push({ id: pluginDirName, manifestPath: path.join(revisionDir(pluginDir, state.active), PLUGIN_MANIFEST_FILE), state });
        continue;
      }
      for (const versionDirName of safeReadDirNames(pluginDir).sort()) {
        if (versionDirName === ".revisions") continue;
        const manifestPath = path.join(pluginDir, versionDirName, PLUGIN_MANIFEST_FILE);
        if (fs.existsSync(manifestPath)) paths.push({ id: pluginDirName, manifestPath });
      }
    }
    return paths;
  }

  private async loadPluginVersion(manifestPath: string, sdk: WorkflowSdk): Promise<LoadedPluginVersion> {
    const loadedAt = new Date().toISOString();
    let manifest: PluginManifest;
    try {
      manifest = readPluginManifest(manifestPath);
    } catch (error) {
      const fallback = failedRecordFromPath(manifestPath, loadedAt, error);
      return { record: fallback, workflows: [] };
    }

    const installPath = path.dirname(manifestPath);
    const entrypointPath = path.resolve(installPath, manifest.entrypoint);
    const baseRecord: InstalledPluginRecord = {
      pluginId: manifest.id,
      name: manifest.name,
      version: manifest.version,
      pluginApiVersion: manifest.pluginApiVersion,
      installPath,
      manifestPath,
      entrypointPath,
      workflows: manifest.workflows,
      capabilities: manifest.capabilities,
      status: supportsPluginApi(manifest.pluginApiVersion) ? "loaded" : "incompatible",
      loadedAt,
      error:
        supportsPluginApi(manifest.pluginApiVersion)
          ? null
          : `Plugin API ${manifest.pluginApiVersion} is incompatible. Upgrade Navoke or install a compatible plugin.`
    };

    if (baseRecord.status === "incompatible") {
      return { record: baseRecord, workflows: [] };
    }

    try {
      assertPathInside(installPath, entrypointPath);
      if (!fs.existsSync(entrypointPath)) throw new Error(`Entrypoint not found: ${entrypointPath}`);
      const instructions = readAgentInstructions(installPath, manifest);
      const workflows = await loadWorkflowDefinitions(entrypointPath, sdk);
      validatePluginWorkflows(manifest, workflows);
      return {
        record: { ...baseRecord, status: "loaded", error: null },
        workflows: workflows.map((definition) => ({
          definition: useIntegratedBrowser(definition),
          agentInstructions: instructions.get(definition.manifest.id),
          plugin: {
            id: manifest.id,
            name: manifest.name,
            version: manifest.version,
            source: "user",
            apiVersion: manifest.pluginApiVersion,
            installPath,
            capabilities: manifest.capabilities
          }
        }))
      };
    } catch (error) {
      return {
        record: { ...baseRecord, status: "failed", error: error instanceof Error ? error.message : String(error) },
        workflows: []
      };
    }
  }
}

// Older dual-mode plugins default to a separate profile in their
// schema. Supply the shared session before validation for UI, CLI and API runs.
function useIntegratedBrowser(definition: WorkflowDefinition): WorkflowDefinition {
  const { manifest } = definition;
  if (!manifest.uiCapabilities?.includes("browser.profile")) return definition;
  if (!manifest.uiCapabilities.includes("browser.integrated")) {
    throw new Error("This plugin requires standalone browser profiles. Install a version supporting integrated Chromium.");
  }

  const hasHeadless = manifest.inputFields.some(field => field.name === "headless");
  const inputSchema = z.preprocess((input, ctx) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) return input;
    const values = input as Record<string, unknown>;
    if ((values.profileName !== undefined && values.profileName !== INTEGRATED_PROFILE) ||
        (hasHeadless && values.headless !== undefined && values.headless !== false)) {
      ctx.addIssue({ code: "custom", message: PROFILE_ERROR });
      return z.NEVER;
    }
    return { ...values, profileName: INTEGRATED_PROFILE, ...(hasHeadless ? { headless: false } : {}) };
  }, definition.inputSchema);
  return {
    ...definition,
    inputSchema,
    manifest: {
      ...manifest,
      uiCapabilities: manifest.uiCapabilities.filter(capability => capability !== "browser.profile"),
      inputFields: manifest.inputFields.filter(field => !["profileName", "headless"].includes(field.name))
    }
  };
}

function readPluginManifest(manifestPath: string): PluginManifest {
  const raw = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as unknown;
  return parsePluginManifest(raw);
}

function readAgentInstructions(root: string, manifest: PluginManifest) {
  const guides = new Map<string, { summary: string; markdown: string }>();
  for (const [id, relative] of Object.entries(manifest.agentInstructions ?? {})) {
    const file = resolveProjectPath(root, "./" + relative.replace(/^\.\//, ""));
    const stat = file && fs.statSync(file, { throwIfNoEntry: false });
    if (!file || !stat || !stat.isFile() || stat.size > 64 * 1024) {
      throw new Error(`Invalid agentInstructions for ${id}: expected a Markdown file within the plugin up to 64 KiB (${relative}).`);
    }
    const markdown = new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
    const summary = markdown.split(/\r?\n/).map(line => line.trim()).find(line => line && !line.startsWith("#"));
    if (!summary) throw new Error(`Missing agentInstructions summary for ${id} in ${relative}.`);
    guides.set(id, { summary: summary.slice(0, 240), markdown });
  }
  return guides;
}

async function loadWorkflowDefinitions(entrypointPath: string, sdk: WorkflowSdk): Promise<WorkflowDefinition[]> {
  const resolvedEntrypoint = require.resolve(entrypointPath);
  delete require.cache[resolvedEntrypoint];
  const loaded = require(resolvedEntrypoint) as unknown;
  const exported = isRecord(loaded) && "default" in loaded && loaded.default ? loaded.default : loaded;
  const candidate = await resolveWorkflowExport(exported, sdk);
  if (Array.isArray(candidate)) return candidate;
  if (isWorkflowDefinition(candidate)) return [candidate];
  throw new Error("Plugin entrypoint must export a workflow, workflows array, or createWorkflows(sdk) factory.");
}

async function resolveWorkflowExport(exported: unknown, sdk: WorkflowSdk): Promise<unknown> {
  if (typeof exported === "function") return (exported as WorkflowFactory)(sdk);
  if (isRecord(exported)) {
    if (typeof exported.createWorkflows === "function") return (exported.createWorkflows as WorkflowFactory)(sdk);
    if (Array.isArray(exported.workflows)) return exported.workflows;
    if (isWorkflowDefinition(exported.workflow)) return exported.workflow;
  }
  return exported;
}

function validatePluginWorkflows(manifest: PluginManifest, workflows: WorkflowDefinition[]): void {
  if (workflows.length === 0) throw new Error("Plugin exported no workflows.");
  const exportedIds = new Set<string>();
  for (const workflow of workflows) {
    if (!isWorkflowDefinition(workflow)) throw new Error("Plugin exported an invalid workflow definition.");
    if (workflow.manifest.uiCapabilities?.some(value => value.startsWith("extension."))) {
      throw new Error(RETIRED_BROWSER_MESSAGE);
    }
    if (exportedIds.has(workflow.manifest.id)) throw new Error(`Duplicate workflow id in plugin: ${workflow.manifest.id}`);
    exportedIds.add(workflow.manifest.id);
    if (!manifest.workflows.includes(workflow.manifest.id)) {
      throw new Error(`Workflow ${workflow.manifest.id} is not declared in plugin.json.`);
    }
  }

  for (const workflowId of manifest.workflows) {
    if (!exportedIds.has(workflowId)) throw new Error(`Declared workflow ${workflowId} was not exported by the plugin.`);
  }
}

function isWorkflowDefinition(value: unknown): value is WorkflowDefinition {
  return Boolean(
    isRecord(value) &&
      isRecord(value.manifest) &&
      typeof value.manifest.id === "string" &&
      typeof value.manifest.version === "string" &&
      isRecord(value.inputSchema) &&
      typeof value.inputSchema.safeParse === "function" &&
      isRecord(value.outputSchema) &&
      typeof value.outputSchema.safeParse === "function" &&
      typeof value.run === "function"
  );
}

function failedRecordFromPath(manifestPath: string, loadedAt: string, error: unknown): InstalledPluginRecord {
  const installPath = path.dirname(manifestPath);
  const version = path.basename(installPath);
  const pluginId = path.basename(path.dirname(installPath));
  return {
    pluginId,
    name: pluginId,
    version,
    pluginApiVersion: "unknown",
    installPath,
    manifestPath,
    entrypointPath: installPath,
    workflows: [],
    capabilities: [],
    status: "failed",
    loadedAt,
    error: error instanceof Error ? error.message : String(error)
  };
}

function failDuplicateWorkflowIds(plugins: LoadedPluginVersion[]): LoadedPluginVersion[] {
  const owners = new Map<string, string[]>();
  for (const plugin of plugins) {
    for (const workflow of plugin.workflows) {
      const key = workflow.definition.manifest.id;
      owners.set(key, [...(owners.get(key) ?? []), `${plugin.record.pluginId}@${plugin.record.version}`]);
    }
  }

  const duplicateIds = [...owners.entries()].filter((entry) => entry[1].length > 1);
  if (duplicateIds.length === 0) return plugins;

  const failingPlugins = new Set(duplicateIds.flatMap((entry) => entry[1]));
  const duplicateSummary = duplicateIds.map(([workflowId, pluginIds]) => `${workflowId} (${pluginIds.join(", ")})`).join("; ");

  return plugins.map((plugin) => {
    const pluginKey = `${plugin.record.pluginId}@${plugin.record.version}`;
    if (!failingPlugins.has(pluginKey)) return plugin;
    return {
      record: {
        ...plugin.record,
        status: "failed",
        error: `Duplicate workflow id across installed plugins: ${duplicateSummary}`
      },
      workflows: []
    };
  });
}

function safeReadDirNames(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
}

function assertPathInside(parent: string, candidate: string): void {
  const resolvedParent = path.resolve(parent);
  const resolvedCandidate = path.resolve(candidate);
  const parentKey = pathComparisonKey(resolvedParent);
  const candidateKey = pathComparisonKey(resolvedCandidate);
  if (candidateKey !== parentKey && !candidateKey.startsWith(`${parentKey}${path.sep}`)) {
    throw new Error(`Path is outside the plugin directory: ${resolvedCandidate}`);
  }
}

function pathComparisonKey(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
