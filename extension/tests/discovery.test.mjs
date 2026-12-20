import {boardsFrom} from "../boards.mjs";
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
    assert.equal(failed, boardsFrom().length - 1);
    assert.deepEqual((await findResumeJobs(terms, fetcher, jobs)).jobs, []);
  }
});

test("priority cities and disclosed relocation budgets filter board results before truncation", async () => {
  const rows = [
    ["Out of area", ""], ["Remote, India", ""], ["Sample City", "CTC: 12–20 LPA"],
    ["Sample City", ""], ["Sample City", "CTC: 20–24 LPA"], ["Gurgaon", ""], ["Noida", ""]
  ];
  const fetcher = async url => ({ok: true, json: async () => ({jobs: url.includes("/gitlab/") ? rows.map(([location, content], i) => ({
    id: i + 1, title: "Backend Engineer", absolute_url: "https://example.org/" + i, location: {name: location}, content
  })) : []})});
  const result = await findResumeJobs(resumeTerms("Backend Engineer"), fetcher, [], {
    locations: "Gurugram, Delhi NCR, Remote India", relocation: "Sample City", relocationMin: "22"
  });
  assert.deepEqual(result.jobs.map(job => job.url.slice(-1)), ["5", "6", "1", "4"]);
});

test("Java backend preferences rank stack matches and screen out unrelated roles and hard minimums", async () => {
  const rows = [["Backend Engineer", ""], ["Software Engineer II", "Java Spring Boot"],
    ["Software Engineer", "Java, 6+ years of experience"], ["Frontend Software Engineer", "Java"],
    ["SDE II", "Spring Boot"], ["Backend QA", "Java"], ["Platform Engineer", "Python"]];
  const fetcher = async url => ({ok: true, json: async () => ({jobs: url.includes("/gitlab/") ? rows.map(([title, content], i) => ({
    title, content, id: i + 1, absolute_url: "https://example.org/" + i
  })) : []})});
  const result = await findResumeJobs(resumeTerms("Java Software Engineer"), fetcher, [], {
    role: "Java Backend Engineer, SDE II", skills: "Spring Boot", experience: "target 3+ years"
  });
  assert.deepEqual(result.jobs.map(job => job.title), ["Software Engineer II", "SDE II", "Backend Engineer"]);
});

test("expanded catalogue bounds parallelism and counts every outcome once",async()=>{
  const boards=boardsFrom();
  assert.equal(new Set(boards.map(b=>b.url)).size,120);
  assert.throws(()=>boardsFrom(Array.from({length:161},(_,i)=>"greenhouse team"+i+" Example").join("\n")));
  let running=0,peak=0,detailed=0;
  const fetcher=async (url,options)=>{
    assert.equal(options.credentials,"omit");
    peak=Math.max(peak,++running);
    await Promise.resolve();
    running--;
    const active=url.includes("/gitlab/");
    if (url.includes("/mongodb/")) throw Error("unavailable");
    if (url.includes("?content=true")) detailed++;
    return {ok:true,json:async()=>({jobs:Array.from({length:active?23:1},(_,i)=>({
      title:"Backend Engineer",location:{name:active?"Example City":"Elsewhere"},
      absolute_url:"https://example.org/jobs/"+(active?i:"outside"),id:i+1
    }))})};
  };
  const progress=[];
  const result=await findResumeJobs(["backend"],fetcher,[],{locations:"Example City"},undefined,[],undefined,
    (done,total)=>progress.push([done,total]));
  assert.deepEqual(progress,Array.from({length:12},(_,i)=>[(i+1)*10,120]));
  assert.equal(peak,6);
  assert.equal(detailed,1);
  assert.equal(result.jobs.length,20);
  assert.equal(result.failed,1);
  assert.deepEqual(result.report.counts,{matched:20,overflow:3,location:118});
  for (const source of result.report.sources)
    assert.equal(Object.values(source.counts).reduce((a,b)=>a+b,0),source.total);
});

test("review is independent of verified matches and honors hard exclusions",async()=>{
  const rows=[
    ["Away",""], ["Away","CTC: 10 LPA"], ["Away","CTC: 45 LPA"],["Home","6+ years of experience"],
    ["Home","",16],["Home","",10],["Home","",1],["Home","",1]
  ];
  const fetcher=async()=>({ok:true,json:async()=>({jobs:rows.map(([name,content,days],i)=>({
    id:i+1,absolute_url:"https://example.org/jobs/"+i,title:"Backend Engineer",location:{name},content,
    first_published:days && new Date(Date.now()-days*86400000).toISOString()
  }))})});
  const portals=[{name:"Fixture",portal:true,rows:[{company:"Test",title:"Backend Engineer",id:1,location:{name:"Home"},
    absolute_url:"https://example.org/jobs/portal"},{title:"Closed",company:"Test",id:2,closed:true,absolute_url:"https://example.org/jobs/closed"}]}];
  const result=await findResumeJobs(["backend"],fetcher,[{url:"https://example.org/jobs/7"}],
    {locations:"Home",relocation:"Away",relocationMin:"30",experience:"3 years"},"greenhouse fixture Fixture",portals);
  assert.deepEqual(result.jobs.map(j=>j.requisition),["7","6","3"]);
  assert.equal(result.review.length,2);
  assert.equal(result.report.dates.older,1);
  assert.equal(result.report.dates.undated,6);
  assert.equal(Object.values(result.report.dates).reduce((a,b)=>a+b),10);
  assert.equal(result.review[0].site,"Fixture");
  assert.match(result.review[1].reason,/budget/);
  assert.deepEqual(result.report.counts,{matched:3,salary:1,review:2,experience:1,older:1,duplicate:1,closed:1});
});

test("a total outage is distinguishable from a successful empty scan",async()=>{
  const result=await findResumeJobs([],async()=>{throw Error("offline");},[],{},"greenhouse sample Example");
  assert.equal(result.report.failed,result.report.sources.length);
  assert.match(result.report.sources[0].error,/unavailable/);
});

test("new eligible cards get review capacity without evicting earlier valid overflow",async()=>{
  const rows=Array.from({length:21},(_,i)=>({id:String(i+100),title:"Backend Engineer",company:"Example",
    absolute_url:"https://www.linkedin.com/jobs/view/"+(100+i)+"/",location:{name:"Home"}}));
  const known=new Set(rows.slice(0,20).map(row=>"linkedin.com/jobs/view/"+row.id));
  const result=await findResumeJobs(["backend"],async()=>({ok:true,json:async()=>({jobs:[]})}),[],{},
    "greenhouse fixture Fixture",[{name:"LinkedIn",portal:true,rows}],undefined,undefined,known);
  assert.equal(result.review.length,20);
  assert.equal(result.review[0].job.url,rows[20].absolute_url);
  assert.equal([...known].filter(k=>!result.rechecked.has(k)).length,1);
});
