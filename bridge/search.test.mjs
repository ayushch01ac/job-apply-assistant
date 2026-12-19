import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {search, scheduler, validate} from "./search.mjs";
const config={provider:"codex", model:"gpt-6.2-astra", effort:"high", enabled:true, times:["12:30","18:00"], brief:"backend"};
const ok='{"jobs":[]}';
test("preferred model and effort first and default fallback",async()=>{
  const result=await search(config,async c=>{
    if(c.model!=="auto") throw Error("model_not_found");
    return ok;
  });
  assert.deepEqual(result.attempts,["gpt-6.2-astra (high)","auto (default)"]);
  assert.equal((await search(config,async()=>ok)).attempts.length,1);
});
test("Claude uses ranked backups and skips duplicates",async()=>{
  const result=await search({...config,provider:"claude",model:"opus",backups:["custom","custom"]},async c=>{
    if(c.model!=="sonnet") throw Error("model is unavailable");
    return ok;
  });
  assert.deepEqual(result.attempts,["opus (high)","custom (default)","sonnet (default)"]);
});
test("unsupported effort stays on model",async()=>{
  const r=await search(config,async c=>{if(c.effort==="high") throw Error("unsupported effort"); return ok;});
  assert.equal(r.attempts[1],"gpt-6.2-astra (default)");
});
test("quota, auth, invalid output stop and exhaustion is bounded",async()=>{
  for(const msg of ["quota model unavailable","authentication failed","bad JSON","model_not_found"]){
    let n=0;
    await assert.rejects(search(config,async()=>{n++; if(msg==="bad JSON") return "bad"; throw Error(msg);}));
    assert.equal(n,msg==="model_not_found"?2:1);
  }
  assert.throws(()=>validate({...config,model:"--shell"}));
});
test("only one run per IST slot even on restart, disabled stays off",async t=>{
  const path=mkdtempSync(join(tmpdir(),"daily-"));
  t.after(()=>rmSync(path,{recursive:true,force:true}));
  let calls=0;
  const start=()=>scheduler(path,()=>({queued:1}),async()=>{calls++;return {jobs:[],attempts:["auto"]};});
  const day=new Date("2026-12-18T07:00:00Z");
  const runner=start();
  runner.configure(config);
  await Promise.all([runner.tick(day),runner.tick(day)]);
  await start().tick(day);
  assert.equal(calls,1);
  const evening=start();
  await evening.tick(new Date("2026-12-18T12:30:00Z"));
  assert.equal(calls,2);
  evening.configure({...config,enabled:false});
  await evening.tick(new Date("2026-12-19T07:00:00Z"));
  assert.equal(calls,2);
});

test("changing settings during a search discards its results", async t => {
  const path = mkdtempSync(join(tmpdir(), "daily-"));
  t.after(() => rmSync(path, {recursive: true, force: true}));
  let queued = false;
  const runner = scheduler(path, () => { queued = true; }, async () => ({jobs: [{}], attempts: ["auto"]}));
  runner.configure(config);
  const pending = runner.tick(new Date("2026-12-18T07:00:00Z"));
  runner.configure({...config, enabled: false});
  await pending;
  assert.equal(queued, false);
  assert.equal(runner.read().config.enabled, false);
});

test("malformed output mentioning model errors cannot trigger retries", async () => {
  let calls = 0;
  await assert.rejects(search(config, async () => { calls++; return "model unavailable"; }));
  assert.equal(calls, 1);
});

test("local CLI uses the selected timezone and preserves older schedules",async()=>{
  const {slot}=await import("./search.mjs");
  const instant=new Date("2026-06-01T12:31:00Z");
  assert.equal(slot(validate({...config,timeZone:"UTC"}),instant),"2026-06-01 12:30");
  assert.equal(validate(config).timeZone,"Asia/Kolkata");
  assert.throws(()=>validate({...config,timeZone:"Not/AZone"}));
});

test("one 20-role search stays inside the three-job bridge protocol",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"daily-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const jobs=Array.from({length:20},(_,i)=>({company:"Fixture",title:"Engineer",url:"https://example.org/"+i}));
  const groups=[];
  let calls=0;
  const runner=scheduler(dir,batch=>{groups.push(batch.jobs);return {queued:batch.jobs.length};},
    settings=>search(settings,async()=>{calls++;return JSON.stringify({jobs});}));
  runner.configure(config);
  await runner.tick(new Date("2026-12-18T07:00:00Z"));
  assert.equal(calls,1);
  assert.deepEqual(groups.map(g=>g.length),[3,3,3,3,3,3,2]);
  assert.deepEqual(groups.flat(),jobs);
  await assert.rejects(search(config,async()=>JSON.stringify({jobs:[...jobs,jobs[0]]})));
});
