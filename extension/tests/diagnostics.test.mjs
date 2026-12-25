import test from "node:test";
import assert from "node:assert/strict";
import {jobSitePage,actionCounts,fieldCounts,site,scanCounts,runCounts,report,retention} from "../diagnostics.mjs";

test("the rolling window excludes events exactly 20 days old, even before cleanup",()=>{
  const now=Date.UTC(2030,0,21);
  const event={at:Date.UTC(2030,0,1),group:"Tracker",version:"1",counts:{"skip salary":1}};
  assert.equal(retention,now-event.at);
  assert.match(report([event],now),/No diagnostic events/);
  const text=report([event,{...event,at:event.at+1},{...event,at:now,version:"2",counts:{"skip stack":3}}],now);
  assert.match(text,/skip salary 1/);
  assert.match(text,/Unseen in preceding version sample · Tracker · skip stack/);
  assert.ok(text.indexOf("skip stack")<text.indexOf("skip salary"));
});

test("field, scan, site and failure dimensions discard arbitrary text",()=>{
  assert.equal(site("https://www.linkedin.com/jobs/123"),"LinkedIn");
  assert.equal(site("https://notnaukri.com/private"),"Other");
  assert.equal(site("https://fixture.myworkdayjobs.com/secret"),"Workday");
  assert.deepEqual(fieldCounts([{key:"email",control:"private",outcome:"edited",value:"private"},
    {key:"private",outcome:"edited"},{key:"email",outcome:"private"}]),{"field edited email input":1});
  assert.deepEqual(runCounts("Failed","private"),{"failed other":1});
  assert.deepEqual(runCounts("Awaiting confirmation","submission_result_unknown"),{"review submission_result_unknown":1});
  assert.deepEqual(runCounts("Confirmed","employer_confirmed"),{confirmed:1});
  assert.deepEqual(scanCounts({total:3,added:1,failed:0,counts:{role:2,private:1}}),
    {rows:3,added:1,unavailable:0,scans:1,"search role":2});
});

test("user actions are fixed categories, separate from receipts and verified failures",()=>{
  for (const name of ["next","apply","review","back","submit","upload"])
    assert.deepEqual(actionCounts(name),{["manual click "+name]:1});
  assert.deepEqual(actionCounts("private.pdf"),{});
  assert.deepEqual(actionCounts(["next"]),{});
  const counts={...actionCounts("resumeSelected"),...actionCounts("submit"),
    ...fieldCounts([{key:"unknown",control:"radio",outcome:"changed",value:"private"}])};
  const text=report([{version:"2",group:"Workday",at:100,counts}],101);
  assert.match(text,/Workday · User actions · manual resumeSelected 1, manual click submit 1, field changed unknown radio 1/);
  assert.match(text,/No issues recorded/);
  assert.doesNotMatch(text,/private|confirmed 1/);
});

test("direct observation only recognizes HTTPS job pages on supported hosts",()=>{
  for (const page of ["www.linkedin.com/jobs/search/","www.naukri.com/job-listings-a-123",
    "example.wd1.myworkdayjobs.com/en-US/careers/job/123/apply","jobs.eu.lever.co/example",
    "company.keka.com/careers/applyjob/12","jobs.ashbyhq.com/team/role","boards.greenhouse.io/company",
    "jobs.smartrecruiters.com/team"]) assert.ok(jobSitePage("https://"+page),page);
  for (const page of ["https://www.linkedin.com/feed/","https://www.naukri.com/profile",
    "http://www.linkedin.com/jobs/","https://jobs.lever.co.example.org/x","https://example.keka.com/payroll",
    "https://notmyworkdayjobs.com/job/1","https://user@jobs.ashbyhq.com/x","https://example.com/apply"])
    assert.equal(jobSitePage(page),false,page);
});

test("the combined report includes recent outcomes and redirected actions without exposing job data",()=>{
  const now=Date.UTC(2030,0,21);
  const job={discoveredAt:now-1000,company:"private",url:"https://private.example.org/secret",
    source:"private",status:"Interview",appliedDate:"2030-01-20",runs:[]};
  const events=[{version:"2",at:now,group:"Other · Daily run · new tab from LinkedIn",counts:actionCounts("next")}];
  const summary=report(events,now,[job,{...job,discoveredAt:now-retention}]);
  assert.match(summary,/Discovered 1 · Applied 1 · Interviews 1/);
  assert.match(summary,/Daily run · new tab from LinkedIn · User actions · manual click next 1/);
  assert.doesNotMatch(summary,/private|secret|https:/);
  assert.doesNotMatch(report([],now,[job],now-1),/Tracker outcomes/);
});
