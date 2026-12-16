const { createHash, createPrivateKey, createPublicKey, sign, verify } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const publicKey = process.env.NAVOKE_UPDATE_PUBLIC_KEY;
const mode = process.argv[2];
if (!publicKey && mode === "embed" && process.env.NAVOKE_REQUIRE_UPDATE_KEY !== "true") {
  console.log("No updater public key configured. This build cannot install updates.");
  process.exit(0);
}
if (!publicKey?.startsWith("-----BEGIN PUBLIC KEY-----")) throw Error("Missing updater public key (SPKI PEM).");
const key = createPublicKey(publicKey);
if (key.asymmetricKeyType !== "ed25519") throw Error("Expected an Ed25519 public key.");
if (process.env.NAVOKE_REQUIRE_UPDATE_KEY === "true" || mode === "sign") {
  const pinned = createPublicKey(fs.readFileSync(path.join(__dirname, "../Docs/navoke-update-public.pem")));
  if (!key.equals(pinned)) throw Error("The release key differs from the published Navoke public key.");
}
if (mode === "embed") {
  fs.writeFileSync("dist/main/updates/public.pem", key.export({ type: "spki", format: "pem" }));
} else if (mode === "sign") {
  signInstallers().catch(error => { console.error(error.message); process.exitCode = 1; });
} else throw Error("Expected embed or sign.");

async function signInstallers() {
  const privateKey = createPrivateKey(process.env.NAVOKE_UPDATE_PRIVATE_KEY);
  const version = require("../package.json").version;
  const linuxOnly = process.env.GITHUB_EVENT_NAME === "workflow_dispatch" && !process.env.NAVOKE_WINDOWS_RUN;
  const suffixes = linuxOnly ? ["linux-x64.run"] : ["linux-x64.run", "x64.exe"];
  for (const suffix of suffixes) {
    const name = `Navoke-Setup-${version}-${suffix}`;
    const file = path.join(process.argv[3], name + ".sha256");
    const checksum = fs.readFileSync(file);
    const text = checksum.toString().trimEnd();
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(path.join(process.argv[3], name))) hash.update(chunk);
    if (text !== hash.digest("hex") + "  " + name) throw Error("Invalid installer checksum.");
    const signature = sign(null, checksum, privateKey);
    if (!verify(null, checksum, key, signature)) throw Error("Updater signing key mismatch.");
    fs.writeFileSync(file + ".sig", signature);
  }
}
