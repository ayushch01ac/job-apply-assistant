import assert from "node:assert/strict";
import test from "node:test";
import {chatFormat, conversationUrl, readChatBlocks, readWebChat, webSearchPrompt} from "../web-chat.mjs";
import {searchCriteria} from "../search.mjs";

test("browser setup and updates request a JSON reply usable in a regular chat", () => {
  const criteria = searchCriteria({role: "Sample engineer"});
  const onDemand = webSearchPrompt(criteria);
  assert.ok(onDemand.includes(chatFormat));
  assert.doesNotMatch(onDemand, /repeat it daily|queue_jobs/);
  for (const update of [false, true]) {
    const prompt = webSearchPrompt(criteria, "Etc/UTC", update);
    assert.ok(prompt.includes(chatFormat));
    assert.ok(prompt.includes(criteria));
    assert.doesNotMatch(prompt, /queue_jobs|Library feed|MCP/);
    if (!update) assert.match(prompt, /12:30 PM and 6 PM in Etc\/UTC/);
  }
});

test("only the opted-in conversation can supply bounded, recent public job rows", async () => {
  const href = "https://assistant.example/chat/demo";
  for (const url of ["http://assistant.example/chat/demo", "https://assistant.example/", "https://*.example/chat/demo"]) {
    assert.throws(() => conversationUrl(url));
  }
  globalThis.location = {href};
  const job = {company: "Example", title: "Developer", url: "https://jobs.example/roles/1", applicationMethod: "manual"};
  const publishedAt = new Date().toISOString();
  const batch = {format: chatFormat, publishedAt, jobs: [{...job, status: "Applied", runs: [], privateNote: "omit"}]};
  const blocks = [{...batch, jobs: Array(13).fill(job)}, {...batch, format: "another-format"}, batch,
    {...batch, publishedAt: "2020-01-01T00:00:00Z"}, {...batch, jobs: [{...job, url: "http://example.org"}]}]
    .map(data => JSON.stringify(data)).concat('{"format":');
  globalThis.document = {querySelectorAll: () => blocks.map(textContent => ({textContent, querySelector: () => null}))};
  assert.equal(readChatBlocks(href + "/other", chatFormat), null);
  assert.deepEqual(readChatBlocks(href, chatFormat)[0], {publishedAt, jobs: [job]});
  let access = true;
  let tabs = [{id: 1, url: href + "/other"}, {id: 2, url: href}];
  globalThis.chrome = {
    permissions: {contains: async ({origins}) => { assert.deepEqual(origins, ["https://assistant.example/*"]); return access; }},
    tabs: {query: async () => tabs},
    scripting: {executeScript: async ({target, func, args}) => {
      assert.deepEqual(target, {tabId: 2});
      return [{result: func(...args)}];
    }}
  };
  const skipped = [];
  const jobs = await readWebChat(href, reason => skipped.push(reason));
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].url, job.url);
  assert.equal(jobs[0].applicationMethod, "manual");
  assert.ok(!("status" in jobs[0]));
  assert.equal(skipped.length, 1);
  globalThis.location.href += "/changed";
  await assert.rejects(readWebChat(href), /Reopen/);
  tabs = [tabs[0]];
  await assert.rejects(readWebChat(href), /Open the connected/);
  let missing = 0;
  tabs.push({id: 3, url: href, discarded: true});
  const recover = async tab => {
    assert.equal(tab.id, 3);
    missing++;
    return true;
  };
  await assert.rejects(readWebChat(href, undefined, undefined, recover), /Reopening/);
  access = false;
  await assert.rejects(readWebChat(href, undefined, undefined, recover), /grant site access/);
  assert.equal(missing, 1);
});

test("recurring onboarding requests a real schedule and validates the provider link", async () => {
  const {scheduledConversation} = await import("../schedule.mjs");
  const prompt = webSearchPrompt("example", "Asia/Kolkata", false, true);
  assert.match(prompt, /12:30 PM and 6 PM in Asia\/Kolkata/);
  assert.match(prompt, /avoid duplicate runs/);
  assert.match(prompt, /Confirm the next runs/);
  assert.ok(prompt.includes(chatFormat));
  assert.ok(scheduledConversation("claude-web", "https://claude.ai/scheduled-task/example"));
  assert.ok(scheduledConversation("chatgpt-web", "https://chatgpt.com/g/example/c/example"));
  for (const url of ["https://chatgpt.com/", "https://chatgpt.com.evil.example/c/demo", "https://claude.ai/chat/demo",
    "http://chatgpt.com/c/demo", "https://chatgpt.com/tasks", "https://chatgpt.com:8080/c/demo"]) {
    assert.equal(scheduledConversation("chatgpt-web", url), false);
  }
  assert.equal(scheduledConversation("claude-web", "https://claude.ai/scheduled-task"), false);
});

test("browser status separates a late sync, stale results, missing reports and partial outages", async () => {
  const {sourceHealth, modelGuide} = await import("../schedule.mjs");
  const now = Date.now();
  const sync = {enabled: true, health: {chat: {checkedAt: now}, library: {checkedAt: now, resultAt: now}}};
  const status = () => sourceHealth(sync, "chat", now);
  assert.equal(status(), "No recent results");
  sync.health.chat.resultAt = now - 25 * 3600_000;
  assert.equal(status(), "Results over 24 hours old");
  sync.health.chat.checkedAt -= 16 * 60_000;
  assert.equal(status(), "Sync overdue");
  sync.health.chat.error = "No tab";
  assert.equal(status(), "Needs attention");
  assert.equal(sourceHealth(sync, "library", now), "Receiving results");
  sync.paused = true;
  assert.equal(status(), "Paused");
  assert.match(modelGuide("claude-web"), /Set up manually/);
  assert.match(modelGuide("chatgpt-web"), /if offered/);
  assert.equal(modelGuide("chatgpt"), modelGuide("chatgpt-web"));
});

test("ChatGPT setup requests one task with the selected times and leaves updates alone", () => {
  const prompt = (slot, update=false) => webSearchPrompt("criteria", "Asia/Kolkata", update, true, slot);
  assert.match(prompt("both"), /12:30 PM and 6 PM in Asia\/Kolkata/);
  assert.match(prompt("both"), /Do not split/);
  assert.match(prompt("both"), /eligible ChatGPT model/);
  assert.match(prompt("midday"), /12:30 PM in Asia\/Kolkata/);
  assert.doesNotMatch(prompt("midday"), /6 PM/);
  assert.match(prompt("evening"), /6 PM in Asia\/Kolkata/);
  assert.doesNotMatch(prompt("evening"), /12:30 PM/);
  assert.equal(prompt("evening", true), prompt("both", true));
});
