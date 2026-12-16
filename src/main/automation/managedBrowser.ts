import path from "node:path";
import type { RuntimePaths } from "../runtime/types";
import type { Page } from "playwright-core";

export const INTEGRATED_PROFILE = "navoke-integrated";
export const PROFILE_ERROR = "Navoke only supports its integrated browser. Omit profileName and headless to use the shared sign-in.";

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
  backend?: "integrated";
  paths: RuntimePaths;
  workflowId: string;
  profileName?: string;
  headless?: boolean;
  url: string;
  signal?: AbortSignal;
  runId?: string;
  beforeRestart?: () => Promise<void>;
  afterRestart?: (page: Page) => Promise<void>;
}

export interface ManagedPage {
  readonly backend: "integrated";
  readonly id: string;
  readonly page: Page;
  readonly headless: false;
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

export class ManagedBrowserManager {
  private readonly pages = new Map<string, ManagedPage>();

  manual?: (options: ManualTabOptions) => Promise<ManualTab>;

  async openManualTab(options: ManualTabOptions): Promise<ManualTab> {
    if (!this.manual) throw new Error("Open Navoke desktop to interact with a workflow tab.");
    return this.manual(options);
  }

  integrated?: (options: ManagedPageOptions) => Promise<ManagedPage>;

  get(id: string, projectDir?: string): ManagedPage {
    const page = this.pages.get(id);
    if (!page || page.closed || (projectDir && path.resolve(projectDir) !== page.projectDir)) {
      throw new Error("Managed browser session is not available in this project.");
    }
    return page;
  }

  async acquire(options: ManagedPageOptions): Promise<ManagedPage> {
    if (!/^[\w.-]+$/.test(options.workflowId)) throw new Error("Invalid browser workflow ID.");
    if ((options.headless && !options.backend && !options.profileName) ||
        (options.backend !== undefined && options.backend !== "integrated") ||
        (options.profileName !== undefined && options.profileName !== INTEGRATED_PROFILE)) {
      throw new Error(PROFILE_ERROR);
    }
    options.signal?.throwIfAborted();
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

  async closeProject(projectDir: string): Promise<void> {
    await Promise.all([...this.pages.values()].filter(page => page.projectDir === path.resolve(projectDir)).map(page => page.close()));
  }
}

export const managedBrowsers = new ManagedBrowserManager();
