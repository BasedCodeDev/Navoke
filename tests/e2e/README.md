# E2E Smoke Tests

Run the Electron UI tests from a graphical session. Navoke renders offscreen by default, so the tests can click controls, take screenshots and exercise the integrated browser without opening windows or sending desktop notifications.

```sh
npm run test:e2e
```

To watch a run while debugging, set `NAVOKE_TEST_WINDOW=visible` for that command.

```sh
NAVOKE_TEST_WINDOW=visible npm run test:e2e
```

In PowerShell, use `npx cross-env NAVOKE_TEST_WINDOW=visible npm run test:e2e`.

The same setting applies to `npm run test:e2e:core`, direct Playwright runs and the packaged smoke and upgrade checks. Build first with `npm run build` when running Playwright directly. Older packaged binaries may still open windows. Linux CI still needs a display such as Xvfb.

Use `electronTestEnv(profilePath)` from `tests/helpers/electronEnv.cjs` for every Electron test launch, including restarts. Normal Navoke launches remain visible with a custom profile.
