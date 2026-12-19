import test from "node:test";
import assert from "node:assert/strict";
import {portals,readPortals,resultPage,selectedPortals,visibleListings} from "../portals.mjs";
import {portalStatus} from "../discovery-view.mjs";
import {searchCriteria} from "../search.mjs";
import {webSearchPrompt} from "../web-chat.mjs";

test("only configured search pages and canonical job paths qualify",()=>{
  const pairs=[
    ["/jobs/search/?keywords=example","/jobs/view/12345/"],
    ["/developer-jobs-in-india","/job-listings-developer-12345678"],
    ["/candidate/opportunities/","/engineer-at-fixture-12345/"],
    ["/jobs","/jobs/11111-developer"],
    ["/search/developer-jobs","/job/engineer-example-4321"],
    ["/job-search/developer-jobs","/jobs/developer/fixture/321"]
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

test("Instahyre accepts a linked employer and role heading, never a profile or unlabeled action",()=>{
  const site=portals.find(s=>s.name==="Instahyre");
  const origin="https://"+site.host,href=origin+site.start;
  globalThis.location={origin,href,pathname:site.start};
  const heading={innerText:"Fixture – Backend Engineer"};
  const card={querySelector:q=>q===".employer-job-name"?heading:null};
  const link={href:origin+"/backend-engineer-at-fixture-101/?ref=discard",innerText:"Details",
    getClientRects:()=>[{}],closest:()=>card,querySelector:()=>null};
  globalThis.document={querySelectorAll:()=>[link]};
  const [row]=visibleListings(href,site);
  assert.equal(row.company,"Fixture");
  assert.equal(row.title,"Backend Engineer");
  assert.equal(row.absolute_url,origin+"/backend-engineer-at-fixture-101/");
  heading.innerText="Fixture";
  assert.deepEqual(visibleListings(href,site),[]);
  link.href=origin+"/candidate/profile/";
  assert.deepEqual(visibleListings(href,site),[]);
});
