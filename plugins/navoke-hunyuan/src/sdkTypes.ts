import type * as zod from "zod";
import type { Page } from "playwright";

export interface WorkflowContext {
  paths: { projectDir: string; browserProfilesDir: string };
  artifactDir: string;
  runId: string;
  signal: AbortSignal;
  step(message: string, progress?: number, data?: unknown): Promise<void>;
  event(type: string, message: string, data?: unknown): Promise<void>;
  updateOutput(output: unknown): Promise<void>;
  isPauseRequested(): boolean;
  pauseIfRequested(message: string, data?: unknown): Promise<void>;
  waitForManualAction(message: string, data?: unknown): Promise<void>;
  addArtifact(input: { kind: "model" | "download" | "trace" | "screenshot" | "json"; name: string; path: string; mimeType?: string | null; metadata?: unknown }): Promise<{ id: string }>;
}
export interface WorkflowField {
  name: string; label: string; type: "text" | "fileList" | "select" | "checkbox" | "json";
  required?: boolean; defaultValue?: unknown; help?: string; fileValue?: "single"; maxFiles?: number;
  fileFilters?: Array<{ name: string; extensions: string[] }>; options?: Array<{ label: string; value: string }>;
}
export interface WorkflowDefinition<TInput = unknown, TOutput = unknown> {
  manifest: {
    aliases?: string[];
    id: string; title: string; description: string; category: "hunyuan"; version: string; concurrency: number;
    requiresBrowser: boolean; targetUrl?: string; outputKinds: Array<"model" | "download" | "trace" | "screenshot" | "json">;
    uiCapabilities?: Array<"browser.profile">; inputFields: WorkflowField[];
  };
  inputSchema: zod.ZodType<TInput, zod.ZodTypeDef, unknown>;
  outputSchema: zod.ZodType<TOutput, zod.ZodTypeDef, unknown>;
  run(input: TInput, ctx: WorkflowContext): Promise<TOutput>;
}
export interface ManagedPage {
  readonly id: string; readonly page: Page; readonly headless: boolean; readonly paused: boolean; readonly closed: boolean;
  readonly runId?: string; readonly projectDir: string; readonly profileName: string; readonly workflowId: string;
  execute<T>(operation: (page: Page) => Promise<T>): Promise<T>;
  recoverVisible(manual: (page: Page) => Promise<void>): Promise<void>;
  close(): Promise<void>;
}
export interface WorkflowLab {
  attachManagedPage(page: ManagedPage): { id: string };
  detachManagedPage(id: string): void;
  managedPage(id: string): ManagedPage;
  inspect(id: string): Promise<unknown>;
  getSession(id: string): unknown;
  recordAction(id: string, message: string, data?: unknown): void;
  createSession(input: { mode: "playwright"; profileWorkflowId: string; profileName: string; targetUrl: string; headless?: boolean; signal?: AbortSignal }): Promise<{ id: string }>;
  closeSession(id: string): Promise<unknown>;
}
export interface WorkflowSdk {
  schema: { z: typeof zod.z };
  browser: {
    acquireManagedPage(input: {
      paths: WorkflowContext["paths"]; workflowId: string; profileName: string; headless: boolean; url: string;
      signal?: AbortSignal; artifactDir?: string; runId?: string; isPaused?: () => boolean; hasWork?: () => boolean;
      beforeRestart?: () => Promise<void>; afterRestart?: (page: Page) => Promise<void>; onTrace?: (file: string) => Promise<void>;
    }): Promise<ManagedPage>;
  };
  lab: { forProject(projectDir: string): WorkflowLab };
  files: { inferMimeType(path: string): string | null };
}
