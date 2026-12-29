# Navoke Agent Guide

This repo is a local Electron app for browser-based automation workflows. New automations should be code-first TypeScript workflow modules that expose a typed manifest, typed input/output schemas, and a single `run()` function.

## Architecture

- Electron main owns the local API, storage, workflow runner, and integrated Chromium.
- React renderer displays workflow forms, run progress, events, and artifacts.
- Workflows live in `src/main/workflows`.
- Shared workflow contracts live in `src/main/runtime/types.ts`.
- Artifacts are files on disk registered through `ctx.addArtifact()`.

## Choosing a plugin owner

Before creating or extending a plugin, apply the inventory and ownership steps in `.agents/skills/navoke/SKILL.md`. Reuse the provider for related operations, typed inputs for variants and project presets for repeated values. Use Workflow Lab for temporary diagnostics. Keep recovery checks with the original workflow. Explain any new package boundary and verify the catalog before and after installation. The built-in workflow instructions below apply to app-owned code.

## Adding a Workflow

1. Create `src/main/workflows/<name>Workflow.ts`.
2. Define a Zod `inputSchema` and `outputSchema`.
3. Export a `WorkflowDefinition<TInput, TOutput>`.
4. Register it in `src/main/workflows/index.ts`.
5. Update renderer form routing in `src/renderer/App.tsx` only if the workflow needs fields not already covered by the generic form.
6. Add or update unit tests in `tests/unit/workflowRegistry.test.ts` and add focused tests for reusable helpers.

Minimum workflow shape:

```ts
import { z } from "zod";
import type { WorkflowDefinition } from "../runtime/types";

const inputSchema = z.object({
  images: z.array(z.string()).min(1),
  prompt: z.string().min(1)
});

const outputSchema = z.object({
  artifactIds: z.array(z.string()),
  summary: z.string()
});

export const exampleWorkflow: WorkflowDefinition<
  z.infer<typeof inputSchema>,
  z.infer<typeof outputSchema>
> = {
  manifest: {
    id: "provider.example",
    title: "Provider Example",
    description: "Short user-facing description.",
    category: "utility",
    version: "0.1.0",
    concurrency: 1,
    requiresBrowser: false,
    outputKinds: ["image", "json"],
    inputFields: [
      { name: "images", label: "Input images", type: "fileList", required: true },
      { name: "prompt", label: "Prompt", type: "textarea", required: true }
    ]
  },
  inputSchema,
  outputSchema,
  async run(input, ctx) {
    await ctx.step("Starting", 5);
    await ctx.event("provider.example", "Useful event message");
    return { artifactIds: [], summary: "Done." };
  }
};
```

## Workflow Contract

- Keep manifest IDs stable and namespaced, for example `provider.example`.
- `manifest.title` is shown in the workflow dropdown.
- `manifest.concurrency` limits concurrent runs of that workflow.
- `inputSchema` is the source of truth for runtime validation.
- `outputSchema` must match the object returned by `run()`.
- Always check `ctx.signal` indirectly by passing it to long waits where possible.
- Use `ctx.step(message, progress, data)` for user-visible progress.
- Use `ctx.event(type, message, data)` for diagnostics and detailed automation milestones.
- Use `ctx.waitForManualAction(message, data)` for login, verification, CAPTCHA, account checks, or any step requiring the user.

## Artifacts

- Write workflow outputs under `getRunArtifactDir(ctx.paths, ctx.runId)`.
- Register every output the UI should show with `ctx.addArtifact()`.
- Use existing helpers in `src/main/utils/files.ts` for MIME detection, JSON writing, safe names, and copying files.
- Prefer artifact kinds already supported by the UI: `image`, `model`, `download`, `trace`, `screenshot`, `log`, `json`.
- Return `artifactIds` in the workflow output for traceability.

## Integrated Chromium

Use integrated Chromium for all browser plugins. Use `sdk.browser.acquireManagedPage` with the integrated backend, run ID and abort signal for permitted automation. Attach to Workflow Lab for inspection. Close owned pages and detach in a finally block. Plugins own all service URLs, selectors, waits and submission checkpoints.

Use `sdk.browser.openManualTab` for user-driven steps and `sdk.browser.evaluateLocalPage` for isolated local rendering. Use direct file input and expected download events, validate files and register artifacts. See [browser plugin guidance](Docs/chromium-plugins.md).

## Browser automation

Use Playwright Core through the managed tab supplied by the SDK. Navoke uses Electron’s shared browser session. Omit standalone profile and headless inputs. Use the workflow’s own tab for inspection and the integrated browser for manual sign-in.

- Capture screenshots before throwing configuration errors.
- Prefer locators, visible text, download events, DOM state, and bounded polling over fixed sleeps.
- Do not bypass human verification, CAPTCHA, bot checks, or site access controls. Pause the workflow and ask the user to complete them.

## Workflow Lab

Detailed Workflow Lab guidance lives in `.agents/skills/workflow-lab/SKILL.md`. Use that skill when inspecting pages, calibrating selectors, debugging integrated tab states, adding Lab actions, adding Lab wait conditions, or turning Lab observations into workflow code.

For browser plugin workflows, pair Workflow Lab with the Navoke CLI skill. Run the installed plugin with real inputs, capture exact failures and trace artifacts through `navoke`, inspect the page state with Workflow Lab or trace snapshots, patch the plugin and tests, reload the installed plugin copy, and rerun until the intended artifact is produced. The durable loop is documented in `Docs/workflow-lab-navoke-cli-plugin-calibration.md`.

## Renderer Form Wiring

The current generic form supports:

- `images`
- `referenceImages`
- `subjectImages`
- `prompt`
- `masterPrompt`
- `masterPromptSuffix`
- `subjectInstruction`
- `modelName`
- `pauseForManualLogin`
- `selectors` JSON

If a new workflow can fit those fields, add its ID to the routing helpers in `src/renderer/App.tsx`. If it needs new fields, add the UI state, payload construction, and display rules there. Keep workflow-specific UI branching explicit by workflow ID.

## Tests And Verification

Run these before handing off changes:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npx.cmd playwright test integrated-browser --workers=1
```

When adding a workflow:

- Add registry coverage for the new workflow ID.
- Add schema validation tests for required inputs.
- Add helper tests for parsing, artifact naming, or bridge logic when behavior is non-trivial.
- For browser workflows, test reusable wait/parsing logic with local mocked HTML when possible.

## Safety And Scope

- This is a local-only tool; prefer SQLite/local filesystem over server infrastructure.
- Keep workflow changes scoped. Do not refactor unrelated workflows while adding a new one.
- Respect target sites' terms, rate limits, and account checks.
- If a workflow is blocked by login or verification, make it a manual workflow state rather than a bypass.
