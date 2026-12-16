// Shared by the Playwright suite and the standalone package and upgrade checks.
function electronTestEnv(userDataDir) {
  return {
    ...process.env,
    NAVOKE_USER_DATA_DIR: userDataDir,
    NAVOKE_TEST_WINDOW: process.env.NAVOKE_TEST_WINDOW === "visible" ? "visible" : "hidden"
  };
}

module.exports = { electronTestEnv };
