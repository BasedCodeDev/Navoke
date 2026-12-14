import { evaluateLocalPage } from "../automation/localPage";
import {
  launchPersistentProfile,
  saveScreenshot,
  startTrace,
  stopTrace,
  timeoutMinutes
} from "../automation/browserHarness";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { z } from "zod";
import { WorkflowConfigurationError } from "../runtime/errors";
import {
  ensureRunDataDirs,
  getRunArtifactDir,
  getRunInputDir,
  getRunOutputArtifactDir
} from "../runtime/paths";
import { copyFileToDir, extractZip, fileSize, inferMimeType, safeBaseName, writeJson } from "../utils/files";
import { sleep } from "../utils/sleep";
import { managedBrowsers } from "../automation/managedBrowser";
import { workflowLabForProject } from "../lab/workflowLab";

const workflowSdkRequire = createRequire(__filename);

export type {
  ArtifactKind,
  ArtifactRecord,
  PublicWorkflow,
  RunRecord,
  RunStatus,
  RuntimeEvent,
  RuntimePaths,
  WorkflowContext,
  WorkflowDefinition,
  WorkflowInputField,
  WorkflowManifest,
  WorkflowPluginCapability,
  WorkflowPluginMetadata,
  WorkflowRegistration,
  WorkflowRegistry
} from "../runtime/types";

export type { InstalledPluginRecord, PluginManifest, PluginInstallResult } from "../plugins/types";


export interface WorkflowSdk {
  schema: {
    z: typeof z;
  };
  files: {
    safeBaseName: typeof safeBaseName;
    fileSize: typeof fileSize;
    copyFileToDir: typeof copyFileToDir;
    writeJson: typeof writeJson;
    inferMimeType: typeof inferMimeType;
    extractZip: typeof extractZip;
  };
  artifacts: {
    ensureRunDataDirs: typeof ensureRunDataDirs;
    getRunArtifactDir: typeof getRunArtifactDir;
    getRunInputDir: typeof getRunInputDir;
    getRunOutputArtifactDir: typeof getRunOutputArtifactDir;
  };
  browser: {
    openManualTab: typeof managedBrowsers.openManualTab;
    evaluateLocalPage: typeof evaluateLocalPage;
    supportsIntegratedTabs: true;
    acquireManagedPage: typeof managedBrowsers.acquire;
    getManagedPage: typeof managedBrowsers.get;
    launchPersistentProfile: typeof launchPersistentProfile;
    saveScreenshot: typeof saveScreenshot;
    startTrace: typeof startTrace;
    stopTrace: typeof stopTrace;
    timeoutMinutes: typeof timeoutMinutes;
  };
  lab: { forProject: typeof workflowLabForProject };
  packages: {
    resolvePackageRoot(packageName: string): string;
  };
  errors: {
    WorkflowConfigurationError: typeof WorkflowConfigurationError;
  };
  sleep: typeof sleep;
}

export function createWorkflowSdk(): WorkflowSdk {
  return {
    schema: {
      z
    },
    files: {
      safeBaseName,
      fileSize,
      copyFileToDir,
      writeJson,
      inferMimeType,
      extractZip
    },
    artifacts: {
      ensureRunDataDirs,
      getRunArtifactDir,
      getRunInputDir,
      getRunOutputArtifactDir
    },
    browser: {
      launchPersistentProfile,
      openManualTab: input => managedBrowsers.openManualTab(input),
      evaluateLocalPage,
      supportsIntegratedTabs: true,
      acquireManagedPage: (input) => managedBrowsers.acquire(input),
      getManagedPage: (id, projectDir) => managedBrowsers.get(id, projectDir),
      saveScreenshot,
      startTrace,
      stopTrace,
      timeoutMinutes
    },
    lab: { forProject: workflowLabForProject },
    packages: {
      resolvePackageRoot
    },
    errors: {
      WorkflowConfigurationError
    },
    sleep
  };
}

function resolvePackageRoot(packageName: string): string {
  if (!/^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(packageName)) {
    throw new Error(`Invalid package name: ${packageName}`);
  }

  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    const bundledPackageRoot = path.join(resourcesPath, "packages", ...packageName.split("/"));
    if (fs.existsSync(path.join(bundledPackageRoot, "package.json"))) return bundledPackageRoot;
  }

  const entrypoint = workflowSdkRequire.resolve(packageName);
  let current = path.dirname(entrypoint);
  for (;;) {
    if (fs.existsSync(path.join(current, "package.json"))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.dirname(entrypoint);
    current = parent;
  }
}
