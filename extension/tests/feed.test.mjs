import assert from "node:assert/strict";
import test from "node:test";
import {downloadFeed, feedJobs, feedUrl} from "../feed.mjs";
import {mergeJobs} from "../model.mjs";

const now = Date.parse("2026-12-15T06:00:00Z");
const job = {company: "Example", title: "Backend Engineer", location: "Gurugram", requisition: "101", url: "https://example.keka.com/careers/applyjob/101"};
const batch = (date, jobs) => ({publishedAt: date, jobs});
const feed = batches => ({format: "job-apply-assistant/v1", batches});

test("feed admits recent job metadata and strips statuses and personal fields", () => {
  const data = feed([
    batch("2026-12-07T05:30:00Z", [{...job, requisition: "old"}]),
    batch("2026-12-15T05:30:00Z", [{...job, status: "Applied", email: "nobody@example.com"},
      {...job, url: "javascript:alert(1)"}, {title: "Malformed", url: job.url}]),
    batch("2026-12-17T05:30:00Z", [{...job, requisition: "future"}])
  ]);
  const incoming = feedJobs(data, now);
  assert.deepEqual(incoming, [job]);
  const first = mergeJobs([], incoming);
  const second = mergeJobs(first.jobs, incoming);
  assert.equal(first.added, 1);
  assert.equal(second.added, 0);
  assert.equal(second.jobs[0].status, "Queued");
});

test("the local bridge request sends only its pairing token and rejects unexpected HTML", async () => {
  const token = "f".repeat(64);
  await assert.rejects(downloadFeed(token, async (url, options) => {
    assert.equal(url, feedUrl);
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    return {ok: true, text: async () => "<!doctype html>"};
  }), /invalid response/);
  await assert.rejects(downloadFeed(token, async () => ({status: 401})), /Pair again/);
  assert.throws(() => feedJobs({jobs: []}, now), /valid shortlist/);
});
