import assert from "node:assert/strict";
import {execFile, spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp, readFile, rm} from "node:fs/promises";
import {createServer} from "node:net";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";
import {downloadFeed} from "../extension/feed.mjs";

async function availablePort() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const {port} = probe.address();
  await new Promise((resolve, reject) => probe.close(error => error ? reject(error) : resolve()));
  return port;
}

function mcpCall(env, messages) {
  return new Promise((resolve, reject) => {
    const client = execFile(process.execPath, [fileURLToPath(new URL("../plugins/job-apply-queue/server.mjs", import.meta.url))],
      {env, timeout: 8000}, (error, stdout) => {
        if (error) reject(error);
        else resolve(stdout.trim().split("\n").map(line => JSON.parse(line)));
      });
    client.stdin.end(messages.map(message => JSON.stringify({jsonrpc: "2.0", ...message})).join("\n") + "\n");
  });
}

test("a desktop connector queues only public metadata for paired extensions", async t => {
  const directory = await mkdtemp(join(tmpdir(), "job-apply-test-"));
  const port = await availablePort();
  const env = {...process.env, JOB_APPLY_DATA_DIR: directory, JOB_APPLY_BRIDGE_PORT: String(port)};
  const processStarted = spawn(process.execPath, [fileURLToPath(new URL("./server.mjs", import.meta.url))], {env});
  t.after(async () => {
    if (processStarted.exitCode === null && !processStarted.killed) {
      const exited = once(processStarted, "close");
      processStarted.kill();
      await exited;
    }
    await rm(directory, {recursive: true, force: true});
  });
  await once(processStarted.stdout, "data", {signal: AbortSignal.timeout(4000)});
  const token = (await readFile(join(directory, "pairing-token"), "utf8")).trim();
  const endpoint = "http://127.0.0.1:" + port + "/v1/shortlist";
  const headers = {Authorization: "Bearer " + token, "Content-Type": "application/json"};
  assert.equal((await fetch(endpoint)).status, 401);
  assert.equal((await fetch(endpoint, {headers: {...headers, Origin: "https://other.example"}})).status, 403);
  const daily = new URL("daily-search", endpoint);
  const extensionHeaders = {...headers, Origin: "chrome-extension://" + "a".repeat(32)};
  const config = {enabled: false, times: ["12:30"], provider: "codex", model: "auto", effort: "default", brief: "test"};
  const post = {method: "POST", headers, body: JSON.stringify(config)};
  assert.equal((await fetch(daily)).status, 401);
  assert.equal((await fetch(daily, post)).status, 405);
  assert.equal((await fetch(daily, {...post, headers: extensionHeaders})).status, 200);
  assert.deepEqual((await (await fetch(daily, {headers})).json()).config, {...config, backups: [],timeZone:"Asia/Kolkata"});
  const job = {company: "Example Labs", title: "Backend Engineer", location: "Remote", requisition: "TEST-1",
    url: "https://careers.example.org/apply/1"};
  const replies = await mcpCall(env, [
    {id: 1, method: "initialize", params: {protocolVersion: "2025-11-25"}},
    {method: "notifications/initialized"},
    {id: 2, method: "tools/list"},
    {id: 3, method: "tools/call", params: {name: "queue_jobs", arguments: {jobs: [{...job, status: "Applied", email: "private@example.org"}]}}},
    {id: 4, method: "tools/call", params: {name: "queue_jobs", arguments: {jobs: [job]}}},
    {id: 5, method: "tools/call", params: {name: "queue_jobs", arguments: {jobs: [{...job, url: "https://127.0.0.1/apply"}]}}}
  ]);
  assert.equal(replies.length, 5);
  assert.equal(replies[0].result.protocolVersion, "2025-11-25");
  assert.deepEqual(replies[1].result.tools.map(tool => tool.name), ["queue_jobs"]);
  assert.match(replies[2].result.content[0].text, /Queued 1/);
  assert.match(replies[3].result.content[0].text, /Queued 0.*1 already/);
  assert.equal(replies[4].result.isError, true);
  const imported = await downloadFeed(token, (_, options) => fetch(endpoint, options));
  assert.deepEqual(imported, [job]);
});
