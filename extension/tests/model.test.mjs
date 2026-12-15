import assert from "node:assert/strict";
import test from "node:test";
import {defaultProfile, mergeJobs, normalizeJob, parseBatch, portal, portalJobId, todayLocal, webUrl} from "../model.mjs";

const original = {company: "Example", title: "Engineer", requisition: "R-1234", status: "Applied",
  url: "https://careers.example.com/jobs/R-1234"};

test("the shipped profile contains no candidate answers", () => {
  assert.ok(Object.values(defaultProfile).every(value => value === ""));
});

test("import does not reopen an applied or a closed role", () => {
  const {jobs} = mergeJobs([], [original,
    {company: "Example Two", title: "Java Engineer", requisition: "2345", aliases: ["3456"], status: "Applied"},
    {company: "Example Three", title: "Java Engineer", requisition: "4567", status: "Closed"}
  ]);
  const update = mergeJobs(jobs, [
    {...original, status: "Queued", url: original.url + "?utm_source=example"},
    {company: "Example Two", title: "Java Engineer", requisition: "3456"},
    {company: "Example Three", title: "Java Engineer", requisition: "4567"}
  ]);
  assert.equal(update.added, 0);
  assert.equal(update.duplicates, 3);
  assert.equal(update.jobs.find(job => job.company === "Example Three").status, "Closed");
  assert.equal(update.jobs.find(job => job.requisition === original.requisition).status, "Applied");
});

test("unrelated employers can reuse a requisition number", () => {
  const {jobs} = mergeJobs([], [
    {company: "A", title: "Engineer", requisition: "25"},
    {company: "B", title: "Engineer", requisition: "25"}
  ]);
  assert.equal(jobs.length, 2);
});

test("batch accepts chat JSON, TSV and tracker backups", () => {
  const job = {...original, status: "Queued"};
  assert.deepEqual(parseBatch("```json\n" + JSON.stringify([job]) + "\n```"), [job]);
  assert.deepEqual(parseBatch(JSON.stringify({version: 1, jobs: [job]})), [job]);
  const [row] = parseBatch("Company\tRole\tLocation\tRequisition\tApply URL\nA\tEngineer\tIndia\tA1\thttps://careers.example.org/jobs/1");
  assert.equal(row.requisition, "A1");
  assert.throws(() => parseBatch("bad batch"), /tab-separated/);
});

test("portal support is restricted to the exact ATS hostname suffix", () => {
  assert.equal(portal("https://boards.greenhouse.io/example/jobs/100"), "Greenhouse");
  assert.equal(portal("https://boards.greenhouse.io.example.org/jobs/100"), "");
  assert.equal(portalJobId("https://company.wd5.myworkdayjobs.com/en-US/jobs/job/example/title_R-111652/apply"), "R-111652");
  assert.equal(portalJobId("https://example.keka.com/careers/applyjob/101"), "101");
  assert.equal(webUrl("javascript:alert(1)"), null);
  assert.throws(() => normalizeJob({company: "A", title: "B", url: "https://user:pwd@example.org"}), /valid HTTPS/);
  assert.throws(() => normalizeJob({company: "A", title: "B", url: "https://a.keka.com/careers/success/20"}), /application listing/);
});

test("CARS24 recognizes the exact application host, path and a single requisition", () => {
  const url = "https://careers.cars24.com/builder-product-engineering/?id=a6ab76560e7634";
  assert.equal(portal(url), "CARS24");
  assert.equal(portalJobId(url), "a6ab76560e7634");
  assert.equal(portalJobId(url + "&id=a6aba01facdf49"), "");
  assert.equal(portalJobId("https://careers.cars24.com/?id=a6ab76560e7634"), "");
  assert.equal(portal(url.replace("cars24.com", "cars24.com.example.net")), "");
});

test("application dates use the candidate's local time zone", () => {
  const instant = new Date("2026-12-14T19:00:00Z");
  assert.equal(todayLocal(instant, "Asia/Kolkata"), "2026-12-15");
  assert.equal(todayLocal(instant, "America/New_York"), "2026-12-14");
});
