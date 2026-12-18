import test from "node:test";
import assert from "node:assert/strict";
import {flowDestination, runSteps} from "../flow.mjs";

test("one-time authorization stays with an exact URL or the same tenant and posting", () => {
  const check = (url, page) => flowDestination({url, applicationMethod: "manual"}, new URL(page));
  const base = "https://company.wd3.myworkdayjobs.com/jobs/job/City/Engineer_R123";
  assert(check(base, base + "/apply/autofillWithResume"));
  assert(!check(base, base.replace("R123", "R124")));
  assert(!check(base, base.replace("/jobs/", "/other/")));
  const linkedin = "https://www.linkedin.com/jobs/view/123/";
  assert(check(linkedin, linkedin + "?trackingId=abc"));
  assert(!check(linkedin, linkedin + "?currentJobId=456"));
  const naukri = "https://www.naukri.com/job-listings-example-123456789";
  assert(check(naukri, naukri + "?src=search"));
  assert(!check(naukri, naukri + "1"));
  assert(!check("https://example.org/jobs#1", "https://example.org/jobs#2"));
  assert(!check(base, base.replace("company.", "other.")));
  const simple = "https://example.org/apply?job=7";
  assert(check(simple, simple + "&step=2"));
  assert(!check(simple, "https://example.org/apply?job=8&step=2"));
  assert(!flowDestination({url: base, applicationMethod: "email"}, new URL(base)));
});

const contact = {kind: "next", signature: "a", identity: ["fullName", "email"]};
const pdf = {kind: "next", signature: "b", identity: [], attached: true};
const review = {kind: "submit", signature: "c", identity: [], attachApproved: true};
async function simulate(steps, action = {clicked: true}) {
  const clicks = [];
  const result = await runSteps(() => steps.shift() ?? {waiting: true}, step => {
    clicks.push(step.kind);
    return action;
  }, async () => {});
  return {clicks, result};
}

test("waits for rendering and combines verified contacts and a PDF across steps", async () => {
  assert.deepEqual(await simulate([contact, {waiting: true}, pdf, review]),
    {clicks: ["next", "next", "submit"], result: {submitted: true}});
});

test("does not submit after a repeated, missing, invalid, or incomplete step", async () => {
  for (const steps of [[contact, contact], [contact], [contact, {blocked: "captcha"}],
    [contact, review], [pdf, review], [review]]) {
    const {clicks, result} = await simulate(steps);
    assert(!clicks.includes("submit"));
    assert.ok(result.blocked);
  }
  const uncertain = await simulate([{...contact, kind: "submit"}], {uncertain: true});
  assert.deepEqual(uncertain.clicks, ["submit"]);
  assert.match(uncertain.result.reason, /Do not retry/);
});
