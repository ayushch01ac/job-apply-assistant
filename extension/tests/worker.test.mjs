import assert from "node:assert/strict";
import test from "node:test";
import {lastEvent, methodOf} from "../runs.mjs";

function store() {
  const data = {};
  return {
    async get(keys) {
      return Object.fromEntries([keys].flat().map(key => [key, structuredClone(data[key])]));
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(key) { delete data[key]; }
  };
}

test("a queued role becomes applied only after matching evidence from the correct tab", async () => {
  let onMessage;
  let onUpdated,onCreated,onTarget;
  let onRemoved;
  let onAlarm;
  const observations=[];
  const standardFills = [];
  const standardSubmits = [];
  const createdTabs = [];
  const tabs = new Map();
  let openTabs = [];
  let broadAccess = false;
  globalThis.chrome = {
    webNavigation:{onCreatedNavigationTarget:{hasListener:()=>false,addListener:fn=>{onTarget=fn;}}},
    runtime: {
      getURL: path => `chrome-extension://fixture/${path}`,
      onMessage: {addListener: listener => { onMessage = listener; }},
      onStartup: {addListener() {}},
      onInstalled: {addListener() {}}
    },
    storage: {local: store(), session: store()},
    permissions: {async contains({origins}) { return !origins.includes("https://*/*") || broadAccess; }},
    alarms: {async get() { return null; }, async create() {}, async clear() {}, onAlarm: {addListener(listener) { onAlarm = listener; }}},
    tabs: {
      async create({url, active}) {
        createdTabs.push({url, active});
        const tab = {url, id: tabs.size + 1};
        tabs.set(tab.id, tab);
        return tab;
      },
      async get(id) { return tabs.get(id); },
      async query() { return openTabs; },
      onCreated: {addListener(listener) { onCreated = listener; }},
      onUpdated: {addListener(listener) { onUpdated = listener; }},
      onRemoved: {addListener(listener) { onRemoved = listener; }}
    },
    scripting: {
      async executeScript(options) {
        if (String(options.func).includes("observeActions")) observations.push(options.args);
        if (options.args?.length === 6 && typeof options.args[4] === "boolean") {
          standardFills.push(options.args);
          const attached = Boolean(options.args[2]);
          return [{result: {filled: 3, review: attached ? [] : ["Upload résumé", "Personal data consent"], attached}}];
        }
        if (options.args?.length === 4 && String(options.func).includes("submitStandard")) {
          standardSubmits.push(options.args);
          return [{result: {clicked: true}}];
        }
        if (String(options.func).includes("fillKnown") || String(options.func).includes("fillStep")) {
          return [{result: {filled: 2, review: [], attached: Boolean(options.args[2])}}];
        }
        if (options.args?.length === 5 && typeof options.args[3] === "string") {
          if (options.args[2] === "412") {
            return [{result: {clicked: false, code: "screening_answer_required",
              detail: "A screening answer needs review.", fields: ["current ctc"]}}];
          }
          if (options.args[2] === "413") return [];
          return [{result: {clicked: true}}];
        }
        return [];
      }
    }
  };
  const remoteJob = {company: "Scheduled example", title: "Java Engineer", requisition: "410", url: "https://test.keka.com/careers/applyjob/410"};
  let feedJobs = [remoteJob];
  let libraryJobs = [];
  let bridgeOffline = false;
  const libraryId = "libfile_" + "b".repeat(32);
  const token = "a".repeat(64);
  globalThis.fetch = async (url, options) => {
    const local = url === "http://127.0.0.1:43117/v1/shortlist";
    if (local) {
      assert.equal(options.headers.Authorization, "Bearer " + token);
      if (bridgeOffline) throw new Error("Bridge unavailable");
    } else {
      assert.equal(url, `https://chatgpt.com/api/library/files/${libraryId}/download`);
      assert.equal(options.credentials, "include");
    }
    return {ok: true, async text() {
      return JSON.stringify({format: "job-apply-assistant/v1",
        batches: [{publishedAt: new Date().toISOString(), jobs: local ? feedJobs : libraryJobs}]});
    }};
  };
  await chrome.storage.local.set({sync: {enabled: false, libraryFeedId: "", queuedAutofill: false, autoAttachResume: false}});
  await import("../worker.mjs");
  const ui = {url: "chrome-extension://fixture/dashboard.html"};
  const send = (input, sender = ui) => new Promise((resolve, reject) =>
    onMessage(input, sender, reply => reply.ok ? resolve(reply.result) : reject(new Error(reply.error))));
  assert.deepEqual((await send({type: "state"})).jobs, []);
  assert.deepEqual((await send({type: "state"})).setup, {provider: "chatgpt-web", complete: false});
  await assert.rejects(send({type: "saveSetup", provider: "local", complete: true}), /Upload your résumé/);
  await send({type: "saveSetup", provider: "claude-web", complete: false});
  assert.deepEqual((await send({type: "state"})).setup, {provider: "claude-web", complete: false});
  await assert.rejects(send({type: "saveSetup", provider: "web", complete: true}), /Upload your résumé/);
  const link = "https://example.wd1.myworkdayjobs.com/en-US/example/job/Noida/Developer_R99999";
  const job = {company: "Example", title: "Developer", requisition: "R99999", url: link};
  const imported = await send({type: "importJobs", batch: JSON.stringify([job])});
  const id = imported.jobs.find(item => item.requisition === "R99999").id;
  await send({type: "openJob", jobId: id});
  const popup = await send({type: "fillTab", tabId: 1, fill: true, attach: false});
  assert.equal(popup.watching, true);
  const watch = (await chrome.storage.session.get("application:1"))["application:1"];
  const sender = {tab: {id: 1}, frameId: 0, url: link + "/apply"};
  const status = async () => (await send({type: "state"})).jobs.find(item => item.id === id).status;
  await send({type: "confirmed", token: watch.token}, sender);
  assert.equal(await status(), "Needs review");
  await send({type: "submissionAttempt", token: watch.token}, sender);
  assert.equal(await status(), "Needs review");
  await send({type: "confirmed", token: watch.token}, {...sender, url: "https://unrelated.example/"});
  assert.equal(await status(), "Needs review");
  await send({type: "confirmed", token: watch.token}, sender);
  assert.equal(await status(), "Applied");
  assert.equal((await chrome.storage.session.get("application:1"))["application:1"], undefined);
  await send({type: "confirmed", token: watch.token}, sender);
  assert.equal(await status(), "Applied");

  await assert.rejects(send({type: "setSync", enabled: true}), /Connect a scheduled feed, web conversation or local bridge/);
  await assert.rejects(send({type: "syncFeed"}), /Finish setup/);
  const pasted = await send({type:"importJobs", batch:JSON.stringify([{...job,requisition:"plain",url:"https://example.org/plain",scheduled:true}])});
  assert.equal(pasted.jobs.at(-1).scheduled,false);
  await send({type:"jobStatus",jobId:pasted.jobs.at(-1).id,status:"Skipped"});
  await chrome.storage.local.set({setup:{provider:"chatgpt-web", complete:true}});
  const direct="https://www.linkedin.com/jobs/view/123/";
  onUpdated(99,{status:"complete"},{url:direct});
  onUpdated(99,{url:direct+"?step=2"},{url:direct+"?step=2",status:"complete"});
  onUpdated(98,{status:"complete"},{url:"https://www.linkedin.com/feed/"});
  await send({type:"state"});
  assert.deepEqual(observations,[[direct,"Job site",false],[direct+"?step=2","Job site",false]]);
  const canAccess=chrome.permissions.contains;
  chrome.permissions.contains=async()=>false;
  onUpdated(99,{status:"complete"},{url:direct});
  await send({type:"state"});
  chrome.permissions.contains=canAccess;
  await chrome.storage.local.set({sync:{paused:true}});
  onUpdated(99,{status:"complete"},{url:direct});
  await send({type:"state"});
  await chrome.storage.local.remove("sync");
  assert.equal(observations.length,2);
  const paired = await send({type: "pairBridge", token});
  assert.equal(paired.sync.paired, true);
  assert.doesNotMatch(JSON.stringify(paired), new RegExp(token));
  assert.deepEqual(await send({type: "syncFeed"}), {added: 1, opened: 1});
  assert.deepEqual(createdTabs.at(-1), {url: remoteJob.url, active: false});
  assert.equal((await send({type: "state"})).jobs.find(item => item.requisition === "410").status, "Needs review");
  assert.deepEqual(await send({type: "syncFeed"}), {added: 0, opened: 0});
  assert.equal(createdTabs.length, 2);
  const get = async req => (await send({type: "state"})).jobs.find(item => item.requisition === req);
  assert.equal(lastEvent((await get("410")).runs[0]).code, "employer_not_approved");

  await send({type: "saveResume", resume: {name: "Resume.pdf", data: Buffer.from("%PDF-1.0 test").toString("base64")}});
  await send({type: "allowEmployer", tabId: 2, approvedOrigin: "https://test.keka.com", approvedCompany: remoteJob.company});
  feedJobs = ["411", "412", "413"].map(id => ({...remoteJob, requisition: id, url: remoteJob.url.replace(/410$/, id)}));
  assert.deepEqual(await send({type: "syncFeed"}), {added: 3, opened: 3});
  for (const tabId of [3, 4, 5]) onUpdated(tabId, {status: "complete"}, tabs.get(tabId));
  const pending = await get("411");
  assert.equal(pending.status, "Needs review");
  assert.equal(lastEvent(pending.runs[0]).state, "Awaiting confirmation");
  assert.equal(methodOf(pending.runs[0]), "Automatic");
  const paused = lastEvent((await get("412")).runs[0]);
  assert.equal(paused.state, "Needs review");
  assert.equal(paused.stage, "validation");
  assert.deepEqual(paused.fields, ["current ctc"]);

  const finish = (await chrome.storage.session.get("application:3"))["application:3"];
  await send({type: "confirmed", token: finish.token},
    {tab: {id: 3}, frameId: 0, url: "https://test.keka.com/careers/success/999"});
  assert.equal((await get("411")).status, "Needs review");
  await send({type: "confirmed", token: finish.token},
    {tab: {id: 3}, frameId: 0, url: "https://test.keka.com/careers/success/411"});
  const applied = await get("411");
  assert.equal(applied.status, "Applied");
  assert.ok(applied.appliedAt>0);
  assert.equal(lastEvent(applied.runs[0]).state, "Confirmed");
  assert.equal(methodOf(applied.runs[0]), "Automatic");

  const unknown = await get("413");
  assert.equal(lastEvent(unknown.runs[0]).code, "submission_result_unknown");
  assert.equal(methodOf(unknown.runs[0]), "Unverified");
  const {jobs} = await chrome.storage.local.get(["jobs"]);
  lastEvent(jobs.find(item => item.requisition === "413").runs[0]).at = new Date(Date.now() - 180_000).toISOString();
  await chrome.storage.local.set({jobs});
  onAlarm({name: "application-progress"});
  const timedOut = await get("413");
  assert.equal(timedOut.status, "Needs review");
  assert.equal(lastEvent(timedOut.runs[0]).code, "confirmation_timeout");
  assert.equal(tabs.size, 5);

  const unfamiliar = {company: "New Employer", title: "Builder", requisition: "test-006",
    url: "https://first.example.net/builder/?id=test-006"};
  feedJobs = [unfamiliar];
  await send({type: "syncFeed"});
  assert.equal(lastEvent((await get(unfamiliar.requisition)).runs[0]).code, "employer_not_approved");
  assert.equal(standardFills.length, 0);

  // Enabling the broad browser grant also recovers existing queued tabs after an extension reload.
  await chrome.storage.session.remove("application:6");
  openTabs = [tabs.get(6)];
  await assert.rejects(send({type: "setQueuedAutofill", enabled: true}), /Allow HTTPS site access/);
  broadAccess = true;
  assert.equal((await send({type: "setQueuedAutofill", enabled: true})).prepared, 1);
  assert.equal(standardFills.length, 1);
  assert.equal(standardFills[0][2], null);
  assert.equal(standardFills[0][4], false);
  assert.equal(standardFills[0][5], false);
  await send({type: "setResumeConsent", enabled: true});
  assert.deepEqual(lastEvent((await get(unfamiliar.requisition)).runs.at(-1)).fields, ["Upload résumé", "Personal data consent"]);

  const another = {...unfamiliar, company: "Second Employer", requisition: "test-007",
    url: "https://second.example.org/apply/test-007"};
  feedJobs = [another];
  await send({type: "syncFeed"});
  onUpdated(7, {status: "complete"}, tabs.get(7));
  const ready = await get(another.requisition);
  assert.equal(standardFills.length, 2);
  assert.equal(standardFills[1][0], another.url);
  assert.equal(standardFills[1][2], null);
  assert.equal(standardFills[1][5], true);
  assert.equal(ready.status, "Needs review");
  assert.equal(lastEvent(ready.runs[0]).code, "required_fields_unanswered");
  assert.equal((await send({type: "setQueuedAutofill", enabled: false})).sync.queuedAutofill, false);
  standardFills.length = 0;
  const standard = {company: "Example Product", title: "Java Engineer", requisition: "42",
    url: "https://careers.example.com/jobs/java-42/apply"};
  const unapproved = {...standard, company: "Different Employer", url: standard.url.replace("careers.example.com", "new.example.net")};
  feedJobs = [standard, unapproved];
  assert.deepEqual(await send({type: "syncFeed"}), {added: 2, opened: 2});
  assert.equal(standardFills.length, 0);
  const standardPopup = await send({type: "popupState", tabId: 8});
  assert.equal(standardPopup.canSubmit, true);
  assert.equal(standardPopup.platform, "Standard form");
  await send({type: "allowEmployer", tabId: 8, approvedOrigin: "https://careers.example.com", approvedCompany: standard.company});

  const next = {...standard, requisition: "43", url: standard.url.replace("42", "43")};
  feedJobs = [next, {...unapproved, requisition: "44", url: unapproved.url.replace("42", "44")}];
  await send({type: "syncFeed"});
  onUpdated(10, {status: "complete"}, tabs.get(10));
  const tried = await get("43");
  assert.equal(tried.status, "Needs review");
  assert.equal(lastEvent(tried.runs[0]).code, "automatic_clicked");
  assert.equal(lastEvent((await get("44")).runs[0]).code, "employer_not_approved");
  assert.equal(standardFills.length, 1);
  assert.equal(standardFills[0][0], next.url);
  assert.equal(standardSubmits.length, 1);
  const standardWatch = (await chrome.storage.session.get("application:10"))["application:10"];
  await send({type: "confirmed", token: standardWatch.token}, {tab: {id: 10}, frameId: 0, url: next.url + "/receipt"});
  assert.equal((await get("43")).status, "Applied");
  openTabs = [];
  await send({type: "setQueuedAutofill", enabled: true});
  const redirected = {...unfamiliar, requisition: "redirect", url: "https://first.example.net/jobs#application-1"};
  feedJobs = [redirected];
  await send({type: "syncFeed"});
  const changed = tabs.get(tabs.size);
  changed.url = "https://first.example.net/jobs#application-2";
  onUpdated(changed.id, {status: "complete"}, changed);
  assert.equal(lastEvent((await get("redirect")).runs[0]).code, "requisition_or_origin_changed");
  assert.equal(standardFills.length, 1);

  assert.equal((await send({type: "disconnectBridge"})).sync.paired, false);
  await assert.rejects(send({type: "syncFeed"}), /Enable imports/);

  const passphrase = "a fixture passphrase";
  await send({type: "saveProfile", profile: {firstName: "Backup Example"}});
  const {file} = await send({type: "exportBackup", passphrase});
  assert.doesNotMatch(file, /Backup Example|Resume.pdf|R99999/);
  await chrome.storage.local.set({jobs: [], profile: {}, approvedEmployers: [], sync: {enabled: false, libraryFeedId: "", queuedAutofill: false, autoAttachResume: false}});
  await chrome.storage.local.remove("resume");
  const restored = await send({type: "restoreBackup", file, passphrase});
  assert.equal(restored.profile.firstName, "Backup Example");
  assert.equal(restored.resumeName, "Resume.pdf");
  assert.equal(restored.jobs.find(job => job.requisition === "R99999").status, "Applied");
  assert.equal(restored.sync.enabled, false);
  assert.equal(restored.approvedEmployers.length, 0);

  const scheduled = {...unfamiliar, requisition: "recurring", url: "https://first.example.net/jobs/recurring"};
  const desktop = {...another, requisition: "desktop", url: "https://second.example.org/jobs/desktop"};
  libraryJobs = [scheduled];
  feedJobs = [scheduled, desktop];
  await send({type: "connectLibrary", id: libraryId});
  await send({type: "pairBridge", token});
  await send({type: "setQueuedAutofill", enabled: true});
  await send({type: "setAutoAttachResume", enabled: true});
  assert.deepEqual(await send({type: "syncFeed"}), {added: 2, opened: 2});
  const scheduledTab = [...tabs.values()].find(tab => tab.url === scheduled.url);
  onUpdated(scheduledTab.id, {status: "complete"}, scheduledTab);
  const afterAttach = await get(scheduled.requisition);
  assert.deepEqual(observations.at(-1),[scheduled.url,"Daily run",false]);
  assert.equal(standardFills.at(-1)[0], scheduled.url);
  assert.equal(standardFills.at(-1)[2].name, "Resume.pdf");
  assert.equal(standardFills.at(-1)[4], false);
  assert.equal(standardSubmits.length, 1);
  assert.equal(afterAttach.status, "Needs review");
  assert.ok(afterAttach.runs[0].events.some(event => event.code === "resume_attached"));

  bridgeOffline = true;
  libraryJobs = [{...scheduled, requisition: "cloud-only", url: scheduled.url + "/other"}];
  const fallback = await send({type: "syncFeed"});
  assert.equal(fallback.added, 1);
  assert.match(fallback.sourceError, /local bridge/);
  await send({type: "setImportOnly", enabled: true});
  bridgeOffline = false;
  feedJobs = [desktop];
  const pendingJob = {...scheduled, requisition: "new", url: scheduled.url + "/new"};
  libraryJobs = [{...scheduled, url: "https://example.org/careers/success/123"}, pendingJob];
  const before = createdTabs.length;
  const partial = await send({type: "syncFeed"});
  assert.equal(partial.added, 1);
  assert.match(partial.skipped[0], /Scheduled · Batch 1, row 1.*application listing/);
  assert.equal(createdTabs.length, before);
  const queued = await get("new");
  assert.equal(queued.status, "Queued");
  await send({type: "openJob", jobId: queued.id});
  await send({type: "setImportOnly", enabled: false});
  assert.equal((await send({type: "syncFeed"})).opened, 0);

  await send({type: "saveSearchPreferences", values: {role: " Backend ", includeUnlisted: false}});
  const {searchPreferences} = await send({type: "state"});
  assert.equal(searchPreferences.role, "Backend");
  assert.equal(searchPreferences.includeUnlisted, false);
  await chrome.storage.local.remove("setup");
  assert.equal((await send({type: "state"})).setup.complete, false);
  for (const provider of ["local", "web", "mcp", "claude"]) {
    await assert.rejects(send({type: "saveSetup", provider, complete: true, scheduleConfirmed: true}), /recurring ChatGPT/);
  }
  await chrome.storage.local.remove("setup");
  assert.deepEqual((await send({type: "state"})).setup, {provider: "chatgpt", complete: false});
  const finishSetup = {type: "saveSetup", provider: "chatgpt", complete: true, source: libraryId};
  await assert.rejects(send(finishSetup), /next run/);
  await assert.rejects(send({...finishSetup, scheduleConfirmed: true, source: "stale"}), /next run/);
  await send({...finishSetup, scheduleConfirmed: true});
  assert.deepEqual((await send({type: "state"})).setup, {provider: "chatgpt", complete: true, confirmedProvider: "chatgpt"});
  assert.deepEqual(await send({type: "setPause", paused: true}), {paused: true});
  await assert.rejects(send({type: "syncFeed"}), /Resume extension searches/);
  assert.equal((await send({type: "state"})).sync.libraryFeedId, libraryId);
  const revision=(await chrome.storage.local.get("searchRevision")).searchRevision;
  const confirm={type:"confirmSearchUpdate",provider:"chatgpt",revision};
  await assert.rejects(send({...confirm,source:"wrong"}),/destination changed/);
  await send({...confirm,source:libraryId});
  assert.equal((await chrome.storage.local.get("sourceRevisions")).sourceRevisions.chatgpt,revision);
  assert.equal((await send({type: "state"})).sync.paired, true);
  await send({type: "setPause", paused: false});
  assert.equal((await send({type: "syncFeed"})).added, 0);
  assert.equal((await send({type: "disconnectBridge"})).sync.enabled, true);
  assert.equal((await send({type: "disconnectLibrary"})).sync.enabled, false);
  await chrome.storage.local.remove("setup");
  await chrome.storage.local.set({discovery: {enabled: false, terms: ["software"]}});
  assert.deepEqual((await send({type: "state"})).setup, {provider: "chatgpt-web", complete: false});
  for (const [provider, url] of [["chatgpt-web", "https://chatgpt.com/c/example"], ["claude-web", "https://claude.ai/chat/example"]]) {
    await chrome.storage.local.set({setup: {provider, complete: false}});
    await assert.rejects(send({type: "connectWebChat", url: "https://assistant.example/chat/other"}), /selected assistant/);
    await send({type: "connectWebChat", url});
    const save = {...finishSetup, provider, source: url};
    await assert.rejects(send({type: "setAutoReopen", enabled: true, url}), /Confirm this scheduled/);
    await assert.rejects(send(save), /next run/);
    await assert.rejects(send({...save, scheduleConfirmed: true}), /Open the connected conversation/);
    openTabs = [{id: 50, url}];
    await send({...save, scheduleConfirmed: true});
    assert.equal((await send({type: "state"})).setup.confirmedProvider, provider);
    openTabs = [];
    const before = createdTabs.length;
    await assert.rejects(send({type: "syncFeed"}), /Open the connected/);
    await assert.rejects(send({type: "setAutoReopen", enabled: true, url: url + "/other"}), /Confirm this scheduled/);
    await send({type: "setAutoReopen", enabled: true, url});
    await send({type: "setPause", paused: true});
    await assert.rejects(send({type: "syncFeed"}), /Resume/);
    await send({type: "setPause", paused: false});
    await send({type: "setSync", enabled: false});
    await assert.rejects(send({type: "syncFeed"}), /Enable imports/);
    await send({type: "setSync", enabled: true});
    assert.equal(createdTabs.length, before);
    await assert.rejects(send({type: "syncFeed"}), /Reopening/);
    await assert.rejects(send({type: "syncFeed"}), /Open the connected/);
    assert.deepEqual(createdTabs.slice(before), [{url, active: false}]);
    const changed = await send({type: "connectWebChat", url: url + "-new"});
    assert.equal(changed.sync.autoReopen, false);
    assert.equal(changed.sync.health.chat, null);
    await send({type: "disconnectWebChat"});
  }
  // Preserve completed installs from before recurring setup was introduced.
  await chrome.storage.local.set({setup: {provider: "local", complete: true}});
  assert.deepEqual((await send({type: "state"})).setup, {provider: "local", complete: true});

  await send({type: "saveSetup", provider: "web", complete: true});
  assert.deepEqual((await send({type: "state"})).setup, {provider: "web", complete: true});
  await assert.rejects(send({type: "saveSetup", provider: "claude", complete: true}), /Pair your local bridge/);
  await assert.rejects(send({type: "saveSetup", provider: "chatgpt", complete: true}), /Connect your scheduled feed/);
  const chatUrl = "https://assistant.example/chat/search";
  const connected = await send({type: "connectWebChat", url: chatUrl});
  assert.equal(connected.sync.chatUrl, chatUrl);
  await assert.rejects(send({type: "setAutoReopen", enabled: true, url: chatUrl}), /Confirm this scheduled/);
  assert.equal(connected.sync.enabled, true);
  await send({type: "setPause", paused: true});
  await assert.rejects(send({type: "syncFeed"}), /Resume extension searches/);
  await send({type: "setPause", paused: false});
  await assert.rejects(send({type: "syncFeed"}), /Open the connected conversation/);
  await send({type: "setSync", enabled: false});
  await send({type: "setSync", enabled: true});
  openTabs = [{id: 50, url: chatUrl}];
  const chatJob = {company: "Example Web", title: "Engineer", requisition: "web-01", url: "https://jobs.example/web-01", applicationMethod: "manual"};
  chrome.scripting.executeScript = async () => [{result: [{publishedAt: new Date().toISOString(), jobs: [chatJob]}]}];
  await send({type: "connectLibrary", id: libraryId});
  assert.equal((await send({type: "disconnectLibrary"})).sync.enabled, true);
  assert.equal((await send({type: "disconnectBridge"})).sync.enabled, true);
  assert.deepEqual(await send({type: "syncFeed"}), {added: 1, opened: 0});
  const chatImport = (await send({type: "state"})).sync;
  assert.ok(chatImport.lastImport && chatImport.health.chat.resultAt);
  const originalResult = chatImport.health.chat.resultAt;
  await send({type: "connectLibrary", id: libraryId});
  openTabs = [];
  assert.match((await send({type: "syncFeed"})).sourceError, /Open the connected/);
  const partialSync = (await send({type: "state"})).sync;
  assert.equal(partialSync.health.chat.resultAt, originalResult);
  assert.ok(partialSync.health.chat.error);
  assert.ok(partialSync.health.library.resultAt);
  assert.equal(partialSync.health.library.error, "");
  assert.equal(partialSync.lastImport, chatImport.lastImport);
  openTabs = [{id: 50, url: chatUrl}];
  await send({type: "disconnectLibrary"});
  const savedChatJob = await get("web-01");
  await assert.rejects(send({type: "setJobScheduled", jobId: savedChatJob.id, url: chatJob.url, enabled: true}), /Check the role/);
  const manualTab = await chrome.tabs.create({url: chatJob.url, active: true});
  const manual = await send({type: "popupState", tabId: manualTab.id});
  assert.equal(manual.supported, true);
  assert.equal(manual.canSubmit, false);
  const received = [];
  const originalScript = chrome.scripting.executeScript;
  chrome.scripting.executeScript = async ({args, func}) => {
    if (!String(func).includes("fillStep")) return [];
    received.push(args[2]);
    return [{result: {filled: 1, attached: Boolean(args[2]), review: []}}];
  };
  for (const attach of [false, true]) {
    const action = {type: "fillTab", fill: true, attach, tabId: manualTab.id, expectedUrl: chatJob.url};
    assert.equal((await send(action)).filled, 1);
    assert.ok((await send({...action, expectedUrl: chatJob.url + "/other"})).blocked);
  }
  assert.equal(received[0], null);
  assert.equal(received[1].name, "Resume.pdf");
  // A manual feed item can run interactively, never from scheduled imports.
  const approved = {type: "runApplication", tabId: manualTab.id, approvedJob: savedChatJob.id,
    approvedOrigin: manual.origin, approvedUrl: chatJob.url, digest: manual.digest, attach: true};
  assert.equal(manual.canFlow, true);
  assert.match((await send({...approved, digest: "old"})).blocked, /Profile or PDF changed/);
  const actions = [];
  let scenario = "redirect";
  chrome.scripting.executeScript = async ({args, func}) => {
    if (String(func).includes("prepareStep")) {
      const seen = args[4];
      assert.equal(args[1].name, "Resume.pdf");
      if (scenario === "changed") await chrome.storage.local.set({profile: {firstName: "Different"}});
      return [{result: seen.length
        ? {signature: "finish", kind: "submit", identity: [], attached: true, filled: 0}
        : {signature: "contact", kind: "next", identity: ["email", "fullName"], filled: 2}}];
    }
    if (String(func).includes("clickStep")) {
      actions.push(args[4].kind);
      if (scenario === "redirect") manualTab.url = "https://other.example/apply";
      return [{result: {clicked: true}}];
    }
    return [];
  };
  assert.match((await send(approved)).blocked, /destination/);
  manualTab.url = chatJob.url;
  scenario = "changed";
  assert.match((await send(approved)).blocked, /Profile or PDF changed/);
  assert.deepEqual(actions, ["next"]);
  scenario = "complete";
  approved.digest = (await send({type: "popupState", tabId: manualTab.id})).digest;
  assert.equal((await send(approved)).submitted, true);
  assert.equal((await get("web-01")).status, "Needs review");
  assert.ok((await send(approved)).blocked);
  assert.deepEqual(actions, ["next", "next", "submit"]);
  const key = "application:" + manualTab.id;
  const awaiting = (await chrome.storage.session.get(key))[key];
  await send({type: "confirmed", token: awaiting.token}, {tab: manualTab, frameId: 0, url: manualTab.url});
  assert.equal((await get("web-01")).status, "Applied");
  chrome.scripting.executeScript = originalScript;
  await send({type: "jobStatus", jobId: savedChatJob.id, status: "Applied"});
  assert.deepEqual(await send({type: "syncFeed"}), {added: 0, opened: 0});
  assert.equal((await get("web-01")).status, "Applied");
  assert.equal((await send({type: "disconnectWebChat"})).sync.enabled, false);

  // Local board matches start outside sync. Selecting one must not schedule its neighbors.
  await send({type: "connectLibrary", id: libraryId});
  const fetchFeed = globalThis.fetch;
  globalThis.fetch = async url => ({ok: true, json: async () => ({jobs: url.includes("/gitlab/") ?
    [1, 2].map(id => ({id, title: "Backend Engineer", absolute_url: "https://example.org/board/" + id})) : []})});
  await chrome.storage.local.set({searchPreferences: {}, discovery: {enabled: true, terms: ["backend"]}});
  await onAlarm({name: "resume-job-search"});
  const localJob = await get("1");
  globalThis.fetch = fetchFeed;
  assert.equal(localJob.source, "board");
  assert.equal(localJob.scheduled, false);
  assert.deepEqual(localJob.runs, []);
  libraryJobs = [];
  const schedule = {type: "setJobScheduled", jobId: localJob.id, url: localJob.url, enabled: true};
  await assert.rejects(send({...schedule, url: localJob.url + "/changed"}), /Check the role/);
  await send({type: "setPause", paused: true});
  await assert.rejects(send(schedule), /paused/);
  await send({type: "setPause", paused: false});
  await send({type: "setImportOnly", enabled: true});
  await assert.rejects(send(schedule), /Import only/);
  await send({type: "setImportOnly", enabled: false});
  await send(schedule);
  await send({...schedule, enabled: false});
  assert.equal((await send({type: "syncFeed"})).opened, 0);
  await send(schedule);
  await send({type: "setQueuedAutofill", enabled: false});
  assert.deepEqual(await send({type: "syncFeed"}), {added: 0, opened: 1});
  assert.deepEqual(createdTabs.at(-1), {url: localJob.url, active: false});
  const result = await get("1");
  assert.equal(result.status, "Needs review");
  assert.equal(lastEvent(result.runs[0]).code, "employer_not_approved");
  assert.equal((await get("2")).scheduled, false);
  await send({type: "jobStatus", jobId: result.id, status: "Queued"});
  await assert.rejects(send(schedule), /already been opened/);
  assert.equal((await send({type: "syncFeed"})).opened, 0);
  // Pause an in-flight tab before it loads. It must not fill, submit or start again.
  const other = await get("2");
  await send({type: "setQueuedAutofill", enabled: true});
  await send({...schedule, jobId: other.id, url: other.url});
  assert.equal((await send({type: "syncFeed"})).opened, 1);
  await send({type: "setImportOnly", enabled: true});
  onUpdated(tabs.size, {status: "complete"}, tabs.get(tabs.size));
  assert.equal(lastEvent((await get("2")).runs[0]).code, "automation_paused");
  await send({type: "setImportOnly", enabled: false});
  onUpdated(tabs.size, {status: "complete"}, tabs.get(tabs.size));
  assert.equal(lastEvent((await get("2")).runs[0]).code, "automation_paused");

  // Local-only features must not grant approval or submit applications.
  const beforeActions=standardSubmits.length;
  const batch=JSON.stringify([{company:"Synthetic",title:"Analyst",url:"https://example.org/notes"}]);
  const record=(await send({type:"importJobs",batch})).jobs.at(-1);
  const jobId=record.id;
  const skip=await send({type:"bulk",action:"Skipped",ids:[jobId]});
  assert.equal((await send({type:"undoArchive",token:skip.undo})).changed,1);
  assert.equal((await send({type:"jobs"})).at(-1).status,"Queued");
  const close=await send({type:"bulk",action:"Closed",ids:[jobId]});
  await send({type:"jobStatus",jobId,status:"Queued"});
  assert.equal((await send({type:"undoArchive",token:close.undo})).changed,0);
  await send({type:"details",jobId,notes:"Fixture meeting",remindAt:Date.now()+10000});
  await send({type:"bookmark",jobId,enabled:true});
  await send({type:"jobStatus",jobId,status:"Applied"});
  const {appliedDate:stamp,appliedAt}= (await send({type:"jobs"})).at(-1);
  assert.ok(appliedAt>0);
  for (const value of ["Interview","Offer","Accepted"]) await send({type:"jobStatus",jobId,status:value});
  const saved=(await send({type:"jobs"})).at(-1);
  assert.equal(saved.appliedDate,stamp);
  assert.equal(saved.appliedAt,appliedAt);
  const archive=await send({type:"jobStatus",jobId,status:"Closed"});
  assert.ok(archive.undo);
  assert.equal((await send({type:"undoArchive",token:archive.undo})).changed,1);
  assert.equal((await send({type:"jobs"})).at(-1).status,"Accepted");
  assert.ok(saved.milestones.includes("Interview"));
  assert.equal(saved.bookmark,true);
  assert.equal(saved.notes,"Fixture meeting");
  assert.equal((await send({type:"bulk",action:"Skipped",ids:[jobId]})).changed,0);
  await send({type:"saveCopy",label:"Fixture copy"});
  const [copy]=await send({type:"copies"});
  assert.equal(copy.label,"Fixture copy");
  assert.equal(copy.resume,undefined);
  await send({type:"useCopy",id:copy.id});
  await send({type:"deleteCopy",id:copy.id});
  assert.deepEqual(await send({type:"copies"}),[]);
  await send({type:"limits",values:{tabLimit:1,dailyLimit:4}});
  assert.equal((await send({type:"state"})).sync.dailyLimit,4);
  assert.equal(standardSubmits.length,beforeActions);

  // A repaired requisition must reopen at its saved URL after the tracked tab closes.
  const legacy = {company: "Fixture", title: "Engineer", requisition: "test-01"};
  const listing = "https://jobs.example.org/fixture";
  const repaired = (await send({type: "importJobs", batch: JSON.stringify([legacy])})).jobs.at(-1);
  await send({type: "addListingUrl", jobId: repaired.id, url: listing});
  const open = {type: "openJob", jobId: repaired.id};
  await send(open);
  const firstTab = tabs.size;
  const trackedKey = "application:" + firstTab;
  assert.deepEqual(createdTabs.at(-1), {url: listing, active: true});
  assert.equal((await chrome.storage.session.get(trackedKey))[trackedKey].jobId, repaired.id);
  onRemoved(firstTab);
  await send(open);
  assert.equal((await chrome.storage.session.get(trackedKey))[trackedKey], undefined);
  assert.equal(tabs.size, firstTab + 1);
  assert.deepEqual(createdTabs.at(-1), {url: listing, active: true});

  await assert.rejects(send({type:"savePortals",hosts:["www.linkedin.com.example.org"]}),/supported/);
  await send({type:"savePortals",hosts:["www.linkedin.com"]});
  await send({type:"saveBoards",value:"greenhouse test Fixture"});
  await chrome.storage.local.set({discovery:{enabled:true,terms:["backend"]},searchPreferences:{}});
  openTabs=[{id:812,url:"https://www.linkedin.com/jobs/search/"}];
  const leadUrl="https://www.linkedin.com/jobs/view/4102/";
  chrome.scripting.executeScript=async()=>[{result:[{id:4102,company:"Test",title:"Backend Engineer",absolute_url:leadUrl}]}];
  let unblock;
  const started=new Promise(resolve=>{
    globalThis.fetch=()=>new Promise(done=>{unblock=done;resolve();});
  });
  const pendingSearch=onAlarm({name:"resume-job-search"});
  await started;
  assert.ok((await chrome.storage.session.get("scanProgress")).scanProgress.started);
  await assert.rejects(send({type:"scanSources"}),/already in progress/);
  await send({type:"setPause",paused:true});
  await assert.rejects(send({type:"scanSources"}),/Resume/);
  unblock({ok:true,json:async()=>({jobs:[]})});
  await pendingSearch;
  assert.equal((await chrome.storage.session.get("scanProgress")).scanProgress,undefined);
  assert.equal((await chrome.storage.local.get("reviewLeads")).reviewLeads,undefined);
  await send({type:"setPause",paused:false});
  globalThis.fetch=async()=>({ok:true,json:async()=>({jobs:[]})});
  assert.equal((await send({type:"scanSources"})).completed,true);
  assert.equal((await chrome.storage.session.get("scanProgress")).scanProgress,undefined);
  const state=await chrome.storage.local.get(["searchReports","reviewLeads"]);
  assert.equal(state.searchReports[0].counts.review,1);
  assert.equal(state.reviewLeads[0].job.url,leadUrl);
  assert.equal(state.searchReports[0].sources.find(s=>s.portal).newLeads,1);
  await send({type:"scanSources"});
  assert.equal((await chrome.storage.local.get("searchReports")).searchReports[0].sources.find(s=>s.portal).newLeads,0);
  const dismissedUrl="https://www.linkedin.com/jobs/view/4103/";
  const appliedUrl="https://www.linkedin.com/jobs/view/4104/";
  chrome.scripting.executeScript=async()=>[{result:[leadUrl,dismissedUrl,appliedUrl].map((absolute_url,i)=>({
    id:4102+i,company:"Test",title:"Backend Engineer",absolute_url
  }))}];
  await send({type:"scanSources"});
  await send({type:"reviewLead",url:dismissedUrl,track:false});
  await send({type:"reviewLead",url:appliedUrl,applied:true});
  const appliedLead=(await send({type:"jobs"})).find(j=>j.url===appliedUrl);
  assert.equal(appliedLead.status,"Applied");
  assert.ok(appliedLead.appliedDate);
  assert.equal(appliedLead.scheduled,false);
  await send({type:"scanSources"});
  const rescanned=await chrome.storage.local.get(["reviewLeads","searchReports"]);
  assert.deepEqual(rescanned.reviewLeads.map(row=>row.job.url),[leadUrl]);
  assert.equal(rescanned.searchReports[0].counts.review,1);
  const boardLead={site:"Fixture",job:{url:"https://example.org/board"}};
  await chrome.storage.local.set({reviewLeads:[...state.reviewLeads,boardLead]});
  await send({type:"savePortals",hosts:["www.linkedin.com","www.naukri.com"]});
  assert.equal((await chrome.storage.local.get("reviewLeads")).reviewLeads.length,2);
  assert.equal((await send({type:"jobs"})).some(j=>j.url===leadUrl),false);
  await send({type:"reviewLead",url:leadUrl,track:true});
  const lead=(await send({type:"jobs"})).at(-1);
  assert.equal(lead.status,"Needs review");
  assert.equal(lead.applicationMethod,"manual");
  assert.equal(lead.scheduled,false);
  await assert.rejects(send({type:"setJobScheduled",jobId:lead.id,url:lead.url,enabled:true}));
  await assert.rejects(send({type:"reviewLead",url:leadUrl,track:true}),/expired/);
  await chrome.storage.local.set({reviewLeads:[...state.reviewLeads,boardLead]});
  await send({type:"savePortals",hosts:["www.naukri.com"]});
  assert.deepEqual((await chrome.storage.local.get("reviewLeads")).reviewLeads,[boardLead]);
  globalThis.fetch=fetchFeed;
  chrome.scripting.executeScript=async options=>{
    if (String(options.func).includes("observeActions")) observations.push(options.args);
    return [];
  };
  await send({type:"openJob",jobId:lead.id});
  const leadTab=tabs.get(tabs.size);
  onUpdated(leadTab.id,{status:"complete"},leadTab);
  await send({type:"state"});
  assert.deepEqual(observations.at(-1),[lead.url,"Tracker",false]);
  // Same-tab redirect, opener tab and a second hop without openerTabId.
  const destination="https://another.example.net/wizard/2?private=secret";
  const navigate=(id,url)=>onUpdated(id,{status:"complete"},{id,url});
  const route=async id=>(await chrome.storage.session.get("observation:"+id))["observation:"+id];
  const observationStart=observations.length;
  navigate(leadTab.id,destination);
  onCreated({id:201,openerTabId:leadTab.id});
  navigate(201,destination);
  onTarget({sourceTabId:201,tabId:202});
  navigate(202,"https://jobs.lever.co/team/posting");
  navigate(203,destination);
  onCreated({id:204,openerTabId:scheduledTab.id});
  navigate(204,destination);
  onCreated({id:205,openerTabId:99});
  navigate(205,destination);
  await send({type:"state"});
  assert.deepEqual(observations.slice(observationStart),[
    [destination,"Tracker",true],[destination,"Tracker",true],
    ["https://jobs.lever.co/team/posting","Tracker",false],
    [destination,"Daily run",true],[destination,"Job site",true]
  ]);
  assert.equal((await route(leadTab.id)).via,"same tab");
  const child=await route(202);
  assert.deepEqual(child,{source:"Tracker",start:"LinkedIn",via:"new tab",until:child.until});
  assert.equal((await chrome.storage.session.get("application:202"))["application:202"],undefined);
  assert.equal(await route(203),undefined);
  await chrome.storage.session.set({"observation:202":{...child,until:Date.now()-1}});
  onCreated({id:206,openerTabId:202});
  navigate(206,destination);
  onRemoved(201);
  await send({type:"state"});
  assert.equal(await route(201),undefined);
  assert.equal(await route(206),undefined);
});
