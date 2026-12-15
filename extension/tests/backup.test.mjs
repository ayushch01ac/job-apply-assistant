import assert from "node:assert/strict";
import test from "node:test";
import {decryptBackup, encryptBackup, restoreBackup} from "../backup.mjs";
import {normalizeJob} from "../model.mjs";
import {addRun} from "../runs.mjs";

const passphrase = "fixture passphrase only";
const resume = {name: "Fixture.pdf", data: Buffer.from("%PDF-1.0 fixture").toString("base64")};
const profile = {firstName: "Fixture", email: "candidate@example.net", country: "India"};

test("encrypted backup moves résumé, profile, statuses and history without copying authority", async () => {
  const job = normalizeJob({company: "Example", title: "Backend Engineer", requisition: "TEST-82",
    status: "Applied", appliedDate: "2026-12-15", scheduled: true});
  const run = addRun(job, "Manual", {stage: "confirmation", state: "Confirmed",
    code: "employer_confirmed", detail: "Receipt verified."});
  const snapshot = {jobs: [{...job, ...run.change}], profile, resume, approvedEmployers: [{origin: "https://example.net"}],
    pairingToken: "private-pairing-token", sync: {enabled: true, resumeConsent: true}};
  const encrypted = await encryptBackup(snapshot, passphrase);
  assert.doesNotMatch(encrypted, /Fixture|candidate@example|Backend Engineer|private-pairing/);
  await assert.rejects(decryptBackup(encrypted, "wrong passphrase"), /could not be opened/);
  const decrypted = await decryptBackup(encrypted, passphrase);
  assert.deepEqual(Object.keys(decrypted).sort(), ["jobs", "profile", "resume"]);

  const restored = restoreBackup({jobs: [], profile: undefined}, decrypted);
  assert.equal(restored.added, 1);
  assert.equal(restored.values.jobs[0].status, "Applied");
  assert.equal(restored.values.jobs[0].appliedDate, "2026-12-15");
  assert.equal(restored.values.jobs[0].runs[0].id, run.id);
  assert.equal(restored.values.jobs[0].scheduled, false);
  assert.equal(restored.values.jobs[0].launched, true);
  assert.equal(restored.values.profile.email, profile.email);
  assert.deepEqual(restored.values.resume, resume);
  assert.deepEqual(Object.keys(restored.values).sort(), ["jobs", "profile", "resume"]);

  const existing = {jobs: [{...job, status: "Closed"}], profile: {email: "different@example.net"}, resume};
  const second = restoreBackup(existing, decrypted);
  assert.equal(second.duplicates, 1);
  assert.equal(second.values.jobs[0].status, "Closed");
  assert.equal(second.values.profile.email, "different@example.net");
  assert.equal(second.values.profile.firstName, "Fixture");
  assert.equal(Object.hasOwn(second.values, "resume"), false);
});
