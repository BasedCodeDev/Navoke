# Render Electron tests offscreen by default

Accepted for Navoke's desktop integration and packaged application tests.

## Context

Electron test windows can take focus on the active desktop, even when the
terminal running the tests is on another workspace. Hiding the window alone
stalled Playwright clicks on Linux. Rendering only the host offscreen left
Workflow Lab unable to capture screenshots of integrated browser tabs.

## Decision

Test launchers set `NAVOKE_TEST_WINDOW=hidden` unless the caller requests
`visible`. The main process creates the window hidden from the start, renders
the host and its guest views offscreen, and keeps renderer timers active.
It skips native window activation, desktop notifications and detached
DevTools, and writes startup errors to stderr.

## Consequences

Tests can exercise the UI without desktop-specific window rules. They still
need a graphical session or a virtual display on Linux. Use
`NAVOKE_TEST_WINDOW=visible` to observe native window behavior. A normal
launch stays visible even when it uses a custom data directory.
