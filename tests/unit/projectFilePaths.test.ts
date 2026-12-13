import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import initSqlJs from "sql.js";
import { expect, it } from "vitest";
import { SqliteStore } from "../../src/main/db/sqliteStore";
import { resolveProjectPath } from "../../src/main/runtime/projectFilePaths";

it("recovers legacy paths, retries missing files, and keeps the project portable on subsequent moves", async () => {
  const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "navoke-project-paths-"));
  const root = path.join(sandbox, "project");
  const moved = path.join(sandbox, "moved");
  const dbPath = path.join(root, ".navoke", "workflow.sqlite");
  const runId = "aaaaaaaa-1111-2222-3333-444444444444";
  const folder = "1-Example-aaaaaaaa";
  const image = folder + "/artifacts/nested/image.png";
  const lateImage = folder + "/artifacts/nested/later.png";
  const legacyImage = ".navoke/artifacts/" + runId + "/legacy.png";
  const windowsRoot = "C:\\Work\\Example";
  const windowsPath = (relative: string) => windowsRoot + "\\" + relative.replaceAll("/", "\\");
  const external = path.join(sandbox, "external.png");
  const put = (relative: string) => {
    const dest = path.join(root, relative);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, "image");
  };
  try {
    put(image);
    put(legacyImage);
    fs.writeFileSync(external, "external");
    const legacy = await SqliteStore.open(dbPath);
    legacy.createRun({ id: runId, name: "Example", workflowId: "example", status: "completed", input: {}, runDir: windowsPath(folder) });
    for (const [id, stored] of Object.entries({
      image: windowsPath(image),
      later: windowsPath(lateImage),
      legacy: windowsPath(legacyImage.replace(".navoke", ".blink")),
      external
    })) {
      legacy.addArtifact({ id, kind: "image", name: id, runId, path: stored });
    }
    legacy.close();

    const store = await SqliteStore.open(dbPath, root);
    expect(store.getRun(runId)?.runDir).toBe(path.join(root, folder));
    expect(store.getArtifact("image")?.path).toBe(path.join(root, image));
    expect(store.getArtifact("legacy")?.path).toBe(path.join(root, legacyImage));
    expect(store.getArtifact("later")?.path).toBe("");
    expect(store.getArtifact("external")?.path).toBe(external);
    store.addArtifact({ id: "new", kind: "image", name: "new", runId, path: path.join(root, image) });
    store.close();

    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    const disk = new SQL.Database(fs.readFileSync(dbPath));
    expect(disk.exec("select run_dir from runs")[0].values).toEqual([["./" + folder]]);
    expect(disk.exec("select path from artifacts where id in ('image', 'new') order by id")[0].values).toEqual([["./" + image], ["./" + image]]);
    expect(disk.exec("select path from artifacts where id = 'later'")[0].values).toEqual([[windowsPath(lateImage)]]);
    disk.close();

    put(lateImage);
    fs.renameSync(root, moved);
    const reopened = await SqliteStore.open(path.join(moved, ".navoke", "workflow.sqlite"), moved);
    expect(reopened.getRun(runId)?.runDir).toBe(path.join(moved, folder));
    expect(reopened.getArtifact("image")?.path).toBe(path.join(moved, image));
    expect(reopened.getArtifact("later")?.path).toBe(path.join(moved, lateImage));
    expect(reopened.getArtifact("external")?.path).toBe(external);
    reopened.close();
    expect(resolveProjectPath(moved, "./../external.png")).toBeNull();
    expect(resolveProjectPath(moved, "./safe\\..\\external.png")).toBeNull();
    fs.symlinkSync(sandbox, path.join(moved, "escape"), process.platform === "win32" ? "junction" : "dir");
    expect(resolveProjectPath(moved, "./escape/external.png")).toBeNull();
    expect(resolveProjectPath(moved, "./escape/missing.png")).toBeNull();
  } finally {
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});
