import test from "node:test";
import assert from "node:assert/strict";
import {portals,readPortals,resultPage,selectedPortals,visibleListings} from "../portals.mjs";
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
});

test("prompts distinguish verified batches, review leads and unavailable sources",()=>{
  const prompt=webSearchPrompt(searchCriteria({relocation:"Away",relocationMin:"35"}));
  for(const part of ["20","14 days","Hirist","Foundit","Shine","Weekday","unverified relocation","unavailable","Split after 12"])
    assert.ok(prompt.includes(part),part);
});
