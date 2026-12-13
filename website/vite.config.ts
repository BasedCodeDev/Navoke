import { defineConfig } from "vite";
import { existsSync } from "node:fs";
import { version } from "../package.json";
import path from "node:path";
import { fileURLToPath } from "node:url";

const websiteDir = path.dirname(fileURLToPath(import.meta.url));

const installer = `Navoke-Setup-${version}-linux-x64.run`;
const download = `./downloads/${installer}`;

export default defineConfig({
  plugins: [{
    name: "navoke-linux-download",
    transformIndexHtml(html) {
      // Website-only checkouts should never offer a missing installer.
      const ready = [download, download + ".sha256"].every(file =>
        existsSync(path.resolve(websiteDir, "public", file))
      );
      if (!ready) return html;
      return html
        .replaceAll("<!-- linux-download -->", `
          <a class="button button-primary attention-tick" href="${download}" download aria-label="Download Navoke for Linux x64">
            <svg class="icon icon-download" aria-hidden="true"><use href="#icon-download"></use></svg>
            Linux x64
          </a>`)
        .replaceAll("<!-- linux-instructions -->", `
          <p class="release-note">On Linux, open a terminal in your download folder and run<br>
            <code>bash ${installer}</code> · <a href="${download}.sha256" download>SHA-256</a>
          </p>`);
    }
  }],
  root: websiteDir,
  base: "./",
  build: {
    outDir: path.resolve(websiteDir, "../dist/website"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        home: path.join(websiteDir, "index.html"),
        plugins: path.join(websiteDir, "plugins/index.html")
      }
    }
  }
});
