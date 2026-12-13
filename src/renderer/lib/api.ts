import type { GithubPluginPreview } from "../../cli/githubPlugin";

export interface WorkflowManifest {
  id: string;
  title: string;
  description: string;
  category: string;
  version: string;
  concurrency: number;
  requiresBrowser: boolean;
  targetUrl?: string;
  outputKinds: string[];
  uiCapabilities?: Array<"extension.tabRouting" | "extension.focusTarget" | "browser.profile">;
  calibrationPresets?: WorkflowCalibrationPreset[];
  inputFields: Array<{
    name: string;
    label: string;
    type: string;
    required?: boolean;
    placeholder?: string;
    help?: string;
    defaultValue?: unknown;
    options?: Array<{ label: string; value: string }>;
    fileValue?: "array" | "single";
    maxFiles?: number;
    filePickerTitle?: string;
    fileFilters?: Array<{ name: string; extensions: string[] }>;
    group?: string;
  }>;
}

export interface WorkflowCalibrationPresetAssignment {
  key: string;
  label: string;
  path: string[];
}

export interface WorkflowCalibrationPreset {
  id: string;
  label: string;
  description?: string;
  targetField: string;
  defaultValue?: unknown;
  assignments: WorkflowCalibrationPresetAssignment[];
}

export type WorkflowPresentationItem =
  | { kind: "text"; label?: string; value: string }
  | { kind: "inputFile"; label?: string; field: string; index?: number; path: string }
  | { kind: "artifact"; label?: string; artifactId: string; preview?: "default" | "image" | "model" }
  | { kind: "pair"; label?: string; left?: WorkflowPresentationItem; right?: WorkflowPresentationItem }
  | { kind: "grid"; label?: string; items: WorkflowPresentationItem[] };

export interface WorkflowPresentationGroup {
  id?: string;
  title?: string;
  description?: string;
  items: WorkflowPresentationItem[];
}

export interface WorkflowRunPresentation {
  title?: string;
  groups: WorkflowPresentationGroup[];
}

export type PluginSource = "builtin" | "user";

export type WorkflowPluginCapability = "filesystem.artifacts" | "browser" | "extension.browser";

export type RunOrigin =
  | { source: "ui" }
  | {
      source: "cli";
      agentName?: string;
      command?: string;
      cwd?: string;
      pid?: number;
      cliVersion?: string;
    };

export interface WorkflowPluginMetadata {
  id: string;
  name: string;
  version: string;
  source: PluginSource;
  apiVersion: string;
  installPath?: string;
  capabilities: WorkflowPluginCapability[];
}

export interface WorkflowSummary {
  manifest: WorkflowManifest;
  plugin: WorkflowPluginMetadata;
  availability: {
    status: "available";
  };
}

export interface InstalledPluginRecord {
  github?: { url: string; commit: string };
  previousVersion?: string;
  pluginId: string;
  name: string;
  version: string;
  pluginApiVersion: string;
  installPath: string;
  manifestPath: string;
  entrypointPath: string;
  workflows: string[];
  capabilities: WorkflowPluginCapability[];
  status: "loaded" | "failed" | "incompatible";
  loadedAt: string;
  error: string | null;
}

export interface PluginListResult {
  rootDir: string;
  plugins: InstalledPluginRecord[];
}

export interface RunRecord {
  id: string;
  workflowId: string;
  workflowVersion?: string | null;
  pluginId?: string | null;
  pluginVersion?: string | null;
  pluginApiVersion?: string | null;
  pluginSource?: PluginSource | "unknown" | null;
  origin: RunOrigin;
  runNumber: number | null;
  name: string;
  runDir: string | null;
  status: "queued" | "running" | "pausing" | "waiting_manual" | "completed" | "failed" | "cancelled";
  currentStep: string | null;
  progress: number;
  input: unknown;
  output: unknown | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowLibraryEntry {
  id: string;
  name: string;
  workflowId: string;
  workflowVersion?: string | null;
  pluginId?: string | null;
  pluginVersion?: string | null;
  pluginApiVersion?: string | null;
  pluginSource?: PluginSource | "unknown" | null;
  sourceRunId: string | null;
  input: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface ArtifactRecord {
  id: string;
  runId: string;
  kind: "image" | "model" | "download" | "trace" | "screenshot" | "log" | "json";
  name: string;
  path: string;
  mimeType: string | null;
  size: number;
  metadata: unknown | null;
  createdAt: string;
}

export type RunArtifactPreview = Pick<
  ArtifactRecord,
  "id" | "runId" | "kind" | "name" | "mimeType" | "size" | "metadata" | "createdAt"
>;

export interface RunArtifactSummary {
  previews: RunArtifactPreview[];
  visualTotal: number;
  hiddenVisualCount: number;
  counts: Partial<Record<ArtifactRecord["kind"], number>>;
  total: number;
}

export interface RunListRecord extends RunRecord {
  artifactSummary: RunArtifactSummary;
}

export interface RuntimeEvent {
  id: number;
  runId: string;
  type: string;
  message: string;
  data: unknown | null;
  createdAt: string;
}

export interface FileValidationRecord {
  path: string;
  exists: boolean;
  isFile: boolean;
  size: number | null;
  error?: string;
}

export interface FileValidationResult {
  files: FileValidationRecord[];
}

export interface RunDetail {
  run: RunRecord;
  events: RuntimeEvent[];
  artifacts: ArtifactRecord[];
}

export interface SystemInfo {
  paths: Record<string, string>;
  runner: { queued: number; running: number };
  plugins?: {
    rootDir: string;
    installed: number;
  };
  extension: {
    requiredProtocolVersion: number;
    connected: number;
    compatible: number;
    incompatible: number;
    connectedClients: Array<{
      id: string;
      url: string;
      title: string;
      status: string;
      protocolVersion: number | null;
      extensionVersion: string;
      routingToken?: string;
      controllerId?: string;
      tabId?: number;
      windowId?: number;
      controllerHeartbeatOk?: boolean;
      controllerHeartbeatAt?: string;
      controllerHeartbeatError?: string;
      compatible: boolean;
      incompatibilityReason?: string;
      lastSeenAt: string;
    }>;
    connectedControllers: Array<{
      id: string;
      status: string;
      protocolVersion: number | null;
      extensionVersion: string;
      compatible: boolean;
      incompatibilityReason?: string;
      lastSeenAt: string;
      capabilities?: string[];
      diagnostics?: Record<string, unknown>;
    }>;
    compatibleControllers: number;
    incompatibleControllers: number;
    controllerDiagnostics?: {
      compatibleTabsWithController: number;
      compatibleTabsWithoutController: number;
      latestControllerHeartbeatAt?: string;
      latestControllerHeartbeatOk?: boolean;
      latestControllerHeartbeatError?: string;
      connectedTabDiagnostics: Array<{
        id: string;
        url: string;
        title: string;
        routingToken?: string;
        controllerId?: string;
        tabId?: number;
        windowId?: number;
        controllerHeartbeatOk?: boolean;
        controllerHeartbeatAt?: string;
        controllerHeartbeatError?: string;
      }>;
    };
    controllerCommandDiagnostics?: {
      pendingCount: number;
      runningCount: number;
      lastPollAt?: string;
      lastPollControllerId?: string;
      lastPollResult?: "leased" | "none" | "error";
      lastPollCommandId?: string;
      lastPollError?: string;
      lastCompletionAt?: string;
      lastCompletionCommandId?: string;
      lastCompletionStatus?: "completed" | "failed";
      lastCompletionError?: string;
      recentCommands: Array<{
        id: string;
        controllerId: string;
        commandKind: string;
        status: string;
        createdAt: string;
        updatedAt: string;
        ageMs: number;
        url?: string;
        error?: string;
      }>;
    };
  };
}

export type AppConfig = NavokeConfig;

export type WorkflowLabSessionMode = "playwright" | "extension";
export type WorkflowLabProfileWorkflowId = string;

export interface LabSelectorCandidate {
  selector: string;
  engine: "css" | "text" | "role";
  source: string;
  confidence: number;
}

export interface LabInteractiveElement {
  index: number;
  tagName: string;
  label: string;
  text: string;
  role?: string;
  ariaLabel?: string;
  type?: string;
  disabled: boolean;
  visible: boolean;
  attributes: Record<string, string>;
  selectors: LabSelectorCandidate[];
}

export interface LabInspectionModel {
  url: string;
  title: string;
  capturedAt: string;
  viewport: { width: number; height: number };
  bodyTextSample: string;
  bodyTextLength: number;
  fingerprint: string;
  imageFingerprints: string[];
  interactiveElements: LabInteractiveElement[];
}

export interface WorkflowLabArtifactRef {
  name: string;
  path: string;
  mimeType: string;
  size: number;
}

export interface WorkflowLabActionLogEntry {
  id: string;
  type: string;
  message: string;
  data?: unknown;
  createdAt: string;
}

export interface WorkflowLabSessionSummary {
  id: string;
  mode: WorkflowLabSessionMode;
  targetUrl: string;
  profileWorkflowId?: WorkflowLabProfileWorkflowId;
  profileName?: string;
  clientId?: string;
  status: "ready" | "closed";
  title?: string;
  url?: string;
  createdAt: string;
  updatedAt: string;
  artifacts: WorkflowLabArtifactRef[];
  actionLog: WorkflowLabActionLogEntry[];
}

export type WorkflowLabAction =
  | { kind: "hover"; selector: string }
  | { kind: "click"; selector: string }
  | { kind: "fill"; selector: string; value: string }
  | { kind: "submit"; selector: string }
  | { kind: "attach-file"; selector: string; filePaths: string[] };

export type LabWaitCondition =
  | { kind: "element"; selector: string; state: "visible" | "hidden" | "enabled" | "disabled"; timeoutMs?: number }
  | { kind: "text"; text: string; state: "present" | "absent"; timeoutMs?: number }
  | { kind: "image-count"; selector?: string; minCount: number; previousFingerprints?: string[]; timeoutMs?: number }
  | { kind: "url"; value: string; match: "contains" | "equals" | "regex"; timeoutMs?: number }
  | { kind: "network-idle"; timeoutMs?: number }
  | { kind: "document-ready"; timeoutMs?: number };

export interface WorkflowLabInspectionResult {
  session: WorkflowLabSessionSummary;
  inspection: LabInspectionModel;
  screenshotBase64?: string;
  screenshotMimeType?: string;
  artifacts: WorkflowLabArtifactRef[];
}

export interface WorkflowLabWaitResult {
  session: WorkflowLabSessionSummary;
  condition: LabWaitCondition;
  satisfied: boolean;
  reason: string;
  elapsedMs: number;
  diagnostics: Record<string, unknown>;
}

let configPromise: Promise<AppConfig> | null = null;

export function getConfig(): Promise<AppConfig> {
  configPromise ??= window.navoke.getConfig();
  return configPromise;
}

export async function openProject(path?: string): Promise<AppConfig> {
  const config = await window.navoke.openProject(path);
  configPromise = Promise.resolve(config);
  return config;
}

export async function renameProject(projectPath: string, name: string): Promise<AppConfig> {
  const config = await window.navoke.renameProject(projectPath, name);
  configPromise = Promise.resolve(config);
  return config;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const config = await getConfig();
  if (!config.apiBaseUrl) {
    throw new Error("Open a project folder before using the local API.");
  }
  const response = await fetch(`${config.apiBaseUrl}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(path.startsWith("/api/plugins/") && init?.method && init.method !== "GET" && config.pluginMutationKey
        ? { "X-Navoke-Plugin-Key": config.pluginMutationKey }
        : {}),
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(body.error ?? response.statusText);
  }
  return response.json() as Promise<T>;
}

export async function listWorkflows(): Promise<WorkflowSummary[]> {
  return apiFetch("/api/workflows");
}

export async function listPlugins(): Promise<PluginListResult> {
  return apiFetch("/api/plugins");
}

export async function installPlugin(path: string): Promise<{ plugin: InstalledPluginRecord }> {
  return apiFetch("/api/plugins/install", { method: "POST", body: JSON.stringify({ path }) });
}

export async function previewGithubPlugin(
  source: { url: string } | { pluginId: string }
): Promise<{ preview: GithubPluginPreview | null }> {
  return apiFetch("/api/plugins/github/preview", { method: "POST", body: JSON.stringify(source) });
}

export async function installGithubPlugin(token: string): Promise<{ plugin: InstalledPluginRecord }> {
  return apiFetch("/api/plugins/github/install", { method: "POST", body: JSON.stringify({ token }) });
}

export async function rollbackPlugin(pluginId: string): Promise<{ plugin: InstalledPluginRecord }> {
  return apiFetch("/api/plugins/rollback", { method: "POST", body: JSON.stringify({ pluginId }) });
}

export async function uninstallPlugin(pluginId: string, version?: string): Promise<{ id: string; deleted: true }> {
  const query = version ? `?version=${encodeURIComponent(version)}` : "";
  return apiFetch(`/api/plugins/${encodeURIComponent(pluginId)}${query}`, { method: "DELETE" });
}

export async function listRuns(): Promise<RunListRecord[]> {
  return apiFetch("/api/runs");
}

export async function listWorkflowLibraryEntries(): Promise<WorkflowLibraryEntry[]> {
  return apiFetch("/api/library");
}

export async function getWorkflowLibraryEntry(id: string): Promise<WorkflowLibraryEntry> {
  return apiFetch(`/api/library/${encodeURIComponent(id)}`);
}

export async function saveRunToWorkflowLibrary(input: { runId: string; name?: string }): Promise<WorkflowLibraryEntry> {
  return apiFetch("/api/library/from-run", { method: "POST", body: JSON.stringify(input) });
}

export async function renameWorkflowLibraryEntry(id: string, name: string): Promise<WorkflowLibraryEntry> {
  return apiFetch(`/api/library/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export async function deleteWorkflowLibraryEntry(id: string): Promise<{ id: string; deleted: true }> {
  return apiFetch(`/api/library/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function createRunFromWorkflowLibraryEntry(input: {
  entryId: string;
  name?: string;
  inputOverrides?: unknown;
  origin?: RunOrigin;
}): Promise<RunRecord> {
  return apiFetch(`/api/library/${encodeURIComponent(input.entryId)}/runs`, {
    method: "POST",
    body: JSON.stringify({
      ...(input.name ? { name: input.name } : {}),
      ...(input.inputOverrides !== undefined ? { inputOverrides: input.inputOverrides } : {}),
      ...(input.origin ? { origin: input.origin } : {})
    })
  });
}

export async function getRun(id: string): Promise<RunDetail> {
  return apiFetch(`/api/runs/${id}`);
}

export async function getSystemInfo(): Promise<SystemInfo> {
  return apiFetch("/api/system");
}

export async function focusExtensionClient(clientId: string): Promise<{ ok: true; result?: unknown }> {
  return apiFetch(`/api/extension/clients/${encodeURIComponent(clientId)}/focus`, { method: "POST", body: "{}" });
}

export async function openExtensionTab(url: string): Promise<{ ok: true; result?: unknown }> {
  return apiFetch("/api/extension/tabs/open", { method: "POST", body: JSON.stringify({ url }) });
}

export async function validateFilePaths(paths: string[]): Promise<FileValidationResult> {
  return apiFetch("/api/files/validate", { method: "POST", body: JSON.stringify({ paths }) });
}

export async function listLabSessions(): Promise<WorkflowLabSessionSummary[]> {
  return apiFetch("/api/lab/sessions");
}

export async function createLabSession(input: {
  mode: WorkflowLabSessionMode;
  targetUrl?: string;
  profileWorkflowId?: WorkflowLabProfileWorkflowId;
  profileName?: string;
  clientId?: string;
}): Promise<WorkflowLabSessionSummary> {
  return apiFetch("/api/lab/sessions", { method: "POST", body: JSON.stringify(input) });
}

export async function closeLabSession(id: string): Promise<WorkflowLabSessionSummary> {
  return apiFetch(`/api/lab/sessions/${id}`, { method: "DELETE" });
}

export async function inspectLabSession(id: string): Promise<WorkflowLabInspectionResult> {
  return apiFetch(`/api/lab/sessions/${id}/inspect`, { method: "POST", body: "{}" });
}

export async function runLabAction(input: { sessionId: string; action: WorkflowLabAction }): Promise<{ session: WorkflowLabSessionSummary }> {
  return apiFetch(`/api/lab/sessions/${input.sessionId}/actions`, {
    method: "POST",
    body: JSON.stringify({ action: input.action })
  });
}

export async function waitForLabCondition(input: {
  sessionId: string;
  condition: LabWaitCondition;
}): Promise<WorkflowLabWaitResult> {
  return apiFetch(`/api/lab/sessions/${input.sessionId}/wait`, {
    method: "POST",
    body: JSON.stringify({ condition: input.condition })
  });
}

export async function createRun(input: { workflowId: string; name?: string; input: unknown; origin?: RunOrigin }): Promise<RunRecord> {
  return apiFetch("/api/runs", { method: "POST", body: JSON.stringify(input) });
}

export async function renameRun(id: string, name: string): Promise<RunRecord> {
  return apiFetch(`/api/runs/${id}`, { method: "PATCH", body: JSON.stringify({ name }) });
}

export async function cancelRun(id: string): Promise<RunRecord> {
  return apiFetch(`/api/runs/${id}/cancel`, { method: "POST", body: "{}" });
}

export async function pauseRun(id: string): Promise<RunRecord> {
  return apiFetch(`/api/runs/${id}/pause`, { method: "POST", body: "{}" });
}

export async function resumeRun(id: string): Promise<RunRecord> {
  return apiFetch(`/api/runs/${id}/resume`, { method: "POST", body: "{}" });
}

export async function deleteRun(id: string): Promise<{ id: string; deleted: true }> {
  return apiFetch(`/api/runs/${id}`, { method: "DELETE" });
}

export async function artifactUrl(id: string): Promise<string> {
  const config = await getConfig();
  return `${config.apiBaseUrl}/api/artifacts/${id}/file`;
}

export async function artifactDownloadUrl(id: string): Promise<string> {
  const config = await getConfig();
  return `${config.apiBaseUrl}/api/artifacts/${id}/download`;
}

export async function artifactAssetUrl(id: string, relativePath: string): Promise<string> {
  const config = await getConfig();
  const encodedPath = relativePath
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `${config.apiBaseUrl}/api/artifacts/${id}/assets/${encodedPath}`;
}

export async function runInputFileUrl(runId: string, field: string, index: number): Promise<string> {
  const config = await getConfig();
  return `${config.apiBaseUrl}/api/runs/${runId}/input-files/${field}/${index}`;
}

export async function subscribeRuntimeEvents(onMessage: (message: unknown) => void): Promise<() => void> {
  const config = await getConfig();
  const source = new EventSource(`${config.apiBaseUrl}/api/events`);
  source.onmessage = (event) => onMessage(JSON.parse(event.data));
  return () => source.close();
}
