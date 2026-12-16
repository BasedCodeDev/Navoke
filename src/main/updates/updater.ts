import fs from "node:fs";
import path from "node:path";
import { checkRelease, downloadRelease, type Release } from "./releases";
import { createDirectory, discardDirectory, managedInstall, protectData, stage, startWatchdog } from "./install";

export type UpdateState = {
  phase: "idle" | "checking" | "current" | "available" | "downloading" | "ready" |
    "staging" | "waiting" | "restarting" | "error" | "rollback";
  current: string;
  version?: string;
  notes?: string;
  percent?: number;
  message?: string;
};

interface Host {
  version: string;
  packaged: boolean;
  busy(): boolean;
  dataPaths(): string[];
  notify(state: UpdateState): void;
  quit(): void;
}

export class AppUpdater {
  state: UpdateState;
  private release?: Release;
  private directory?: string;
  private digest?: string;
  private key?: string;
  private waiting?: NodeJS.Timeout;
  private stopped = false;

  constructor(private host: Host) {
    this.state = { phase: "idle", current: host.version };
  }

  private set(phase: UpdateState["phase"], details: Partial<UpdateState> = {}) {
    this.state = { phase, current: this.host.version, version: this.release?.version, notes: this.release?.notes, ...details };
    this.host.notify(this.state);
  }

  private discard() {
    if (this.directory) void discardDirectory(this.directory).catch(console.error);
    this.directory = undefined;
    this.digest = undefined;
  }

  private fail(error: unknown) {
    this.discard();
    this.set("error", { message: error instanceof Error ? error.message : "Update failed." });
  }

  startup(rollback: boolean) {
    if (rollback) this.set("rollback", { message: "The update failed to start. Navoke restored the previous version." });
    else if (this.host.packaged && managedInstall()) void this.check();
  }

  async check() {
    if (!["idle", "current", "error", "rollback", "available"].includes(this.state.phase)) return;
    this.release = undefined;
    this.set("checking");
    try {
      if (!this.host.packaged || !managedInstall()) throw new Error("Updates require a per-user Navoke x64 installation.");
      const pem = path.join(__dirname, "public.pem");
      if (!fs.existsSync(pem)) throw new Error("This build has no update verification key. Install an official release.");
      this.key = fs.readFileSync(pem, "utf8");
      this.release = await checkRelease(this.host.version, process.platform) ?? undefined;
      this.set(this.release ? "available" : "current");
    } catch (error) {
      this.fail(error);
    }
  }

  private installer() {
    return path.join(this.directory!, process.platform === "win32" ? "navoke-stage.exe" : "installer.run");
  }

  async download() {
    if (this.state.phase !== "available" || !this.release || !this.key) return;
    this.set("downloading", { percent: 0 });
    try {
      this.directory = await createDirectory();
      this.digest = await downloadRelease(this.release, this.key, this.installer(), percent => {
        if (this.state.percent !== percent) this.set("downloading", { percent });
      });
      this.set("ready");
    } catch (error) {
      this.fail(error);
    }
  }

  async install() {
    if (this.state.phase !== "ready" || !this.directory || !this.digest || !this.release) return;
    this.set("staging");
    try {
      await stage(this.directory, this.installer(), this.digest, this.release.version);
      await this.restartWhenIdle();
    } catch (error) {
      this.fail(error);
    }
  }

  get restarting() { return this.state.phase === "restarting"; }

  private async restartWhenIdle() {
    if (this.stopped) return;
    if (this.host.busy()) {
      if (this.state.phase !== "waiting") this.set("waiting");
      this.waiting = setTimeout(() => void this.restartWhenIdle().catch(error => this.fail(error)), 1000);
      return;
    }
    protectData(this.host.dataPaths());
    // No await between observing an idle runner and closing admission to API/IPC work.
    this.set("restarting");
    await startWatchdog(this.directory!, this.release!.version);
    this.host.quit();
  }

  onQuit() {
    this.stopped = true;
    clearTimeout(this.waiting);
    if (!this.directory) return;
    if (this.restarting) fs.writeFileSync(path.join(this.directory, "commit"), "");
    else void discardDirectory(this.directory, true);
  }
}
