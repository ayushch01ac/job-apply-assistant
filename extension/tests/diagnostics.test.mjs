import test from "node:test";
import assert from "node:assert/strict";
import {fieldCounts,site,scanCounts,runCounts,report,retention} from "../diagnostics.mjs";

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
