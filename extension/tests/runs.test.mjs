import assert from "node:assert/strict";
import test from "node:test";
import {reviewGroups, reviewText, activityCsv, addEvent, addRun, applicationActivity, canInterrupt, lastEvent, normalizeRuns} from "../runs.mjs";
import {mergeJobs, normalizeJob} from "../model.mjs";

test("activity strips contact-like field labels and exports one row per event", () => {
  const job = normalizeJob({company: "=Example", title: "Engineer", requisition: "TEST-1"});
  const {id, change} = addRun(job, "Scheduled", {stage: "open", state: "Running", code: "tab_opened", detail: "Tab opened."});
  Object.assign(job, change, addEvent({...job, ...change}, id, {
    stage: "validation", state: "Needs review", code: "required_fields_unanswered",
    detail: "A required field needs review.", fields: ["Current CTC", "email sample@example.org", "Call +919876543210"]
  }));
  const run = job.runs[0];
  assert.deepEqual(lastEvent(run).fields, ["Current CTC", "email [email]", "Call [number]"]);
  assert.equal(canInterrupt(run), false);
  const csv = activityCsv([job]);
  assert.match(csv, /"'=Example"/);
  assert.match(csv, /"tab_opened"/);
  assert.match(csv, /"required_fields_unanswered"/);
  assert.doesNotMatch(csv, /sample@example.org|9876543210/);
  assert.equal(csv.trim().split("\r\n").length, 3);
});

test("restoring activity into an already tracked requisition keeps both histories and preserves its status", () => {
  const base = normalizeJob({company: "Example", title: "Engineer", requisition: "TEST-2", status: "Applied"});
  const entry = {stage: "confirmation", state: "Needs review", code: "confirmation_timeout", detail: "No receipt."};
  const original = {...base, ...addRun(base, "Scheduled", entry).change};
  const incoming = {...base, status: "Queued", ...addRun(base, "Approved", entry).change};
  const merged = mergeJobs([original], [incoming, incoming]);
  assert.equal(merged.jobs[0].status, "Applied");
  assert.equal(merged.jobs[0].runs.length, 2);
  assert.deepEqual(normalizeRuns(merged.jobs[0].runs), merged.jobs[0].runs);
});

test("the activity list shows one row per application and keeps repeated attempts underneath", () => {
  const role = {company: "CARS24", title: "Builder - Product Engineering", status: "Needs review"};
  const application = normalizeJob({...role, requisition: "TEST-3"});
  const otherRole = normalizeJob({...role, requisition: "TEST-4"});
  const attempt = (job, mode, time, state) => Object.assign(job, addRun(job, mode, {
    stage: "validation", state, code: "required_fields_unanswered", detail: "A required field needs review."
  }, `2026-12-15T${time}:00+05:30`).change);
  attempt(application, "Scheduled", "11:08", "Failed");
  attempt(application, "Manual", "11:49", "Needs review");
  attempt(application, "Manual", "11:50", "Needs review");
  attempt(otherRole, "Manual", "11:55", "Awaiting confirmation");
  const grouped = applicationActivity([application, otherRole]);
  assert.deepEqual(grouped.map(row => [row.job.requisition, row.status, row.attempts.length]), [
    ["TEST-4", "Awaiting confirmation", 1], ["TEST-3", "Needs review", 3]
  ]);
  assert.deepEqual(grouped[1].attempts.map(run => run.id), application.runs.map(run => run.id).reverse());
  assert.equal(activityCsv([application]).trim().split("\r\n").length, 4);

  application.status = "Applied";
  assert.equal(applicationActivity([application])[0].status, "Applied");
});

test("review groups preserve sync identity and historical stops after confirmation", () => {
  const batchId = crypto.randomUUID();
  const event = {stage: "form", state: "Failed", code: "form_read_failed", detail: "Cannot read form."};
  const job = normalizeJob({company: "Example", title: "Engineer", requisition: "TEST"});
  for (const group of [batchId, batchId, undefined]) Object.assign(job, addRun(job, "Scheduled", event, undefined, group).change);
  Object.assign(job, addEvent(job, job.runs[0].id, {...event, state: "Confirmed", stage: "confirmation", code: "employer_confirmed"}));
  const groups = reviewGroups([normalizeJob(job)]);
  assert.equal(groups.length, 2);
  const report = reviewText(groups.find(group => group.key === batchId).entries);
  assert.match(report, /form_read_failed \(2\)/);
  assert.match(report, /latest outcome: Confirmed/);
});
