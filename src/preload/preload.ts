import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("navoke", {
  browserCommand: (command: unknown) => ipcRenderer.invoke("browser:command", command),
  onShowBrowser: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("browser:show", listener);
    return () => { ipcRenderer.removeListener("browser:show", listener); };
  },
  onBrowserState: (callback: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
    ipcRenderer.on("browser:state", listener);
    return () => { ipcRenderer.removeListener("browser:state", listener); };
  },
  ready: () => ipcRenderer.invoke("app:ready"),
  updates: {
    status: () => ipcRenderer.invoke("updates:status"),
    check: () => ipcRenderer.invoke("updates:check"),
    download: () => ipcRenderer.invoke("updates:download"),
    install: () => ipcRenderer.invoke("updates:install"),
    subscribe(callback: (state: unknown) => void) {
      const listener = (_event: Electron.IpcRendererEvent, state: unknown) => callback(state);
      ipcRenderer.on("updates:state", listener);
      return () => { ipcRenderer.removeListener("updates:state", listener); };
    }
  },
  getConfig: () => ipcRenderer.invoke("app:get-config"),
  getAgentSetupStatus: () => ipcRenderer.invoke("agent-setup:get-status"),
  installAgentSetup: (targets: Array<"codex" | "claude">) => ipcRenderer.invoke("agent-setup:install", { targets }),
  saveAgentSetupPreferences: (targets: Array<"codex" | "claude">) =>
    ipcRenderer.invoke("agent-setup:save-preferences", { targets }),
  dismissFirstRunAgentSetup: () => ipcRenderer.invoke("agent-setup:dismiss-first-run"),
  openProject: (path?: string) => ipcRenderer.invoke("project:open", path),
  renameProject: (projectPath: string, name: string) => ipcRenderer.invoke("project:rename", { projectPath, name }),
  selectFiles: (options?: { title?: string; filters?: Array<{ name: string; extensions: string[] }> }) =>
    ipcRenderer.invoke("dialog:select-files", options),
  openPath: (path: string) => ipcRenderer.invoke("shell:open-path", path),
  openExternal: (url: string) => ipcRenderer.invoke("shell:open-external", url),
  windowControls: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggle-maximize"),
    getState: () => ipcRenderer.invoke("window:get-state"),
    close: () => ipcRenderer.invoke("window:close")
  }
});
