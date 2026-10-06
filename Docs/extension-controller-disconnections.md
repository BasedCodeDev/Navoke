# Controller disconnections investigation — 2026-10-05

## Evidence and scope

Read-only CLI inspection targeted the already-running Navoke 0.1.6 API at
127.0.0.1:39201. Its project was Not Monsters Art/Pipeline, extension 0.1.10,
protocol 7. Recovery was active; no runs, tabs, assets, installed extensions,
or installed app files were changed. Existing Hunyuan/package edits in this
checkout predate this investigation and were preserved.

- ShopfrontDisplay run 839 (`87fee5b0-b097-4d90-85a9-22b98055e03e`): last
  controller poll was 2026-10-04 13:00:53.921 UTC. Close-tab completed at
  13:00:54.016. The next open-window was queued at 13:01:19.264, remained
  **pending**, and timed out after 90 seconds. This is controller transport/
  scheduling failure before any Hunyuan generation, not a Hunyuan selector.
- CubbyShelves (`d8f5a85f-3569-4634-a08f-1461288519fe`): geometry started at
  12:46:19 UTC and retopology at 12:48:18. Three missing-client reconnect
  prompts followed at 12:48:56, 12:50:02 and 12:51:01. The run finally timed
  out waiting for retopology start. These show client availability loss, but
  do not prove which browser/network event initially caused it.
- Town Well (`02fd2e78-9f0e-48c2-9d21-46653e17dc78`) connected, then timed
  out on a page command. Later fresh-window runs completed. Historical logs
  do not contain Chrome worker termination or network traces sufficient to
  assign every failure to one trigger.

## Reproducible defects and repair

1. `tickController` held a single lock across heartbeat, command polling,
   browser operations and completion acknowledgement. Page heartbeats await
   that same tick. A stalled fetch/body or slow browser operation therefore
   stopped both controller and page heartbeats; reload cleared the lock.
   Heartbeats now finish independently, while a separate command lock prevents
   duplicate execution. Local API requests (including relay/body reads) abort
   after 10 seconds, releasing stalled transport locks for the next poll.
2. A one-minute wake alarm exceeded the bridge's 30-second controller TTL.
   A sleeping MV3 worker could be reported disconnected between wakes.
   The alarm is now 30 seconds, and the controller TTL is 90 seconds for wake
   jitter and compatibility with older extensions. Page TTL remains 30 seconds;
   stale pages are not kept artificially connected.
3. Alarm creation on every worker load reset its deadline. Startup now checks
   the existing alarm and preserves its schedule, recreating only a missing
   or old-period alarm. A rejected controller-ID storage read can also retry.

Chrome documents worker suspension and the Chrome 120 minimum for 30-second
alarms in its [service worker lifecycle guide](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle).
Extension 0.1.11 declares Chrome 120 minimum; protocol remains 7 because the
wire contract is unchanged. Browser side effects are not automatically replayed
after uncertain failures. A genuinely hung Chrome operation can still require
manual intervention, but no longer blocks heartbeat reporting.

## Validation

- `npm.cmd run typecheck`: passed.
- `npm.cmd test`: 306 tests passed across 41 files. Added eight regressions for
  stalled response headers/body, relay timeout, command-poll recovery, long
  browser operations without duplicate execution, alarm schedule preservation/
  migration, and controller expiry across wake intervals.
- `npm.cmd run build`: passed; existing bundle-size and Browserslist age warnings.
- `node --check` for content.js, popup.js and background.js: passed.
- `node tests/browser/extensionControllerSmoke.cjs`: passed using a temporary
  extension/profile and mock API on a random port. A real headless Chromium
  controller survived 70 seconds without HTTP tabs or a worker debugger,
  recovered after a 12-second server stall, and opened, connected and closed
  a fixture tab without reload. Temporary files/profile were removed.
- `git diff --check`: passed. Sandbox build-output write restrictions required
  rerunning test/build outside the sandbox; both reruns succeeded.

## Initial deployment checkpoint (superseded 2026-10-06)

No commit, package install or live extension reload was performed. After approval
and once asset recovery is idle, package/install the app containing the bridge
TTL change, update the unpacked extension directory actually loaded by Chrome,
reload it once, and refresh idle workflow tabs to replace old content contexts.
Verify extension **0.1.11**, protocol **7**, and a connected controller. Then
validate a real Hunyuan geometry/retopology run and an idle-to-new-window run.
The isolated tests validate the repaired failure modes; they are not a claim
that a complete Hunyuan generation has run on the undeployed fix.

## Follow-up: invalidated page contexts — 2026-10-06

Corn sack reference run 867 paused before opening ChatGPT. Live status showed a
controller still polling, while older 0.1.11 tab scripts reported `Extension
context invalidated.` and were still listed as compatible. An invalidated
content script could fall back to direct API polling, keeping a stale page
client alive. The existing controller only injected into newly opened or
updated tabs, so a reload did not repair an already open tab.

Extension 0.1.12 now reinjects into existing HTTP tabs on install/update and
Chrome startup. A script whose extension context is invalidated stops polling.
Each script instance identifies its context, and the bridge rejects invalidated
clients and prevents an old context from replacing a healthy new one. Routed
workflows wait up to 20 seconds for a fresh controller before requiring a
manual action. An explicitly requested browser controller/profile is honored
without routing through a different connected controller. No uncertain browser
command or prompt submission is replayed.

Validation: typecheck, 312 unit tests, build, JS syntax checks, an isolated
extension smoke run, and the packaged 0.1.7 app smoke all passed. The
0.1.12 extension was observed live with a successful repair of 15 tabs and
healthy new page heartbeats. The installed app process still showed old bridge
behavior; the 0.1.7 installer is built but must be applied after active runs
reach safe terminal states. The 0.1.6 installed app cannot be replaced while
runs are generating or waiting, because an app restart marks interrupted runs
failed.

## Local deployment — 2026-10-06

Committed the scoped controller repair as `12205c2` on local `main`. An
isolated archive of that exact commit passed typecheck, 305 tests across 40
files, extension syntax checks, package build, and the packaged-app smoke test
(3 bundled plugins, 8 workflows, headless browser and Playwright). The test
count differs from the 312-test shared working tree because unrelated Hunyuan
edits remain uncommitted and were excluded from the deployed build.

The installer built from the committed source is
`release/navoke-0.1.7-committed-source/release/Navoke-Setup-0.1.7-x64.exe`
(SHA-256 `18288091EA73B0CBC3A20C8432DE8A531FF461FE0E7380FF24C9963E3CE6E502`).
With no active runs, copied that build's unpacked app to the user installation
at `C:/Users/User/AppData/Local/Programs/Navoke`. The previous 0.1.6 app is
backed up under `release/local-upgrade-backup/Navoke-0.1.6-before-0.1.7`.
Corrected the user Start Menu and public desktop Navoke shortcuts to target
the updated executable, preserving copies of the prior links under
`release/local-upgrade-backup/shortcut-before-0.1.7`.

The restarted app reports version 0.1.7 and a healthy local API. Live status
showed one compatible Chrome controller, four compatible 0.1.12 page clients,
no invalidated or incompatible clients, and no active runs. The installed
extension bundle's background script hash matches the committed source.
There was no new end-to-end ChatGPT or Hunyuan generation run after the update.

Remote publication is still pending. `origin/main` was behind local `main` by
four prior commits before `12205c2`; automatic approval review rejected a
push of that full history to the remote. The local commit and installation are
complete, but the remote repository and GitHub Releases were not changed.
