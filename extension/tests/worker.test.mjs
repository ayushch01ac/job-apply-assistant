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
  let onUpdated;
  let onAlarm;
  const cars24Injections = [];
  const standardFills = [];
  const standardSubmits = [];
  const createdTabs = [];
  const tabs = new Map();
  globalThis.chrome = {
    runtime: {
      getURL: path => `chrome-extension://fixture/${path}`,
      onMessage: {addListener: listener => { onMessage = listener; }},
      onStartup: {addListener() {}},
      onInstalled: {addListener() {}}
    },
    storage: {local: store(), session: store()},
    permissions: {async contains() { return true; }},
    alarms: {async get() { return null; }, async create() {}, async clear() {}, onAlarm: {addListener(listener) { onAlarm = listener; }}},
    tabs: {
      async create({url, active}) {
        createdTabs.push({url, active});
        const tab = {url, id: tabs.size + 1};
        tabs.set(tab.id, tab);
        return tab;
      },
      async get(id) { return tabs.get(id); },
      onUpdated: {addListener(listener) { onUpdated = listener; }},
      onRemoved: {addListener() {}}
    },
    scripting: {
      async executeScript(options) {
        if (options.args?.length === 5 && typeof options.args[4] === "boolean") {
          standardFills.push(options.args);
          return [{result: {filled: 3, review: [], attached: Boolean(options.args[2])}}];
        }
        if (options.args?.length === 3) {
          standardSubmits.push(options.args);
          return [{result: {clicked: true}}];
        }
        if (options.args?.length === 5 && options.args[4] === "https://careers.cars24.com") {
          cars24Injections.push(options);
          return [{result: {filled: 3, review: ["Upload résumé", "Personal data consent"], attached: false}}];
        }
        if (options.args?.length === 4 && typeof options.args[3] === "boolean") {
          return [{result: {filled: 2, review: [], attached: Boolean(options.args[2])}}];
        }
        if (options.args?.length === 4 && typeof options.args[3] === "string") {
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
  const token = "a".repeat(64);
  globalThis.fetch = async (url, options) => ({
    ok: true,
    async text() {
      assert.equal(url, "http://127.0.0.1:43117/v1/shortlist");
      assert.equal(options.headers.Authorization, "Bearer " + token);
      return JSON.stringify({format: "job-apply-assistant/v1", batches: [{publishedAt: new Date().toISOString(), jobs: feedJobs}]});
    }
  });
  await import("../worker.mjs");
  const ui = {url: "chrome-extension://fixture/dashboard.html"};
  const send = (input, sender = ui) => new Promise((resolve, reject) =>
    onMessage(input, sender, reply => reply.ok ? resolve(reply.result) : reject(new Error(reply.error))));
  assert.deepEqual((await send({type: "state"})).jobs, []);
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

  await assert.rejects(send({type: "setSync", enabled: true}), /Connect the local bridge/);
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

  const cars24 = {company: "CARS24", title: "Builder - Product Engineering", requisition: "a6ab76560e7634",
    url: "https://careers.cars24.com/builder-product-engineering/?id=a6ab76560e7634"};
  feedJobs = [cars24];
  await send({type: "syncFeed"});
  assert.equal(lastEvent((await get(cars24.requisition)).runs[0]).code, "cars24_autofill_not_enabled");
  assert.equal(cars24Injections.length, 0);

  // Reloading an unpacked extension clears tab session context, while the local queue survives.
  await chrome.storage.session.remove("application:6");
  const carsPopup = await send({type: "popupState", tabId: 6});
  assert.equal(carsPopup.supported, true);
  assert.equal(carsPopup.canEnableCars24, true);
  assert.equal(carsPopup.job.company, "CARS24");
  assert.equal(carsPopup.canSubmit, false);
  await send({type: "enableCars24", tabId: 6});
  assert.equal(cars24Injections.length, 1);
  assert.equal(cars24Injections[0].args[3], null);
  assert.deepEqual(lastEvent((await get(cars24.requisition)).runs.at(-1)).fields, ["Upload résumé", "Personal data consent"]);

  const another = {...cars24, requisition: "a6aba01facdf49", url: cars24.url.replace(cars24.requisition, "a6aba01facdf49")};
  feedJobs = [another];
  await send({type: "syncFeed"});
  onUpdated(7, {status: "complete"}, tabs.get(7));
  const ready = await get(another.requisition);
  assert.equal(cars24Injections.length, 2);
  assert.equal(cars24Injections[1].args[3], null);
  assert.equal(ready.status, "Needs review");
  assert.equal(lastEvent(ready.runs[0]).code, "required_fields_unanswered");
  await send({type: "disableCars24"});
  assert.equal((await send({type: "state"})).sync.cars24Autofill, false);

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
  assert.equal((await send({type: "disconnectBridge"})).sync.paired, false);
  await assert.rejects(send({type: "syncFeed"}), /Connect the local bridge/);
});
