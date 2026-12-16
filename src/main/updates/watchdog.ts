// Copied outside app.asar and run by a private copy of Electron in Node mode.
// Keep this file independent of application code and npm dependencies.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";

async function rename(from: string, to: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      // Windows may still be releasing DLLs after the main process exits.
      if (attempt >= 60 || !["EPERM", "EACCES", "EBUSY"].includes((error as NodeJS.ErrnoException).code!)) throw error;
      await wait(250);
    }
  }
}

export async function swapAndProbe(root: string, directory: string, probe: () => Promise<void>) {
  const prior = path.join(directory, "previous");
  const next = path.join(directory, "new");
  await rename(root, prior);
  let replaced = false;
  try {
    await rename(next, root);
    replaced = true;
    await probe();
  } catch (error) {
    if (replaced) await rename(root, next);
    await rename(prior, root);
    throw error;
  }
}

function launch(executable: string, trial: boolean) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  env.NAVOKE_UPDATE_TRIAL = trial ? "1" : "0";
  env.NAVOKE_UPDATE_DIR = path.basename(__dirname);
  const args = process.argv.slice(5);
  const child = spawn(executable, args, {
    env, detached: true, cwd: path.dirname(executable), stdio: "ignore"
  });
  child.unref();
  return child;
}

async function probe(child: ChildProcess, version: string) {
  let failed = false;
  child.on("error", () => { failed = true; });
  const deadline = Date.now() + 90_000;
  const ready = path.join(__dirname, "ready");
  while (Date.now() < deadline && !failed && child.exitCode === null && child.signalCode === null) {
    if (fs.existsSync(ready) && fs.readFileSync(ready, "utf8") === `${child.pid}:${version}`) return;
    await wait(200);
  }
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    child.ref();
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill("SIGKILL");
    await exited;
  }
  throw new Error("The updated application failed its startup check.");
}

async function main() {
  const [, , executable, parent, version] = process.argv;
  const root = path.dirname(executable);
  fs.writeFileSync(path.join(__dirname, "listening"), "");
  const deadline = Date.now() + 90_000;
  while (true) {
    if (Date.now() >= deadline) return;
    try { process.kill(Number(parent), 0); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      break;
    }
    await wait(150);
  }
  if (!fs.existsSync(path.join(__dirname, "commit"))) return;
  try {
    await swapAndProbe(root, __dirname, () => probe(launch(executable, true), version));
  } catch (error) {
    if (fs.existsSync(path.join(__dirname, "previous"))) throw error; // preserve recovery files
    launch(executable, false).on("error", console.error);
    return;
  }
  if (process.platform === "win32") {
    const key = fs.readFileSync(path.join(root, ".navoke-install"), "utf8");
    spawnSync(path.join(process.env.SystemRoot!, "System32", "reg.exe"),
      ["add", "HKCU\\" + key, "/v", "DisplayVersion", "/d", version, "/f", "/reg:64"], { windowsHide: true });
  }
  fs.rmSync(path.join(__dirname, "previous"), { recursive: true, force: true, maxRetries: 5 });
}

if (require.main === module) {
  process.noAsar = true;
  main().catch(error => fs.writeFileSync(path.join(__dirname, "failure.log"), String(error)));
}
