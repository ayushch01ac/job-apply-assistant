import test from "node:test";
import assert from "node:assert/strict";
import {portals,readPortals,resultPage,savedPortalHosts,selectedPortals,visibleListings} from "../portals.mjs";
import {portalStatus} from "../discovery-view.mjs";
import {searchCriteria} from "../search.mjs";
import {webSearchPrompt} from "../web-chat.mjs";

test("only configured search pages and canonical job paths qualify",()=>{
  const pairs=[
    ["/jobs/search/?keywords=example","/jobs/view/12345/"],
    ["/developer-jobs-in-india","/job-listings-developer-12345678"],
  ];
  assert.throws(()=>selectedPortals(["www.linkedin.com.example.org"]));
  for (const [i,site] of portals.entries()) {
    const origin="https://"+site.host;
    const [path,listing]=pairs[i];
    const href=origin+path;
    assert.ok(resultPage(href,site));
    assert.ok(resultPage(origin+site.start,site));
    assert.ok(!resultPage(origin+"/profile",site));
    assert.ok(!resultPage(origin+listing,site));
    assert.ok(!resultPage(origin+".example.org"+path,site));
    assert.ok(!resultPage(origin+"/messages",site));
    globalThis.location={href,origin,pathname:new URL(href).pathname};
    const card={querySelector:selector=>selector.includes("data-company")?{innerText:"Fixture"}:null};
    const anchor=url=>({href:url,getClientRects:()=>[{}],closest:()=>card,querySelector:()=>null,innerText:"Developer"});
    globalThis.document={querySelectorAll:()=>[anchor(origin+listing+"?tracking=secret"),anchor(origin+listing),anchor(origin+"/inbox"),
      anchor("https://example.org"+listing)]};
    assert.equal(visibleListings(href+"changed",site),null);
    const rows=visibleListings(href,site);
    assert.equal(rows.length,1);
    assert.equal(rows[0].absolute_url,origin+listing);
    assert.doesNotMatch(JSON.stringify(rows),/secret/);
  }
});

test("revoked access, closed tabs and unreadable cards are reported",async()=>{
  const [site]=portals;
  let allow=false, tabs=[];
  globalThis.chrome={permissions:{contains:async()=>allow},tabs:{query:async()=>tabs},
    scripting:{executeScript:async()=>[{result:[]}]}};
  const status=async()=>(await readPortals([site.host]))[0].error;
  assert.match(await status(),/access/);
  allow=true;
  assert.match(await status(),/Open/);
  tabs=[{url:"https://www.linkedin.com/jobs/search/",id:1}];
  assert.match(await status(),/readable/);
  tabs[0].discarded=true;
  assert.match(await status(),/sleeping/);
  tabs=[{id:1,url:"https://www.linkedin.com/feed/?private=1"}];
  assert.match(await status(),/profile or feed/);
  tabs[0].url="https://www.linkedin.com/jobs/search/?private=1";
  chrome.scripting.executeScript=async()=>[{result:null}];
  assert.match(await status(),/changed/);
  chrome.scripting.executeScript=async()=>{throw Error(tabs[0].url);};
  const sources=await readPortals([site.host]);
  assert.match(portalStatus(site,{sources}),/access/);
  assert.doesNotMatch(JSON.stringify(sources),/private/);
  assert.match(portalStatus(site,{sources:[]}),/Waiting/);
  assert.match(portalStatus(site,{sources:[{name:site.name,portal:true,total:8,counts:{review:3}}]}),/8 checked · 3 for review/);
});

test("prompts distinguish verified batches, review leads and unavailable sources",()=>{
  const prompt=webSearchPrompt(searchCriteria({relocation:"Away",relocationMin:"35"}));
  for(const part of ["20","14 days","Hirist","Foundit","Shine","Weekday","unverified relocation","unavailable","Split after 12"])
    assert.ok(prompt.includes(part),part);
});

import {portalQueries,refreshPortals,searchUrl} from "../portal-search.mjs";

test("old site selections only retain opted-in LinkedIn and Naukri hosts",()=>{
  const retired=["www.instahyre.com","wellfound.com","www.foundit.in","www.shine.com"];
  assert.deepEqual(portals.map(site=>site.name),["LinkedIn","Naukri"]);
  assert.deepEqual(savedPortalHosts([...retired,"www.naukri.com"]),["www.naukri.com"]);
  assert.deepEqual(savedPortalHosts(retired),[]);
  for (const host of retired) assert.throws(()=>selectedPortals([host]),/supported/);
});

test("portal searches rotate saved labels and only use fixed résumé categories",()=>{
  const prefs={role:"Permanent Java Backend Developer, Software Engineer II",locations:"Home, Nearby",joining:"private",compensation:"secret"};
  const [first,next]=portalQueries(prefs,["private"],0);
  assert.deepEqual(first,{role:"Java Backend Developer",place:"Home"});
  assert.deepEqual(next,{role:"Software Engineer II",place:"Nearby"});
  assert.notEqual(portalQueries(prefs,[],1)[1].role,next.role);
  assert.equal(portalQueries({},["private","product manager"],0)[0].role,"Product Manager");
  assert.equal(portalQueries({},["private"],0)[0].role,"");
  for (const site of portals) {
    const url=searchUrl(site,first);
    assert.ok(resultPage(url,site),url);
    assert.doesNotMatch(url,/secret|private/);
    assert.match(url,/java.*backend.*developer/i);
    assert.match(url,/home/i);
  }
});

test("automatic scans wait for cards, preserve user tabs and respect cancellation and permissions",async t=>{
  const site=portals[1],removed=[],opened=[];
  let allowed=true,activate,mode="slow",reads=0,controller;
  const url="https://www.naukri.com/job-listings-sample-123";
  t.mock.method(globalThis,"setTimeout",fn=>queueMicrotask(fn));
  globalThis.chrome={permissions:{contains:async()=>allowed},tabs:{
    onActivated:{addListener:fn=>{activate=fn;},removeListener:()=>{activate=null;}},
    create:async options=>{opened.push(options);return {id:opened.length};},
    get:async id=>{
      if (mode==="active") activate({tabId:id});
      if (mode==="pause") controller.abort();
      return {id,url:mode==="redirect"?"https://www.naukri.com/login":opened[id-1].url,status:"complete"};
    },
    remove:async id=>removed.push(id)
  },scripting:{executeScript:async()=>[{result:++reads===1?[]:[{absolute_url:url}]}]}};
  async function scan() {
    controller=new AbortController();
    const results=[{rows:[],error:"Open a job search tab"}];
    await refreshPortals([site],results,{},[],controller.signal);
    return results[0];
  }
  const result=await scan();
  assert.equal(result.error,undefined);
  assert.equal(result.rows.length,1);
  assert.equal(reads,4);
  assert.equal(opened[0].active,false);
  mode="active";
  await scan();
  mode="pause";
  await scan();
  mode="redirect";
  assert.match((await scan()).error,/sign-in/);
  allowed=false;
  assert.match((await scan()).error,/access/);
  assert.equal(opened.length,4);
  assert.deepEqual(removed,[1,3,4]);
  assert.equal(reads,4);
});

test("LinkedIn button results require a posting ID or a verified selected detail link",()=>{
  const site=portals[0],origin="https://www.linkedin.com",pathname="/jobs/search-results/";
  const href=origin+pathname+"?currentJobId=123";
  assert.ok(resultPage(href,site));
  globalThis.location={origin,pathname,href};
  const card={innerText:"Backend Engineer\nExample\nSample City",getClientRects:()=>[{}],querySelector:()=>true,
    closest:()=>null,getAttribute:key=>key==="aria-label"?"Selected, Backend Engineer":null};
  const anchor={href:origin+"/jobs/view/123/",innerText:"Backend Engineer",getClientRects:()=>[{}],closest:()=>null};
  globalThis.document={querySelectorAll:q=>q==="a[href]"?[anchor]:[card]};
  assert.equal(visibleListings(href,site)[0].absolute_url,anchor.href);
  anchor.href=origin+"/jobs/view/456/";
  assert.deepEqual(visibleListings(href,site),[]);
  card.closest=()=>({dataset:{jobId:"789"}});
  assert.equal(visibleListings(href,site)[0].id,"789");
});

test("fresh LinkedIn searches read delayed cards on both pages, deduplicate and preserve open results",async t=>{
  const [site]=portals, starts=[],removed=[];
  const tabs=new Map([[1,{id:1,url:"https://www.linkedin.com/jobs/search/?keywords=fixture"}]]);
  const original={chrome:globalThis.chrome,document:globalThis.document,location:globalThis.location};
  t.after(()=>Object.assign(globalThis,original));
  t.mock.method(globalThis,"setTimeout",fn=>queueMicrotask(fn));
  globalThis.chrome={permissions:{contains:async()=>true},tabs:{
    onActivated:{addListener(){},removeListener(){}},
    create:async({url,active})=>{
      const id=starts.length+2;
      starts.push(new URL(url).searchParams.get("start")??"0");
      tabs.set(id,{id,active,pendingUrl:url});
      return {id};
    },
    get:async id=>{
      const tab=tabs.get(id);
      if (!tab.pendingUrl) return tab;
      tabs.set(id,{id,active:tab.active,status:"complete",url:tab.pendingUrl});
      return tab;
    },
    remove:async id=>{removed.push(id);tabs.delete(id);}
  },scripting:{executeScript:async({target,func,args})=>{
    globalThis.location=new URL(tabs.get(target.tabId).url);
    const card={querySelector:selector=>selector.includes(".artdeco-entity-lockup__subtitle")?{innerText:"Sample"}:null,
      innerText:"Backend Engineer\nSample",scrollIntoView(){}};
    const link={href:location.origin+"/jobs/view/98765/",getClientRects:()=>[{}],closest:()=>card,
      querySelector:()=>null,innerText:"Backend Engineer"};
    globalThis.document={visibilityState:"hidden",querySelectorAll:()=>[link]};
    return [{result:func(...args)}];
  }}};
  const results=[{rows:[]}];
  await refreshPortals([site],results,{role:"Developer",locations:"Sample City"},[],new AbortController().signal);
  assert.deepEqual(starts,["0","25"]);
  assert.equal(results[0].searches,2);
  assert.deepEqual(results[0].rows.map(r=>r.absolute_url),["https://www.linkedin.com/jobs/view/98765/"]);
  assert.deepEqual(removed,[2,3]);
  assert.deepEqual([...tabs.keys()],[1]);
});
