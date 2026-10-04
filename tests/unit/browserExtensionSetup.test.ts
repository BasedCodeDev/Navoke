import { describe, expect, it } from "vitest";
import { browserExtensionConnection, browserExtensionFirstRunAction } from "../../src/renderer/lib/browserExtensionSetup";
import type { SystemInfo } from "../../src/renderer/lib/api";

const setup: NavokeBrowserExtensionSetupStatus = {
  firstRunSeen: false,
  directory: "C:\\Program Files\\Navoke\\resources\\extension",
  bundledVersion: "0.1.10"
};

function system(controllers: SystemInfo["extension"]["connectedControllers"]): SystemInfo {
  return { extension: { connectedControllers: controllers } } as SystemInfo;
}

function controller(version: string, compatible: boolean): SystemInfo["extension"]["connectedControllers"][number] {
  return {
    id: "controller-1",
    status: compatible ? "connected" : "incompatible",
    protocolVersion: compatible ? 7 : 6,
    extensionVersion: version,
    compatible,
    lastSeenAt: "2026-10-04T00:00:00.000Z"
  };
}

describe("browser extension setup connection", () => {
  it("distinguishes a reporting current controller from absence and incompatibility", () => {
    expect(browserExtensionConnection(setup, system([controller("0.1.10", true)]), "http://127.0.0.1:39201")).toBe("connected");
    expect(browserExtensionConnection(setup, system([]), "http://127.0.0.1:39201")).toBe("not-detected");
    expect(browserExtensionConnection(setup, system([controller("0.1.10", false)]), "http://127.0.0.1:39201")).toBe("incompatible");
    expect(browserExtensionConnection(setup, system([controller("0.1.9", true)]), "http://127.0.0.1:39201")).toBe("different-version");
  });

  it("reports missing files and a non-default API port before claiming a connection", () => {
    expect(browserExtensionConnection({ ...setup, directory: null }, system([]), "http://127.0.0.1:39201")).toBe("unavailable");
    expect(browserExtensionConnection(setup, system([controller("0.1.10", true)]), "http://127.0.0.1:41700")).toBe("port-mismatch");
    expect(browserExtensionConnection(setup, undefined, "http://127.0.0.1:41700")).toBe("port-mismatch");
    expect(browserExtensionConnection(setup, undefined, "http://127.0.0.1:39201")).toBe("checking");
  });
});

describe("browser extension first-run prompt", () => {
  const ready = {
    hasProject: true,
    graceElapsed: true,
    promptHandled: false,
    firstRunSeen: false,
    agentSetupComplete: true,
    connection: "not-detected" as const
  };

  it("waits until a project, connection grace period, and agent setup are complete", () => {
    expect(browserExtensionFirstRunAction({ ...ready, hasProject: false })).toBe("wait");
    expect(browserExtensionFirstRunAction({ ...ready, graceElapsed: false })).toBe("wait");
    expect(browserExtensionFirstRunAction({ ...ready, agentSetupComplete: false })).toBe("wait");
    expect(browserExtensionFirstRunAction({ ...ready, connection: "checking" })).toBe("wait");
  });

  it("skips a current controller and prompts once for a missing one", () => {
    expect(browserExtensionFirstRunAction({ ...ready, connection: "connected" })).toBe("mark-seen");
    expect(browserExtensionFirstRunAction(ready)).toBe("open");
    expect(browserExtensionFirstRunAction({ ...ready, firstRunSeen: true })).toBe("wait");
    expect(browserExtensionFirstRunAction({ ...ready, promptHandled: true })).toBe("wait");
  });
});
