import type { SystemInfo } from "./api";

export type BrowserExtensionConnection =
  | "checking"
  | "unavailable"
  | "port-mismatch"
  | "connected"
  | "different-version"
  | "incompatible"
  | "not-detected";

export function browserExtensionFirstRunAction(input: {
  hasProject: boolean;
  graceElapsed: boolean;
  promptHandled: boolean;
  firstRunSeen: boolean | undefined;
  agentSetupComplete: boolean;
  connection: BrowserExtensionConnection;
}): "wait" | "mark-seen" | "open" {
  if (!input.hasProject || !input.graceElapsed || input.promptHandled || input.firstRunSeen !== false || !input.agentSetupComplete || input.connection === "checking") {
    return "wait";
  }
  return input.connection === "connected" ? "mark-seen" : "open";
}

export function browserExtensionConnection(
  setup: NavokeBrowserExtensionSetupStatus | undefined,
  system: SystemInfo | undefined,
  apiBaseUrl: string
): BrowserExtensionConnection {
  if (!setup) return "checking";
  if (!setup.directory || !setup.bundledVersion || setup.error) return "unavailable";
  if (!apiBaseUrl) return "checking";
  if (new URL(apiBaseUrl).port !== "39201") return "port-mismatch";
  if (!system) return "checking";

  const controllers = system.extension.connectedControllers;
  if (controllers.some((controller) => controller.compatible && controller.extensionVersion === setup.bundledVersion)) {
    return "connected";
  }
  if (controllers.some((controller) => controller.compatible)) return "different-version";
  if (controllers.length > 0) return "incompatible";
  return "not-detected";
}
