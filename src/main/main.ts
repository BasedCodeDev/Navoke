import { installIntegratedBrowser } from "./automation/integratedBrowser";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { app, BrowserWindow, dialog, ipcMain, Menu, Notification, shell } from "electron";
import { AgentSetupManager, type AgentSetupPreferences, type AgentSetupTarget } from "./agentSetup";
import { ApiServer } from "./api/server";
import { SqliteStore } from "./db/sqliteStore";
import { WorkflowLab } from "./lab/workflowLab";
import * as githubSource from "./plugins/githubSource";
import { PluginManager } from "./plugins/pluginManager";
import { AppSettingsStore, projectDisplayName, renameProject as writeProjectName } from "./projectSettings";
import { RuntimeEventBus } from "./runtime/eventBus";
import { LocalWorkflowRunner } from "./runtime/localWorkflowRunner";
import { attachManualWaitNotifications } from "./runtime/manualWaitNotifications";
import { createRuntimePaths } from "./runtime/paths";
import { removeRuntimePointer, writeRuntimePointer } from "./runtime/runtimePointer";
import type { RunRecord, RuntimePaths, WorkflowRegistry } from "./runtime/types";
import { AppUpdater } from "./updates/updater";
import { restartInfo } from "./updates/install";
import { createWorkflowRegistry } from "./workflows";

interface RuntimeState {
  apiServer: ApiServer;
  eventBus: RuntimeEventBus;
  paths: RuntimePaths;
  manualWaitNotifications: () => void;
  runner: LocalWorkflowRunner;
  store: SqliteStore;
  workflowLab: WorkflowLab;
}

interface AppConfig {
  apiBaseUrl: string;
  dataDir: string;
  projectDir: string | null;
  projectName: string | null;
  recentProjects: Array<{ name: string; path: string; exists: boolean }>;
  projectDialogCancelled?: boolean;
  platform: NodeJS.Platform;
  pluginRootDir: string | null;
}

let mainWindow: BrowserWindow | null = null;
let runtime: RuntimeState | null = null;
let updateBrowserRun: ((id: string, status: string, message?: string | null) => void) | undefined;
let settingsStore: AppSettingsStore | null = null;
let agentSetupManager: AgentSetupManager | null = null;
let pluginManager: PluginManager | null = null;
let workflows: WorkflowRegistry = new Map();
let startupCanCreateWindow = false;
let pendingWindowFocus = false;
const APP_ICON_PNG_RELATIVE_PATH = path.join("assets", "app-icon.png");
const APP_ICON_ICO_RELATIVE_PATH = path.join("assets", "app-icon.ico");
const WINDOWS_APP_USER_MODEL_ID = "dev.basedcode.navoke";
const TEST_USER_DATA_DIR_ENV = "NAVOKE_USER_DATA_DIR";
const LEGACY_TEST_USER_DATA_DIR_ENV = "BASED_BLINK_USER_DATA_DIR";
const hiddenTestWindow = process.env.NAVOKE_TEST_WINDOW === "hidden";

app.setName("Navoke");
if (process.platform === "win32") {
  app.setAppUserModelId(WINDOWS_APP_USER_MODEL_ID);
}

const singleInstanceUserDataDir = applyUserDataDirOverride();
const gotSingleInstanceLock = app.requestSingleInstanceLock({
  userDataDir: singleInstanceUserDataDir
});

const restart = restartInfo();
let openingProject = false;
let rendererReady = false;
const updater = new AppUpdater({
  version: app.getVersion(),
  packaged: app.isPackaged,
  dataPaths: () => [app.getPath("userData"), ...(settingsStore?.recentProjectDirs ?? [])],
  busy: () => {
    const stats = runtime?.runner.stats();
    return Boolean(openingProject || closing || stats?.queued || stats?.running || pluginManager?.isChanging);
  },
  notify: state => mainWindow?.webContents.send("updates:state", state),
  quit: () => app.quit()
});

async function bootstrap(): Promise<void> {
  const appIconPath = resolveAppIconPath();
  if (process.platform === "darwin" && appIconPath && app.dock) {
    app.dock.setIcon(appIconPath);
  }
  Menu.setApplicationMenu(null);
  const userDataDir = app.getPath("userData");
  settingsStore = new AppSettingsStore(userDataDir);
  agentSetupManager = createAgentSetupManager();
  pluginManager = new PluginManager(userDataDir, {
    disabled: process.argv.includes("--no-workflow-plugins"),
    githubSource,
    isBusy: (ids) => runtime?.runner.hasActiveWork(ids) ?? false
  });
  await pluginManager.reload();
  replaceWorkflowRegistry(createWorkflowRegistry(pluginManager));
  registerIpc();

  const lastProjectDir = settingsStore.lastProjectDir;
  if (lastProjectDir && fs.existsSync(lastProjectDir)) {
    try {
      await openProject(lastProjectDir);
    } catch (error) {
      if (restart?.trial) throw error;
      reportStartupError("Could not reopen project", error instanceof Error ? error.message : String(error));
    }
  }

  startupCanCreateWindow = true;
  if (pendingWindowFocus || !mainWindow) {
    pendingWindowFocus = false;
    focusExistingWindow();
  }
}

function applyUserDataDirOverride(): string {
  const override = process.env[TEST_USER_DATA_DIR_ENV]?.trim() || process.env[LEGACY_TEST_USER_DATA_DIR_ENV]?.trim();
  if (!override) return app.getPath("userData");
  const userDataDir = path.resolve(override);
  fs.mkdirSync(userDataDir, { recursive: true });
  app.setPath("userData", userDataDir);
  return userDataDir;
}

function getConfig(): AppConfig {
  return {
    apiBaseUrl: runtime?.apiServer.baseUrl ?? "",
    dataDir: runtime?.paths.dataDir ?? "",
    projectDir: runtime?.paths.projectDir ?? null,
    projectName: runtime?.paths.projectDir ? projectDisplayName(runtime.paths.projectDir) : null,
    recentProjects: getRecentProjects(),
    platform: process.platform,
    pluginRootDir: pluginManager?.rootDir ?? null,
  };
}

function getRecentProjects(): Array<{ name: string; path: string; exists: boolean }> {
  return (settingsStore?.recentProjectDirs ?? []).map((projectDir) => {
    const exists = fs.existsSync(projectDir);
    return {
      name: exists ? projectDisplayName(projectDir) : path.basename(projectDir) || projectDir,
      path: projectDir,
      exists
    };
  });
}

async function openProject(projectDir: string): Promise<AppConfig> {
  await closeRuntime();

  const paths = createRuntimePaths(projectDir);
  const eventBus = new RuntimeEventBus();
  const store = await SqliteStore.open(paths.dbPath, paths.projectDir);
  eventBus.subscribe(event => {
    if (event.kind !== "run-updated" || !updateBrowserRun) return;
    const run = store.getRun(event.runId);
    if (run) updateBrowserRun(run.id, run.status, run.currentStep);
  });
  const runner = new LocalWorkflowRunner(workflows, store, paths, eventBus);
  const manualWaitNotifications = attachManualWaitNotifications(eventBus, store, {
    notify: showManualWaitNotification
  });
  const workflowLab = new WorkflowLab(paths);
  const apiServer = new ApiServer({
    store,
    runner,
    eventBus,
    workflows,
    plugins: getPluginManager(),
    blockChanges: () => updater.restarting || Boolean(restart?.trial && !rendererReady),
    reloadWorkflows,
    paths,
    workflowLab
  });
  await apiServer.start();
  writeRuntimePointer(paths, apiServer.baseUrl);

  runtime = { apiServer, eventBus, paths, manualWaitNotifications, runner, store, workflowLab };
  settingsStore?.setLastProjectDir(paths.projectDir);
  return getConfig();
}

async function reloadWorkflows(): Promise<void> {
  replaceWorkflowRegistry(createWorkflowRegistry(getPluginManager()));
}

function replaceWorkflowRegistry(next: WorkflowRegistry): void {
  workflows.clear();
  for (const [workflowId, registration] of next) {
    workflows.set(workflowId, registration);
  }
}

function getPluginManager(): PluginManager {
  if (!pluginManager) throw new Error("Plugin manager is not initialized.");
  return pluginManager;
}

function getAgentSetupManager(): AgentSetupManager {
  if (!agentSetupManager) throw new Error("Agent setup is not initialized.");
  return agentSetupManager;
}

async function closeRuntime(): Promise<void> {
  const current = runtime;
  runtime = null;
  if (!current) return;

  let shutdownError: unknown;
  try {
    await current.runner.shutdown();
  } catch (error) {
    shutdownError = error;
  }
  current.manualWaitNotifications();
  await current.workflowLab.closeAll();
  await current.apiServer.stop();
  removeRuntimePointer(current.paths);
  current.store.close();
  if (shutdownError) throw shutdownError;
}

async function chooseProjectDirectory(title: string): Promise<string | null> {
  const options: Electron.OpenDialogOptions = {
    title,
    properties: ["openDirectory", "createDirectory"]
  };
  const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
  return result.canceled ? null : result.filePaths[0] ?? null;
}

function registerIpc(): void {
  const handle: typeof ipcMain.handle = (channel, listener) => {
    ipcMain.handle(channel, (event, ...args) => {
      const host = mainWindow?.webContents;
      if (!host || host.isDestroyed() || event.sender !== host || event.senderFrame !== host.mainFrame) {
        throw new Error("Untrusted application caller");
      }
      return listener(event, ...args);
    });
  };
  handle("updates:status", () => updater.state);
  handle("updates:check", () => updater.check());
  handle("updates:download", () => updater.download());
  handle("updates:install", () => updater.install());
  handle("app:ready", () => {
    if (rendererReady) return;
    restart?.ready(app.getVersion());
    rendererReady = true;
    updater.startup(restart?.trial === false);
  });
  handle("app:get-config", () => getConfig());

  handle("agent-setup:get-status", () => getAgentSetupManager().getStatus());

  handle("agent-setup:install", (_event, input?: { targets?: AgentSetupTarget[] }) => {
    return getAgentSetupManager().install(Array.isArray(input?.targets) ? input.targets : []);
  });

  handle("agent-setup:save-preferences", (_event, input?: { targets?: AgentSetupTarget[] }) => {
    return getAgentSetupManager().savePreferences(Array.isArray(input?.targets) ? input.targets : []);
  });

  handle("agent-setup:dismiss-first-run", () => getAgentSetupManager().dismissFirstRun());

  handle("window:minimize", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    window?.minimize();
  });

  handle("window:toggle-maximize", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    if (!window) return { isMaximized: false };
    if (window.isMaximized()) {
      window.unmaximize();
    } else {
      window.maximize();
    }
    return { isMaximized: window.isMaximized() };
  });

  handle("window:get-state", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    return { isMaximized: Boolean(window?.isMaximized()) };
  });

  handle("window:close", (event) => {
    const window = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    window?.close();
  });

  handle("project:open", async (_event, targetPath?: string) => {
    const projectDir = targetPath?.trim() || (await chooseProjectDirectory("Open Navoke project folder"));
    if (!projectDir) return { ...getConfig(), projectDialogCancelled: true };
    if (openingProject || updater.restarting) throw new Error("Navoke is busy.");
    openingProject = true;
    try { return await openProject(projectDir); }
    finally { openingProject = false; }
  });

  handle("project:rename", async (_event, input?: { projectPath?: string; name?: string }) => {
    const projectDir = input?.projectPath?.trim();
    if (!projectDir) throw new Error("Project path is required.");
    writeProjectName(projectDir, input?.name ?? "");
    return getConfig();
  });

  handle("dialog:select-files", async (_event, options?: { title?: string; filters?: Electron.FileFilter[] }) => {
    const dialogOptions: Electron.OpenDialogOptions = {
      title: options?.title ?? "Choose files",
      properties: ["openFile", "multiSelections"],
      filters: options?.filters ?? [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] },
        { name: "All files", extensions: ["*"] }
      ]
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, dialogOptions)
      : await dialog.showOpenDialog(dialogOptions);
    return result.canceled ? [] : result.filePaths;
  });

  handle("shell:open-path", async (_event, targetPath: string) => {
    return shell.openPath(targetPath);
  });

  handle("shell:open-external", async (_event, url: string) => {
    if (new URL(url).protocol !== "https:") throw new Error("Expected an HTTPS link");
    await shell.openExternal(url);
  });
}

function createAgentSetupManager(): AgentSetupManager {
  const store = settingsStore;
  if (!store) throw new Error("Application settings are not initialized.");
  const relativeSkillPath = path.join("agent-skills", "navoke");
  const skillSourceDir =
    resolveBundledResourceDir(relativeSkillPath) ??
    (app.isPackaged ? path.join(process.resourcesPath, relativeSkillPath) : path.join(process.cwd(), ".agents", "skills", "navoke"));

  return new AgentSetupManager({
    appVersion: app.getVersion(),
    executablePath: process.execPath,
    cliScriptPath: resolveCliScriptPath(),
    skillSourceDir,
    homeDir: os.homedir(),
    localAppDataDir: process.env.LOCALAPPDATA?.trim() || path.join(os.homedir(), "AppData", "Local"),
    platform: process.platform,
    preferences: {
      get: () => store.agentSetupPreferences as AgentSetupPreferences,
      set: (preferences) => store.setAgentSetupPreferences(preferences)
    }
  });
}

function resolveCliScriptPath(): string {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, "app.asar", "dist", "cli", "index.js")]
    : [
        path.join(process.cwd(), "dist", "cli", "index.js"),
        path.join(process.resourcesPath, "app.asar", "dist", "cli", "index.js")
      ];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0];
}

function resolveAppIconPath(): string | undefined {
  const relativePath = process.platform === "win32" ? APP_ICON_ICO_RELATIVE_PATH : APP_ICON_PNG_RELATIVE_PATH;
  return resolveAssetPath(relativePath) ?? resolveAssetPath(APP_ICON_PNG_RELATIVE_PATH);
}

function resolveAssetPath(relativePath: string): string | undefined {
  const candidates = [
    path.join(__dirname, "../renderer", relativePath),
    path.join(process.cwd(), "public", relativePath)
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function resolveBundledResourceDir(name: string): string | undefined {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, name)]
    : [path.join(process.cwd(), name), path.join(process.resourcesPath, name)];
  return candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isDirectory());
}

function createWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const appIconPath = resolveAppIconPath();
  const window = new BrowserWindow({
    title: "Navoke",
    show: !hiddenTestWindow,
    width: 1440,
    height: 960,
    minWidth: 1120,
    minHeight: 720,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: "#f8fafc",
    ...(appIconPath ? { icon: appIconPath } : {}),
    webPreferences: {
      // Playwright still needs animation frames and timers while the window is hidden.
      offscreen: hiddenTestWindow,
      backgroundThrottling: !hiddenTestWindow,
      preload: path.join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  mainWindow = window;
  const host = window.webContents;
  host.setWindowOpenHandler(() => ({ action: "deny" }));
  host.on("will-navigate", event => event.preventDefault());
  host.on("will-redirect", event => event.preventDefault());
  // Include media, nested model resources and EventSource without putting keys in URLs.
  host.session.webRequest.onBeforeSendHeaders({ urls: ["http://127.0.0.1/*"] }, (request, respond) => {
    const api = runtime?.apiServer;
    if (api && request.webContentsId === host.id && request.url.startsWith(api.baseUrl + "/api/") &&
        request.frame === host.mainFrame && request.resourceType !== "mainFrame") {
      request.requestHeaders["X-Navoke-Desktop-Key"] = api.desktopKey;
    }
    respond({ requestHeaders: request.requestHeaders });
  });
  updateBrowserRun = installIntegratedBrowser(window, id => {
    if (runtime?.store.getRun(id)?.status === "waiting_manual") runtime.runner.cancel(id);
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void window.loadURL(devServerUrl);
    if (!hiddenTestWindow && process.env.OPEN_DEVTOOLS === "1") {
      window.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    void window.loadFile(path.join(__dirname, "../renderer/index.html"));
  }

  window.on("closed", () => {
    if (mainWindow === window) { mainWindow = null; updateBrowserRun = undefined; }
  });

  return window;
}

function showManualWaitNotification(run: RunRecord): void {
  if (hiddenTestWindow || !Notification.isSupported()) return;
  const runLabel = run.runNumber === null ? run.name : `Run #${run.runNumber}: ${run.name}`;
  const notification = new Notification({
    title: "Navoke needs manual action",
    body: `${runLabel}\n${run.currentStep ?? "Manual action required."}`,
    ...(resolveAppIconPath() ? { icon: resolveAppIconPath() } : {})
  });
  notification.on("click", () => {
    focusExistingWindow();
  });
  notification.show();
}

function focusExistingWindow(): void {
  if (!app.isReady()) {
    void app.whenReady().then(() => focusExistingWindow());
    return;
  }

  if (!startupCanCreateWindow && (!mainWindow || mainWindow.isDestroyed())) {
    pendingWindowFocus = true;
    return;
  }

  const window = createWindow();
  if (hiddenTestWindow) return;
  if (window.isMinimized()) window.restore();
  if (!window.isVisible()) window.show();
  window.focus();
}

function reportStartupError(title: string, message: string): void {
  if (hiddenTestWindow) console.error(title, message);
  else dialog.showErrorBox(title, message);
}

function handleStartupFailure(error: unknown): void {
  if (restart?.trial) return app.exit(1);
  reportStartupError("Startup failed", error instanceof Error ? error.stack ?? error.message : String(error));
  app.quit();
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    focusExistingWindow();
  });

  app.whenReady().then(() => {
    bootstrap().catch(handleStartupFailure);
  });

  app.on("activate", () => {
    focusExistingWindow();
  });
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => updater.onQuit());

let closing = false;
app.on("before-quit", event => {
  if (!runtime && !closing) return;
  event.preventDefault();
  if (closing) return;
  closing = true;
  void closeRuntime().catch(console.error).finally(() => {
    closing = false;
    app.quit();
  });
});
