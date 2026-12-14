import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BrowserContext, Page } from "playwright";
import type { RuntimePaths } from "../runtime/types";
import { launchPersistentProfile } from "./browserHarness";
import { sleep } from "../utils/sleep";

export interface ManualTab {
  show(materials: { text: string; files: string[] }): void;
  chooseImage(): Promise<string | undefined>;
  close(): Promise<void>;
}

export interface ManualTabOptions {
  workflowId: string;
  runId: string;
  url: string;
  signal: AbortSignal;
}

export interface ManagedPageOptions {
  exclusiveIntegrated?: boolean;
  maxDownloadBytes?: number;
  backend?: "integrated" | "playwright";
  paths: RuntimePaths;
  workflowId: string;
  profileName: string;
  headless: boolean;
  url: string;
  signal?: AbortSignal;
  artifactDir?: string;
  runId?: string;
  isPaused?: () => boolean;
  hasWork?: () => boolean;
  beforeRestart?: () => Promise<void>;
  afterRestart?: (page: Page) => Promise<void>;
  onTrace?: (file: string) => Promise<void>;
}

export interface ManagedPage {
  readonly backend?: "integrated" | "playwright";
  readonly id: string;
  readonly page: Page;
  readonly headless: boolean;
  readonly paused: boolean;
  readonly closed: boolean;
  readonly profileName: string;
  readonly workflowId: string;
  readonly runId?: string;
  readonly projectDir: string;
  execute<T>(operation: (page: Page) => Promise<T>): Promise<T>;
  recoverVisible(manual: (page: Page) => Promise<void>): Promise<void>;
  close(): Promise<void>;
}

interface LeaseState {
  options: ManagedPageOptions;
  page: Page;
  handle: ManagedPage;
  closed: boolean;
  abort?: () => void;
}
interface ProfileState {
  key: string;
  options: ManagedPageOptions;
  context: BrowserContext;
  headless: boolean;
  stickyVisible: boolean;
  interactive: boolean;
  leases: Map<string, LeaseState>;
  operations: number;
  recovery?: Promise<void>;
  error?: Error;
  traceNumber: number;
}

/** One owner per persistent profile. Plugins own site rules; this owns resources. */
export class ManagedBrowserManager {
  private readonly profiles = new Map<string, ProfileState>();
  private readonly pages = new Map<string, ManagedPage>();
  private lifecycle: Promise<unknown> = Promise.resolve();

  manual?: (options: ManualTabOptions) => Promise<ManualTab>;

  async openManualTab(options: ManualTabOptions): Promise<ManualTab> {
    if (!this.manual) throw new Error("Open Navoke desktop to interact with a workflow tab.");
    return this.manual(options);
  }

  integrated?: (options: ManagedPageOptions) => Promise<ManagedPage>;

  constructor(private readonly launch = launchPersistentProfile) {}

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.lifecycle.then(operation, operation);
    this.lifecycle = next.catch(() => undefined);
    return next;
  }

  get(id: string, projectDir?: string): ManagedPage {
    const page = this.pages.get(id);
    if (!page || page.closed || (projectDir && path.resolve(projectDir) !== page.projectDir)) {
      throw new Error("Managed browser session is not available in this project.");
    }
    return page;
  }

  async acquire(options: ManagedPageOptions): Promise<ManagedPage> {
    if (!/^[\w.-]+$/.test(options.workflowId) || !/^[\w.-]+$/.test(options.profileName)) {
      throw new Error("Browser profile names must contain only letters, numbers, dot, underscore, or dash.");
    }
    // Existing API v1 plugins expose profileName but do not pass a backend.
    if (options.backend === "integrated" || (!options.backend && options.profileName === "navoke-integrated")) {
      if (!this.integrated) throw new Error("Open the Navoke desktop browser to use an integrated page.");
      const handle = await this.integrated(options);
      this.pages.set(handle.id, handle);
      const release = handle.close.bind(handle);
      const forget = () => { this.pages.delete(handle.id); };
      handle.page.once("close", forget);
      handle.close = async () => {
        forget();
        await release();
      };
      return handle;
    }
    const rawKey = path.resolve(options.paths.browserProfilesDir, `${options.workflowId}-${options.profileName}`);
    const key = process.platform === "win32" ? rawKey.toLowerCase() : rawKey;
    for (;;) {
      options.signal?.throwIfAborted();
      const result = await this.exclusive(async () => {
        let group = this.profiles.get(key);
        if (group && (group.recovery || group.headless !== options.headless || group.stickyVisible)) return undefined;
        if (!group) {
          const context = await this.launch({ ...options, channel: "chromium" });
          group = { key, options, context, headless: options.headless, stickyVisible: false, interactive: false, leases: new Map(), operations: 0, traceNumber: 0 };
          try {
            await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
            await context.tracing.startChunk();
          } catch (error) { await context.close(); throw error; }
          this.profiles.set(key, group);
        }
        if (group.error) throw group.error;
        let page: Page;
        try {
          await this.flushTrace(group);
          page = await group.context.newPage();
        } catch (error) {
          await this.closeUnused(group);
          throw error;
        }
        page.setDefaultTimeout(30_000);
        const id = randomUUID();
        const state: LeaseState = { options, page, closed: false, handle: undefined! };
        const owner = this;
        const profile = group;
        const handle: ManagedPage = {
          id,
          get page() { return state.page; },
          get headless() { return profile.headless; },
          get paused() { return profile.recovery ? profile.interactive : Boolean(options.isPaused?.()); },
          get closed() { return state.closed; },
          profileName: options.profileName,
          workflowId: options.workflowId,
          runId: options.runId,
          projectDir: path.resolve(options.paths.projectDir),
          async execute<T>(operation: (page: Page) => Promise<T>): Promise<T> {
            for (;;) {
              options.signal?.throwIfAborted();
              if (profile.recovery) { await abortable(profile.recovery, options.signal); continue; }
              if (profile.error) throw profile.error;
              if (state.closed) throw new Error("Managed browser page is closed.");
              profile.operations++;
              try { return await operation(state.page); }
              finally { profile.operations--; }
            }
          },
          async recoverVisible(manual) {
            options.signal?.throwIfAborted();
            if (state.closed) throw new Error("Managed browser page is closed.");
            if (!profile.recovery) {
              // Set the barrier synchronously, before waiting for in-flight operations.
              profile.recovery = Promise.resolve().then(() => owner.recover(profile, state, manual));
              void profile.recovery.catch(() => undefined);
            }
            await abortable(profile.recovery, options.signal);
          },
          async close() {
            if (state.closed) return;
            state.closed = true;
            options.signal?.removeEventListener("abort", state.abort!);
            owner.pages.delete(id);
            await state.page.close().catch(() => undefined);
            // Recovery may be waiting for a human. Cancellation must not wait for that human.
            if (profile.recovery) { profile.leases.delete(id); return; }
            await owner.exclusive(async () => {
              try { await owner.flushTrace(profile); }
              finally {
                profile.leases.delete(id);
                await owner.closeUnused(profile);
              }
            });
          }
        };
        state.handle = handle;
        state.abort = () => { void state.page.close().catch(() => undefined); };
        options.signal?.addEventListener("abort", state.abort, { once: true });
        group.leases.set(id, state);
        this.pages.set(id, handle);
        return handle;
      });
      if (!result) { await sleep(100, options.signal); continue; }
      try {
        options.signal?.throwIfAborted();
        if (options.url !== "about:blank") await result.execute(page => page.goto(options.url, { waitUntil: "domcontentloaded", timeout: 45_000 }));
        return result;
      } catch (error) { await result.close(); throw error; }
    }
  }

  private async flushTrace(group: ProfileState): Promise<void> {
    const participants = [...group.leases.values()].filter(lease => lease.options.artifactDir && lease.options.onTrace);
    if (!participants.length) return;
    const name = `browser-trace-${group.traceNumber++}-${randomUUID().slice(0, 8)}.zip`;
    const first = path.join(participants[0].options.artifactDir!, name);
    fs.mkdirSync(path.dirname(first), { recursive: true });
    await group.context.tracing.stopChunk({ path: first });
    await group.context.tracing.startChunk();
    for (const lease of participants) {
      const file = path.join(lease.options.artifactDir!, name);
      if (file !== first) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.copyFileSync(first, file); }
      await lease.options.onTrace!(file);
    }
  }

  private async restart(group: ProfileState, headless: boolean): Promise<void> {
    group.interactive = false;
    await this.flushTrace(group);
    const pages = await Promise.all([...group.leases.values()].filter(l => !l.closed).map(async lease => ({
      lease,
      url: lease.page.url() || lease.options.url,
      storage: await lease.page.evaluate(() => Object.fromEntries(Object.entries(sessionStorage))).catch(() => ({}))
    })));
    await group.context.close();
    group.context = await this.launch({ ...group.options, headless, channel: "chromium" });
    group.headless = headless;
    await group.context.tracing.start({ screenshots: true, snapshots: true, sources: true });
    await group.context.tracing.startChunk();
    for (const { lease, url, storage } of pages) {
      if (lease.closed) continue;
      lease.page = await group.context.newPage();
      lease.page.setDefaultTimeout(30_000);
      await lease.page.addInitScript(({ origin, values }) => {
        if (location.origin === origin) for (const [key, value] of Object.entries(values)) sessionStorage.setItem(key, value);
      }, { origin: new URL(url).origin, values: storage });
      await lease.page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
    }
  }

  private async recover(group: ProfileState, leader: LeaseState, manual: (page: Page) => Promise<void>): Promise<void> {
    try {
      while (group.operations) await sleep(50);
      const active = [...group.leases.values()].filter(l => !l.closed);
      const hasWork = active.some(l => l.options.hasWork?.());
      await Promise.all(active.map(l => l.options.beforeRestart?.()));
      if (group.headless) await this.exclusive(() => this.restart(group, false));
      group.interactive = true;
      await leader.page.bringToFront();
      await manual(leader.page);
      for (const lease of active) {
        if (!lease.closed && !lease.options.signal?.aborted) await lease.options.afterRestart?.(lease.page);
      }
      if (!hasWork && group.options.headless) await this.exclusive(() => this.restart(group, true));
      else if (hasWork) group.stickyVisible = true;
    } catch (error) {
      group.error = error instanceof Error ? error : new Error(String(error));
      throw error;
    } finally {
      group.interactive = false;
      group.recovery = undefined;
      await this.exclusive(() => this.closeUnused(group));
    }
  }

  private async closeUnused(group: ProfileState): Promise<void> {
    if (group.leases.size) return;
    await group.context.close().catch(() => undefined);
    this.profiles.delete(group.key);
  }

  async closeProject(projectDir: string): Promise<void> {
    await Promise.all([...this.pages.values()].filter(page => page.projectDir === path.resolve(projectDir)).map(page => page.close()));
  }
}

function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason ?? new Error("Cancelled"));
    signal.addEventListener("abort", stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

export const managedBrowsers = new ManagedBrowserManager();
