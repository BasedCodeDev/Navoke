// Run after npm run build:main: node tests/browser/managedBrowserSmoke.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { ManagedBrowserManager } = require('../../dist/main/automation/managedBrowser');
const { createRuntimePaths } = require('../../dist/main/runtime/paths');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'navoke-browser-smoke-'));
  const manager = new ManagedBrowserManager();
  const paths = createRuntimePaths(root);
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/download/')) {
      res.writeHead(200, { 'Content-Disposition': 'attachment; filename="model.bin"', 'Content-Type': 'application/octet-stream' });
      res.end(req.url);
    } else { res.setHeader('Content-Type', 'text/html'); res.end('<input type="file"><a id="download">Download</a>'); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const options = { paths, workflowId: 'example.plugin', profileName: 'default', headless: true, url };
  try {
    const jobs = await Promise.all([0, 1, 2].map(index => manager.acquire({ ...options, runId: String(index), artifactDir: path.join(root, String(index)), onTrace: async file => assert(fs.statSync(file).size > 0) })));
    assert.equal(new Set(jobs.map(job => job.page.context())).size, 1);
    const reference = path.join(root, 'reference.txt'); fs.writeFileSync(reference, 'reference');
    await Promise.all(jobs.map((job, index) => job.execute(async page => {
      await page.locator('input').setInputFiles(reference);
      assert.equal(await page.locator('input').evaluate(element => element.files[0].name), 'reference.txt');
      await page.locator('a').evaluate((element, value) => { element.href = value; }, `${url}/download/${index}`);
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('a').click()]);
      const file = path.join(root, `download-${index}.bin`); await download.saveAs(file);
      assert.equal(fs.readFileSync(file, 'utf8'), `/download/${index}`);
    })));
    await jobs[0].page.evaluate(() => { localStorage.setItem('identity', 'account-a'); document.cookie = 'identity=account-a; max-age=3600'; });
    const other = await manager.acquire({ ...options, profileName: 'other' });
    assert.equal(await other.page.evaluate(() => localStorage.getItem('identity')), null);
    assert.equal(await other.page.evaluate(() => document.cookie), '');
    await jobs[0].close(); assert.equal(jobs[1].page.isClosed(), false);
    await Promise.all(jobs.slice(1).map(job => job.close()));
    const reopened = await manager.acquire(options);
    assert.equal(await reopened.page.evaluate(() => localStorage.getItem('identity')), 'account-a');
    assert.match(await reopened.page.evaluate(() => document.cookie), /account-a/);
    console.log(JSON.stringify({ ok: true, concurrentPages: 3, distinctDownloads: 3, upload: true, profileIsolation: true, persistentLoginStorage: true, sharedTraces: true }));
  } finally {
    await manager.closeProject(paths.projectDir);
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
