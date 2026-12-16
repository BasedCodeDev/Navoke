import { execFile, spawn } from "node:child_process";
import fs, { promises as files } from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { recheck } from "./releases";

const root = path.dirname(process.execPath);
const prefix = ".navoke-update-";

export function managedInstall() {
  if (process.arch !== "x64" || !fs.existsSync(path.join(root, ".navoke-install"))) return false;
  if (process.platform === "linux") return root === path.join(os.homedir(), ".local/opt/navoke");
  return process.platform === "win32" && fs.existsSync(path.join(root, "Uninstall Navoke.exe"));
}

// Electron's patched fs treats app.asar as a directory, even during recursive removal.
export function discardDirectory(directory: string, quitting = false) {
  const native: typeof fs = require("original-fs");
  // Electron does not wait for asynchronous work in will-quit.
  if (quitting) {
    try { native.rmSync(directory, { recursive: true, force: true }); }
    catch (error) { console.error(error); }
    return Promise.resolve();
  }
  return native.promises.rm(directory, { recursive: true, force: true, maxRetries: 10 });
}

export function protectData(paths: string[]) {
  for (const candidate of paths) {
    if (!fs.existsSync(candidate)) continue;
    const relative = path.relative(root, fs.realpathSync(candidate));
    if (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep)) {
      throw new Error("Move projects and user data outside the Navoke installation before updating.");
    }
  }
}

export function createDirectory() {
  return files.mkdtemp(path.join(path.dirname(root), prefix));
}

export async function stage(directory: string, file: string, digest: string, version: string) {
  await recheck(file, digest);
  const windows = process.platform === "win32";
  await promisify(execFile)(windows ? file : "/bin/bash", windows ? ["/S"] : [file, "--navoke-stage"],
    { cwd: directory, windowsHide: true, timeout: 600_000 });
  const next = path.join(directory, "new");
  for (const name of [".navoke-install", path.basename(process.execPath),
    ...(windows ? ["Uninstall Navoke.exe"] : [])]) await files.access(path.join(next, name));
  // Electron reads the staged asar directly. Catch wrong versions before leaving the live app.
  const manifest = JSON.parse(await files.readFile(path.join(next, "resources/app.asar/package.json"), "utf8"));
  if (manifest.name !== "navoke" || manifest.version !== version) throw new Error("Unexpected staged application version.");

  // On Windows the helper must not hold any open files under the installation.
  for (const item of await files.readdir(root, { withFileTypes: true })) {
    if (!item.isFile() || (item.name !== path.basename(process.execPath) &&
        !/\.(dll|so|bin|dat|pak)$/.test(item.name))) continue;
    await files.copyFile(path.join(root, item.name), path.join(directory, item.name), fs.constants.COPYFILE_FICLONE);
  }
  await files.writeFile(path.join(directory, "watchdog.js"), await files.readFile(path.join(__dirname, "watchdog.js")));
}

export async function startWatchdog(directory: string, version: string) {
  const args = ["watchdog.js", process.execPath, String(process.pid), version];
  if (process.argv.includes("--no-workflow-plugins")) args.push("--no-workflow-plugins");
  const child = spawn(path.join(directory, path.basename(process.execPath)), args, {
    cwd: directory, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    detached: true, windowsHide: true, stdio: "ignore"
  });
  let failed = false;
  child.on("error", () => { failed = true; });
  child.unref();
  for (let i = 0; i < 100 && !failed && child.exitCode === null; i++) {
    if (fs.existsSync(path.join(directory, "listening"))) return;
    await wait(100);
  }
  child.kill();
  throw new Error("Could not start the update recovery process.");
}

// Consume restart metadata only once. Never pass it to plugins or another restart.
export function restartInfo() {
  const name = process.env.NAVOKE_UPDATE_DIR;
  const trial = process.env.NAVOKE_UPDATE_TRIAL === "1";
  delete process.env.NAVOKE_UPDATE_DIR;
  delete process.env.NAVOKE_UPDATE_TRIAL;
  if (!name || !/^\.navoke-update-[A-Za-z0-9]{6}$/.test(name)) return;
  const directory = path.join(path.dirname(root), name);
  if (!fs.existsSync(path.join(directory, "commit"))) return;
  return {
    trial,
    ready(version: string) {
      if (trial) fs.writeFileSync(path.join(directory, "ready"), `${process.pid}:${version}`);
      // The watchdog removes the backup itself. Never remove a pending backup.
      const cleanup = setInterval(() => {
        if (fs.existsSync(path.join(directory, "previous"))) return;
        clearInterval(cleanup);
        void discardDirectory(directory).catch(console.error);
      }, 2000);
      cleanup.unref();
      setTimeout(() => clearInterval(cleanup), 120_000).unref();
    }
  };
}
