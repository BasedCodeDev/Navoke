import { createHash } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { build, preview } from "vite";

// Keep the downloadable review copy outside the GitHub Pages output.
const outDir = path.resolve("dist/website-linux-review");
const config = { configFile: "website/vite.config.ts", build: { outDir } };
const { version } = JSON.parse(await readFile("package.json", "utf8"));
const name = `Navoke-Setup-${version}-linux-x64.run`;
const release = `https://github.com/BasedCodeDev/Navoke/releases/download/v${version}/`;

await build(config);
const index = path.join(outDir, "index.html");
let html = await readFile(index, "utf8");
const downloads = path.join(outDir, "downloads");
await mkdir(downloads, { recursive: true });
for (const file of [name, name + ".sha256"]) {
  const link = `href="${release}${file}"`;
  if (!html.includes(link)) throw new Error(`Website does not link to ${file}`);
  await copyFile(path.join("release", file), path.join(downloads, file), constants.COPYFILE_FICLONE);
  html = html.replaceAll(link, `href="./downloads/${file}" download`);
}

const hash = createHash("sha256");
for await (const chunk of createReadStream(path.join(downloads, name))) hash.update(chunk);
const checksum = await readFile(path.join(downloads, name + ".sha256"), "utf8");
if (checksum.trim() !== `${hash.digest("hex")}  ${name}`) throw new Error("Linux installer checksum mismatch");
await writeFile(index, html);

const server = await preview({ ...config, preview: { host: "127.0.0.1", port: 4175, strictPort: true } });
server.printUrls();
