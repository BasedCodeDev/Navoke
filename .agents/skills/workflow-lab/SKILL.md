---
name: workflow-lab
description: Use for Workflow Lab page inspection, integrated Chromium calibration, session recovery and testing.
---

# Workflow Lab

Workflow Lab is the repo's interactive harness for learning a target site's DOM, testing selectors, and proving wait logic before changing a workflow. Use it when a browser workflow fails because the page state, selector, upload behavior, generation state, or output detection is unclear.

## Keep calibration inside the owning plugin

Use the Navoke skill's plugin inventory before adding a workflow. Identify the existing provider and action, including aliases and alternate project names. Search its helpers and fixtures for the page or phase. Use the owning run's Lab session for layout checks, form labels, review dialogs and confirmation categories. Save a sanitized regression fixture and patch the provider's shared helper. Keep temporary probes out of the installed catalog.

If a check must be reusable, expose one read-only diagnostic workflow with a typed choice of checks in that provider. Keep project target restrictions and manual gates. A failed submission needs reconciliation against history and a verified checkpoint before retry. Never clone a plugin to resume a particular run. After calibration compare installed IDs and aliases with the starting inventory and remove only task-owned temporary fixtures that are no longer needed.

## Key Files

- `src/main/lab/workflowLab.ts` owns browser sessions and Lab operations.
- `src/main/lab/waitConditions.ts`: first-class wait condition types and shared predicate evaluation.
- `src/main/lab/pageInspection.ts`: DOM sanitization, interactive element modeling, selector candidate generation.
- `src/main/api/server.ts` exposes the local Lab API.
- `src/renderer/App.tsx`: Workflow Lab UI.
- `src/renderer/lib/api.ts`: renderer-side Lab types and API helpers.
- `tests/unit/workflowLab*.test.ts`: Integrated tab ownership and compatibility coverage.

## Integrated session

- Use `integrated` mode. Supply the public HTTPS target URL. The visible Lab tab shares the Navoke browser session. Sign in manually. Pause an owning workflow before changing its page.

## Investigation Loop

1. Start or select a Lab session for the target page.
2. Use Inspect to capture body text, interactive elements, image fingerprints, and selector candidates.
3. Probe one action at a time: click, fill, submit, or attach-file.
4. Use wait probes to model real transitions instead of adding fixed sleeps.
5. Capture before, during, and after states for long-running operations.
6. Translate proven selectors and wait predicates into plugin workflow/controller code.
7. Add unit coverage for the reusable wait/action logic before handing off.

## Pairing With Navoke CLI

Workflow Lab learns the page; the Navoke CLI proves the installed workflow. Use both for browser plugin calibration:

1. Run the workflow through `navoke --project <project-dir> run ...` with real input files.
2. Watch progress until the run completes or fails.
3. On failure, use `navoke --project <project-dir> get <runId>` to capture the exact step, error, screenshot artifacts, trace artifact, and selector key involved.
4. Use Workflow Lab against the live target page when it is still open. Use the workflow’s own tab when login or generated page state matters.
5. If the workflow closed the browser, inspect the Playwright trace snapshots from the failed run and reproduce the relevant state in Lab when possible.
6. Patch the workflow defaults/helpers and renderer preset, add focused tests, rebuild, reload the installed plugin, and rerun with Navoke CLI only after checking prior submissions and authorization.

This loop should continue until a real run produces the intended artifact. A selector is not considered calibrated just because it matches once in isolation; it must work in the workflow phase where the automation uses it.

## Trace-Backed Calibration

When a run fails after the browser closes, use the trace as the page-state source of truth:

- Look at the snapshot immediately before the failed action.
- Find the actual visible, enabled, user-clickable element or its clickable ancestor.
- Compare similar controls; one part of the site may use `t-select` options while another uses `t-dropdown` items.
- Prefer selectors scoped by nearby headings, panels, or workflow phase containers.
- Avoid hidden duplicate text and inner spans unless the helper intentionally walks to a clickable ancestor.
- Capture the learned selector shape in tests and documentation.

Good failures include diagnostics: selector key, selector text, candidate count, visible count, enabled count, ancestor candidates, and a calibration screenshot when possible.

## Browser Plugin Calibration Patterns

- Use the shared integrated session and confirm the active account before submission.
- Detect an already logged-in state and continue automatically, but pause for real account checks.
- For uploads, use Lab `attach-file` with the same input slots and file types as the workflow.
- For action buttons, handle disabled-but-visible controls explicitly.
- For generated phases, verify the click entered a running state before accepting a ready state. Some ready controls are visible before the action has been started.
- For downloads, inspect the export dropdown/menu in the final page state and wrap the final click with a Playwright download event.

## Wait Conditions

Supported wait kinds:

- `element`: visible, hidden, enabled, disabled.
- `text`: present or absent in visible body text.
- `image-count`: new image fingerprints compared with a previous baseline.
- `url`: URL matching for navigation checkpoints.
- `document-ready`: page readiness based on `document.readyState`.
- `network-idle`: coarse page readiness only; avoid using it as proof of generation completion.

Prefer semantic wait conditions over sleeps. A bounded poll with diagnostics is acceptable; an unbounded wait is not.

## File Attachment

Attach files directly with the page locator’s setInputFiles method.

## Site-Specific Plugin Controllers

Use Workflow Lab to validate target-site states before changing a plugin controller:

- logged-out and authenticated states
- upload controls and post-upload processing
- submit/generate controls
- running and ready states
- output extraction and download controls

Keep site-specific URLs, selectors, readiness rules and output handling within plugins. Only automate permitted interactions. ChatGPT manual tabs use user-selected images and do not expose conversation content to Lab.

Never add logic intended to bypass human verification, CAPTCHA, account checks, or site access controls. Treat those as manual states.

## Adding Lab Capabilities

When adding a new action or wait condition:

1. Update shared renderer/main types in `src/renderer/lib/api.ts` and `src/main/lab/waitConditions.ts`.
2. Implement Playwright behavior in `src/main/lab/workflowLab.ts` when applicable.
3. Exercise the operation against a local fixture in integrated Chromium.
4. Wire the UI in `src/renderer/App.tsx`.
5. Update the local Lab API if necessary.
6. Add tests for inspection, actions and wait predicates.

## Verification

Run the relevant subset, and run all of these before handing off Lab behavior changes:

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
npx.cmd playwright test integrated-browser --workers=1
```

If `npm.cmd test` or `npm.cmd run build` fails with `spawn EPERM` under sandboxing, rerun the same command with escalation so Vitest/Vite/esbuild can spawn their helper process.
