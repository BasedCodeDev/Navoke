const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { extractFile, listPackage } = require("@electron/asar");

function verifyPackage(executablePath) {
  const resources = path.join(path.dirname(executablePath), "resources");
  for (const name of ["extension", "plugins", "playwright-browsers"]) {
    assert.ok(!fs.existsSync(path.join(resources, name)), "Unexpected bundled directory " + name);
  }
  assert.ok(fs.existsSync(path.join(resources, "packages/three/build/three.module.js")), "Missing Three.js plugin resource");
  const archive = path.join(resources, "app.asar");
  const read = name => extractFile(archive, path.normalize(name)).toString("utf8");
  const version = JSON.parse(read("package.json")).version;
  assert.equal(version, require("../package.json").version);
  const entries = listPackage(archive).map(file => file.replaceAll("\\", "/").replace(/^\//, ""));
  assert.ok(entries.includes("dist/cli/index.js"), "Missing packaged CLI");
  for (const dir of ["@google/model-viewer/dist", "three/build", "lucide-react/dist"]) {
    assert.ok(!entries.includes("node_modules/" + dir), "Duplicate renderer dependency " + dir);
  }
  assert.deepEqual(entries.filter(file => file.startsWith("node_modules/sql.js/dist/")).sort(), [
    "node_modules/sql.js/dist/sql-wasm.js", "node_modules/sql.js/dist/sql-wasm.wasm"
  ]);
  assert.ok(entries.includes("node_modules/playwright-core/index.js"), "Missing integrated browser transport");
  assert.ok(!entries.includes("node_modules/playwright"), "Unexpected Playwright test package");
  const retired = /^(?:extension|dist\/main\/extension)(?:\/|$)|extensionBridge|browserExtensionSetup|extensionTabRouting/i;
  for (const file of entries) assert.ok(!retired.test(file), "Retired module " + file);
  const scripts = entries.filter(file => file.startsWith("dist/") && file.endsWith(".js"));
  assert.ok(scripts.length > 0, "Missing compiled application");
  for (const file of scripts) {
    const source = read(file);
    assert.ok(!/launchPersistentProfile|launchPersistentContext|PLAYWRIGHT_BROWSERS_PATH/.test(source), "Standalone browser launcher in " + file);
    assert.ok(!/extensionBridge|browser-extension-setup|\/api\/extension|extensionTabSelection|NAVOKE_EXTENSION_PROTOCOL_VERSION|controllerHeartbeat|chrome-extension:\/\//i.test(source),
      "Retired browser integration in " + file);
  }
  const sdk = read("dist/main/workflowSdk/index.js");
  for (const method of ["acquireManagedPage", "openManualTab", "evaluateLocalPage", "forProject"]) {
    assert.ok(sdk.includes(method), "Missing packaged SDK method " + method);
  }
  console.log("Verified", version, entries.length, "archive entries and", scripts.length, "application scripts. No retired browser integration.");
}

module.exports = verifyPackage;
if (require.main === module) verifyPackage(path.resolve(process.argv[2]));
