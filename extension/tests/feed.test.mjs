import assert from "node:assert/strict";
import test from "node:test";
import {downloadFeed, downloadLibraryFeed, feedJobs, feedUrl, libraryFeedId} from "../feed.mjs";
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

test("the scheduled feed targets one ChatGPT Library file and accepts a six-job batch", async () => {
  const id = "libfile_" + "b".repeat(32);
  assert.equal(libraryFeedId(`https://chatgpt.com/library?file_id=${id}&account_id=personal`), id);
  assert.equal(libraryFeedId(`https://unrelated.example/library?file_id=${id}`), "");
  const jobs = Array.from({length: 6}, (_, index) => ({...job, requisition: String(index + 1)}));
  const result = await downloadLibraryFeed(id, async (url, options) => {
    assert.equal(url, `https://chatgpt.com/api/library/files/${id}/download`);
    assert.equal(options.credentials, "include");
    assert.equal(options.headers, undefined);
    return {ok: true, text: async () => JSON.stringify(feed([batch(new Date().toISOString(), jobs)]))};
  });
  assert.deepEqual(result, jobs);
});

test("email invitations retain their source and manual route across feed imports", () => {
  const email = {...job, applicationMethod: "email", url: "https://example.org/hiring/101"};
  const [incoming] = feedJobs(feed([batch(new Date(now).toISOString(), [email])]), now);
  const {jobs} = mergeJobs(mergeJobs([], [job]).jobs, [incoming]);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].applicationMethod, "email");
  assert.equal(jobs[0].url, email.url);
});

test("a sign-in listing keeps its manual route when imported into the tracker", () => {
  const manual = {...job, applicationMethod: "manual", url: "https://jobs.example.org/listings/123"};
  const [incoming] = feedJobs(feed([batch(new Date(now).toISOString(), [manual])]), now);
  const [saved] = mergeJobs([], [incoming]).jobs;
  assert.equal(saved.applicationMethod, "manual");
  assert.equal(saved.url, manual.url);
  assert.equal(saved.status, "Queued");
});

test("only recent valid reports count for search freshness, including zero matches", () => {
  const dates = [];
  const recent = "2026-12-15T05:30:00Z";
  const empty = "2026-12-15T05:45:00Z";
  const incoming = feedJobs(feed([
    batch(recent, [job]), batch(empty, []), batch("invalid", []),
    batch("2026-12-07T05:30:00Z", []), batch("2026-12-16T06:00:00Z", []),
    batch(recent, [job, job, job, job]), batch(recent, [{url: "http://example.org"}])
  ]), now, 3, undefined, date => dates.push(date));
  assert.deepEqual(incoming, [job]);
  assert.deepEqual(dates, [Date.parse(recent), Date.parse(empty)]);
});

test("a split 20-job Library run imports once and preserves existing applications",async()=>{
  const rows=Array.from({length:20},(_,i)=>({...job,requisition:String(i+100),url:"https://example.org/job/"+i}));
  const batches=[0,6,12,18].map(i=>batch(new Date().toISOString(),rows.slice(i,i+6)));
  const data=await downloadLibraryFeed("libfile_"+"a".repeat(32),async()=>({ok:true,text:async()=>JSON.stringify(feed(batches))}));
  const history=mergeJobs([],[{...rows[0],status:"Applied",appliedDate:"2026-01-01"}]).jobs;
  const result=mergeJobs(history,data);
  assert.equal(result.added,19);
  assert.equal(result.jobs[0].status,"Applied");
  assert.equal(result.jobs[0].appliedDate,"2026-01-01");
  assert.equal(mergeJobs(result.jobs,data).added,0);
  assert.equal(feedJobs(feed([batch(new Date().toISOString(),rows)]),Date.now(),6).length,0);
});
