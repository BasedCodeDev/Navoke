const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { extractFile, listPackage } = require("@electron/asar");

function verifyPackage(executablePath) {
  const resources = path.join(path.dirname(executablePath), "resources");
  for (const name of ["extension", "plugins"]) {
    assert.ok(!fs.existsSync(path.join(resources, name)), "Unexpected bundled directory " + name);
  }
  const archive = path.join(resources, "app.asar");
  const read = name => extractFile(archive, path.normalize(name)).toString("utf8");
  const version = JSON.parse(read("package.json")).version;
  assert.equal(version, require("../package.json").version);
  const entries = listPackage(archive).map(file => file.replaceAll("\\", "/").replace(/^\//, ""));
  const retired = /^(?:extension|dist\/main\/extension)(?:\/|$)|extensionBridge|browserExtensionSetup|extensionTabRouting/i;
  for (const file of entries) assert.ok(!retired.test(file), "Retired module " + file);
  const scripts = entries.filter(file => file.startsWith("dist/") && file.endsWith(".js"));
  assert.ok(scripts.length > 0, "Missing compiled application");
  for (const file of scripts) {
    assert.ok(!/extensionBridge|browser-extension-setup|\/api\/extension|extensionTabSelection|NAVOKE_EXTENSION_PROTOCOL_VERSION|controllerHeartbeat|chrome-extension:\/\//i.test(read(file)),
      "Retired browser integration in " + file);
  }
  const sdk = read("dist/main/workflowSdk/index.js");
  for (const method of ["acquireManagedPage", "openManualTab", "evaluateLocalPage", "launchPersistentProfile", "forProject"]) {
    assert.ok(sdk.includes(method), "Missing packaged SDK method " + method);
  }
  console.log("Verified", version, entries.length, "archive entries and", scripts.length, "application scripts. No retired browser integration.");
}

module.exports = verifyPackage;
if (require.main === module) verifyPackage(path.resolve(process.argv[2]));
