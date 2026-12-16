import assert from "node:assert/strict";
import test from "node:test";
import {findResumeJobs, nextSearch, resumeTerms} from "../resume-discovery.mjs";

test("the next search uses two local slots, including across midnight", () => {
  for (const [hour, minute, day, nextHour, nextMinute] of [[9, 0, 1, 12, 30], [12, 30, 1, 18, 0], [18, 0, 2, 12, 30]]) {
    assert.equal(nextSearch(new Date(2026, 11, 1, hour, minute)), new Date(2026, 11, day, nextHour, nextMinute).getTime());
  }
});

test("different résumés select different public jobs and outages allow partial results", async () => {
  const fetcher = async url => {
    if (!url.includes("/gitlab/")) throw Error();
    return {ok: true, json: async () => ({jobs: ["Product Manager", "Backend Engineer"].map((title, i) =>
      ({id: i + 1, absolute_url: "https://example.org/" + i, title}))})};
  };
  for (const role of ["Product Manager", "Backend Engineer"]) {
    const terms = resumeTerms(role + " | contact candidate@example.org");
    assert.ok(!terms.includes("candidate"));
    const {jobs, failed} = await findResumeJobs(terms, fetcher);
    assert.deepEqual(jobs.map(j => j.title), [role]);
    assert.equal(failed, 5);
    assert.deepEqual((await findResumeJobs(terms, fetcher, jobs)).jobs, []);
  }
});
