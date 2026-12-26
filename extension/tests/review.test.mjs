import {reviewDetails} from "../discovery-view.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {activeReview,mergeReview} from "../review.mjs";

const now=Date.now();
const row=id=>({site:"LinkedIn",job:{company:"Fixture",title:"Engineer",url:"https://www.linkedin.com/jobs/view/"+id+"/"},at:now});
test("a repeat scan refreshes details without promoting an old discovery",()=>{
  const old={...row(1),at:now-5000};
  const result={report:{at:now,sources:[{name:"LinkedIn",portal:true}]},review:[row(1),row(2)],rechecked:new Set(["linkedin.com/jobs/view/1"])};
  const rows=mergeReview([old,{...row(3),at:now-1000}],result,[]);
  assert.deepEqual(rows.map(r=>r.job.url),[2,3,1].map(id=>row(id).job.url));
  assert.equal(rows[2].firstSeen,old.at);
  assert.equal(rows[2].at,now);
  assert.equal(result.report.sources[0].newLeads,1);
  assert.deepEqual(mergeReview([old],result,[],["linkedin.com/jobs/view/2"]).map(r=>r.job.url),[old.job.url]);
});
test("applied aliases and URL variants disappear while distinct vacancies remain",()=>{
  const applied={...row(1).job,status:"Applied",aliases:["REQ-42"],url:"https://linkedin.com/jobs/view/engineer-1/?trk=test"};
  const alias={...row(3),job:{...row(3).job,company:"Fixture Ltd",requisition:"req42"}};
  assert.deepEqual(activeReview([row(1),row(2),alias,row(2)],[applied]),[row(2)]);
});
test("posting date breaks discovery ties and refreshed leads survive the cap in discovery order",()=>{
  const rows=[row(1),row(2)];
  rows[1].job.postedDate="2026-01-01";
  assert.deepEqual(activeReview(rows,[]),[rows[1],rows[0]]);
  const previous=Array.from({length:100},(_,i)=>({...row(i+3),at:now-i-1}));
  const merged=mergeReview(previous,{report:{at:now,sources:[]},review:rows,rechecked:new Set()},[]);
  assert.equal(merged.length,100);
  assert.equal(merged.at(-1).job.url,row(100).job.url);
});

test("review cards separate first discovery, posting, budget and skill evidence",()=>{
  const lead=row(1);
  lead.firstSeen=now-86400000;
  Object.assign(lead.job,{postedDate:"2026-01-01",experienceMin:2,experienceMax:4,
    salaryType:"disclosed",salaryMinLpa:20,salaryMaxLpa:25,preferredSkills:["Java","SQL"]});
  const lines=reviewDetails(lead,{},["java"]);
  assert.match(lines[0],/2–4 years · 20–25 LPA/);
  assert.ok(lines[1].includes("Found "+new Date(lead.firstSeen).toLocaleString()));
  assert.match(lines[1],/Posted 2026-01-01/);
  assert.deepEqual(lines.slice(2),["Matching skills · Java","Other skills · SQL"]);
  assert.match(reviewDetails(row(2),{},[])[0],/Pay unlisted/);
});
