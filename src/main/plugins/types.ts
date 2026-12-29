import { z } from "zod";
import type { WorkflowPluginCapability } from "../runtime/types";

export const WORKFLOW_PLUGIN_API_VERSION = "2";

// API 2 requires the integrated desktop SDK. Keep accepting compatible API 1 plugins.
export function supportsPluginApi(version: string): boolean {
  return version === "1" || version === WORKFLOW_PLUGIN_API_VERSION;
}

export const PLUGIN_MANIFEST_FILE = "plugin.json";

const pluginIdSchema = z.string().min(1).regex(/^[a-zA-Z0-9][\w.-]*$/, "Use letters, numbers, dots, dashes, or underscores.");
const pluginVersionSchema = z.string().min(1).regex(/^[0-9A-Za-z][0-9A-Za-z.+-]*$/, "Use a stable package version.");
const relativeEntrypointSchema = z.string().min(1).refine((value) => !value.startsWith("/") && !/^[a-zA-Z]:[\\/]/.test(value), {
  message: "Entrypoint must be a relative path."
});

export const RETIRED_BROWSER_MESSAGE =
  "This plugin requires the retired Chrome extension. Install an updated plugin supporting Navoke’s integrated browser.";

export const workflowPluginCapabilitySchema = z.enum(["filesystem.artifacts", "browser"], {
  errorMap: (_issue, ctx) => ({
    message: ctx.data === "extension.browser" ? RETIRED_BROWSER_MESSAGE : ctx.defaultError
  })
});

export const pluginManifestSchema = z.object({
  id: pluginIdSchema,
  name: z.string().min(1),
  version: pluginVersionSchema,
  pluginApiVersion: z.string().min(1),
  entrypoint: relativeEntrypointSchema,
  workflows: z.array(pluginIdSchema).min(1),
  agentInstructions: z.record(pluginIdSchema, z.string().regex(/\.md$/i, "Expected a Markdown file.")).optional(),
  capabilities: z.array(workflowPluginCapabilitySchema).default([])
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export function parsePluginManifest(raw: unknown): PluginManifest {
  const parsed = pluginManifestSchema.safeParse(raw);
  if (parsed.success) {
    for (const id of Object.keys(parsed.data.agentInstructions ?? {})) {
      if (!parsed.data.workflows.includes(id)) throw new Error(`Undeclared workflow in agentInstructions: ${id}`);
    }
    return parsed.data;
  }
  if (parsed.error.issues.some(issue => issue.message === RETIRED_BROWSER_MESSAGE)) {
    throw new Error(RETIRED_BROWSER_MESSAGE);
  }
  throw parsed.error;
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

export interface PluginInstallResult {
  plugin: InstalledPluginRecord;
}
