import test from "node:test";
import assert from "node:assert/strict";
import {publicDetails,assess,boardDetails,experienceLimit} from "../matching.mjs";
import {boardsFrom,boardRows} from "../boards.mjs";
import {limits,availableSlots,selectQueue,dueReminders,intervalMinutes} from "../queue.mjs";
import {analytics,visibleJobs,promptFor} from "../insights.mjs";
import {findResumeJobs} from "../resume-discovery.mjs";
import {normalizeJob,mergeJobs} from "../model.mjs";
import {feedJobs} from "../feed.mjs";
import {restoreBackup} from "../backup.mjs";
import {readFileSync} from "node:fs";

const sample={company:"Fixture",title:"Java Backend Engineer",location:"Gurgaon",url:"https://example.org/42"};
const prefs={locations:"Delhi NCR",compensation:"20+ LPA",experience:"3 years",role:"Java Backend",relocation:"Bengaluru",relocationMin:"23"};
test("salary, experience and location constraints override a perfect title",async()=>{
  assert.equal(experienceLimit("2–4 years"),4);
  for (const description of ["6+ years of experience. Salary: 25 LPA","2 years of experience. Salary: 12 LPA"]) {
    const fetcher=async()=>({ok:true,json:async()=>({jobs:[{title:sample.title,id:42,absolute_url:sample.url,
      location:{name:sample.location},content:description}]})});
    assert.equal((await findResumeJobs(["backend"],fetcher,[],prefs,"greenhouse fixture Fixture")).jobs.length,0);
    assert.ok(assess({...sample,...boardDetails(description,sample.title)},prefs).reasons.length);
  }
  assert.equal(assess(sample,prefs).reasons.length,0);
  assert.ok(assess(sample,{...prefs,includeUnlisted:false}).reasons.length);
  const inferred={...sample,location:"Bangalore",salaryType:"inferred",salaryMaxLpa:28};
  assert.ok(assess({...sample,location:"Bangalore",...publicDetails(inferred)},prefs).reasons.length);
  const supported={...inferred,...publicDetails({...inferred,budgetDate:"2025-01-01",budgetUrl:"https://example.org/pay"})};
  assert.equal(assess(supported,prefs).reasons.length,0);
  assert.ok(assess(supported,{...prefs,includeUnlisted:false}).reasons.length);
});

test("structured metadata survives feed normalization without private or control fields",()=>{
  const row={...sample,experienceMin:2,requiredSkills:["Java","Spring Boot"],salaryType:"disclosed",salaryMaxLpa:27,
    notes:"private",scheduled:true,score:42,status:"Applied",answerBank:"secret"};
  const [job]=feedJobs({format:"job-apply-assistant/v1",batches:[{publishedAt:new Date().toISOString(),jobs:[row]}]});
  assert.deepEqual(job.requiredSkills,row.requiredSkills);
  assert.equal(job.salaryMaxLpa,27);
  for (const key of ["scheduled","notes","score","status","answerBank"]) assert.ok(!(key in job));
  const fit=assess(job,prefs,["springboot"]);
  assert.deepEqual(fit.missing,["Java"]);
  assert.deepEqual(fit.matched,["Spring Boot"]);
  assert.ok(fit.score>0 && fit.score<100);
  assert.doesNotMatch(promptFor(row,"interview"),/secret|private/);
  const merged=mergeJobs([normalizeJob({...sample,status:"Applied"})],[job]);
  assert.equal(merged.jobs[0].salaryMaxLpa,27);
  assert.equal(merged.jobs[0].status,"Applied");
});

test("provider adapters request fixed hosts without credentials and skip unlisted postings",async()=>{
  const sources=boardsFrom("lever fixture Test\nashby fixture Test\nsmartrecruiters fixture Test");
  assert.throws(()=>boardsFrom("lever https://example.org Test"));
  assert.throws(()=>boardsFrom("custom test Test"));
  for (const source of sources) {
    const rows=await boardRows(source,async(url,opts)=>{
      assert.equal(new URL(url).origin,source.origin);
      assert.equal(opts.credentials,"omit");
      assert.equal(opts.redirect,"error");
      return {ok:true,json:async()=>({
        lever:[{id:3,text:"Engineer",hostedUrl:sample.url}],
        ashby:{jobs:[{jobUrl:sample.url,title:"Engineer"},{isListed:false}]},
        smartrecruiters:{content:[{id:3,name:"Engineer"}]}
      })[source.provider]};
    });
    assert.equal(rows.length,1);
    assert.equal(rows[0].title,"Engineer");
    assert.ok(rows[0].id);
  }
});

test("automatic queue honors operating hours, daily limits, expiry, exclusion and ranking",()=>{
  const date=new Date(2026,5,4,23,15);
  const settings=limits({tabLimit:2,dailyLimit:2,startTime:"22:00",endTime:"03:00"});
  const saved=normalizeJob({...sample,scheduled:true});
  const started={...saved,runs:[{mode:"Scheduled",startedAt:date.toISOString()}]};
  const preferred={...saved,company:"Preferred"};
  const values={...prefs,preferredCompanies:"Preferred",excludedCompanies:"Blocked Inc"};
  const jobs=[started,{...saved,company:"Blocked"},{...saved,expiresOn:"2024-01-01"},saved,preferred];
  assert.deepEqual(selectQueue(jobs,settings,values,[],date),[preferred]);
  assert.equal(availableSlots(jobs,settings,new Date(2026,5,4,12)),0);
  assert.equal(availableSlots(jobs,settings,new Date(2026,5,5,1)),2);
  assert.equal(intervalMinutes(date,false),12);
  assert.equal(intervalMinutes(date,true),3);
  assert.equal(intervalMinutes(new Date(2026,5,4,12,30),false),3);
  assert.equal(visibleJobs(jobs,"All","pref","fit",false,values,[]).length,1);
});

test("analytics distinguish prior interviews from applications and count only due reminders",()=>{
  const job=normalizeJob({...sample,remindAt:1,source:"chat",appliedDate:"2026-05-01",status:"Interview"});
  const declined={...job,status:"Rejected",milestones:["Interview"]};
  const stats=analytics([job,declined,normalizeJob(sample)]);
  assert.equal(stats.applied,2);
  assert.equal(stats.interviews,2);
  assert.equal(stats.sources.get("chat").interviews,2);
  assert.deepEqual(dueReminders([job,declined,{...job,reminded:true}]),[job]);
});

test("restore preserves local preferences, never restores automation authority",()=>{
  const resume={name:"Fixture.pdf",data:Buffer.from("%PDF-1.0 test").toString("base64")};
  const snapshot={jobs:[{...sample,scheduled:true}],searchPreferences:prefs,profile:{},copies:[{label:"Alternate",resume,terms:["java"]}],sync:{notify:true}};
  const {values}=restoreBackup({jobs:[]},snapshot);
  assert.equal(values.searchPreferences.compensation,"20+ LPA");
  assert.equal(values.copies[0].label,"Alternate");
  assert.equal(values.jobs[0].scheduled,false);
  assert.equal(values.sync,undefined);
  assert.equal(restoreBackup({jobs:[],searchPreferences:{}},snapshot).values.searchPreferences,undefined);
});

test("dashboard bindings point to unique controls and include every profile field",async()=>{
  const source=name=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
  const html=source("dashboard.html");
  const ids=Array.from(html.matchAll(/\bid="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for (const [,id] of source("dashboard.mjs").matchAll(/find\("([^"]+)"\)/g)) assert.ok(ids.includes(id),id);
  const {defaultProfile}=await import("../model.mjs");
  for(const key of Object.keys(defaultProfile)) assert.ok(html.includes('name="'+key+'"'),key);
});

test("current employer, rejection cooldown and individual weights apply locally",async()=>{
  const {localPreferences}=await import("../matching.mjs");
  const now=Date.now();
  const values=localPreferences({cooldownDays:5,excludeCurrent:true,role:sample.title,weights:"0,100,0,0,0,0"},
    [{company:"Recent",status:"Rejected",rejectedAt:now},{company:"Older",status:"Rejected",rejectedAt:now-6*86400000}],"Fixture Ltd",now);
  assert.ok(assess(sample,values).reasons.length);
  assert.ok(assess({...sample,company:"Recent"},values).reasons.length);
  const old=assess({...sample,company:"Older",requiredSkills:["Missing"]},values,["other"]);
  assert.equal(old.reasons.length,0);
  assert.equal(old.score,100);
});

test("a disclosed range replaces inferred pay without leaving stale budget evidence",()=>{
  const existing=normalizeJob({...sample,salaryType:"inferred",salaryMaxLpa:29,budgetUrl:"https://example.org/pay",budgetDate:"2025-01-01"});
  const {jobs:[job]}=mergeJobs([existing],[{...sample,salaryType:"disclosed",salaryMaxLpa:12}]);
  assert.equal(job.salaryType,"disclosed");
  assert.equal(job.salaryMaxLpa,12);
  assert.equal(job.budgetUrl,undefined);
  assert.ok(assess(job,prefs).reasons.length);
});

test("application views use their own clocks and preserve stored queue order",()=>{
  const early=Date.parse("2026-05-03T08:15:00"), late=early+3600000;
  const first=normalizeJob({...sample,status:"Interview",appliedDate:"2026-05-03",appliedAt:late,discoveredAt:1});
  const second=normalizeJob({...sample,status:"Applied",appliedDate:"2026-05-03",appliedAt:early,discoveredAt:2,activityAt:late+500});
  const legacy=normalizeJob({...sample,status:"Applied",appliedDate:"2026-05-02",discoveredAt:3});
  const jobs=[first,second,legacy];
  const sorted=(filter,order,stage)=>visibleJobs(jobs,filter,"",order,false,prefs,[],stage).map(r=>r.job);
  assert.deepEqual(sorted("Applied","applied"),[first,second,legacy]);
  assert.deepEqual(sorted("Applied","applied","Interview"),[first]);
  assert.deepEqual(sorted("All","activity"),[second,first,legacy]);
  assert.deepEqual(sorted("All","queue"),[first,second,legacy]);
  delete second.appliedAt;
  second.runs=[{events:[{state:"Confirmed",at:new Date(late+1).toISOString()}]}];
  assert.equal(sorted("Applied","applied")[0],second);
  first.status=second.status="Queued";
  assert.equal(sorted("Queued","added")[0],second);
  first.status=second.status="Needs review";
  first.runs=[{events:[{state:"Failed",at:new Date(late+2).toISOString()}]}];
  assert.equal(sorted("Needs review","attempt")[0],first);
  for (const status of ["Skipped","Closed"]) {
    first.status=second.status=status;
    first.statusAt=late;
    second.statusAt=early;
    assert.equal(sorted(status,"status")[0],first);
  }
});

test("Best fit sorts displayed scores ahead of queue priorities and puts unscored jobs last",()=>{
  const jobs=[
    {...sample,title:"Designer",company:"Preferred",location:"Gurgaon"},
    {...sample,title:"Java Developer",location:"Gurgaon"},
    {...sample,location:"Noida",expiresOn:"2020-01-01"}
  ].map(job=>normalizeJob({...job,status:"Needs review"}));
  const values={...prefs,locations:"Gurgaon, Noida",preferredCompanies:"Preferred"};
  for (const filter of ["Needs review","All"]) {
    const rows=visibleJobs(jobs,filter,"","fit",false,values,[]);
    assert.deepEqual(rows.map(row=>row.job),[jobs[2],jobs[1],jobs[0]]);
  }
  const rows=visibleJobs([{...jobs[0],requiredSkills:["Rust"]},jobs[1],{...jobs[2],requiredSkills:["Java"]}],
    "All","","fit",false,{weights:"100,0,0,0,0,0"},["Java"]);
  assert.deepEqual(rows.map(row=>row.fit.score),[100,0,null]);
});

test("missing dates cannot outrank recorded dates even on newer imports",()=>{
  const older={...sample,discoveredAt:1,postedDate:"2025-01-01",statusAt:2,appliedAt:3,
    runs:[{events:[{at:"2025-01-02T00:00:00Z"}]}]};
  const recent={...sample,discoveredAt:Date.parse("2026-01-01")};
  for (const order of ["new","status","attempt","applied"]) {
    assert.equal(visibleJobs([older,recent],"All","",order,false,prefs,[])[0].job,older,order);
  }
});
