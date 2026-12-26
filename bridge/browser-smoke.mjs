// CI only. Use a temporary copy, temporary profile and synthetic listings.
// No account, real conversation, employer, or existing browser is contacted.
import assert from "node:assert/strict";
import {cp,mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {chromium} from "playwright";

const dir=await mkdtemp(join(tmpdir(),"assistant-browser-"));
const extension=join(dir,"extension");
const listing="https://jobs.example.org/fixture";
const errors=[];
let context;
try {
  await cp(new URL("../extension/",import.meta.url),extension,{recursive:true});
  const manifestPath=join(extension,"manifest.json");
  const manifest=JSON.parse(await readFile(manifestPath,"utf8"));
  manifest.host_permissions.push("https://www.linkedin.com/*","https://chatgpt.com/*",new URL(listing).origin+"/*");
  await writeFile(manifestPath,JSON.stringify(manifest));
  context=await chromium.launchPersistentContext(join(dir,"profile"),{
    channel:"chromium",headless:true,ignoreDefaultArgs:["--disable-extensions"],
    args:["--disable-extensions-except="+extension,"--load-extension="+extension]
  });
  context.setDefaultTimeout(10000);
  await context.route("https://**/*",route=>route.fulfill({contentType:"text/html",body:"<main>Fixture</main>"}));
  const worker=context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker");
  const base=worker.url().replace(/worker\.mjs$/,"");
  const page=await context.newPage();
  page.on("pageerror",error=>errors.push(error.message));
  await page.goto(base+"dashboard.html");
  await page.waitForSelector("#setup-panel");
  await page.locator("#search-review > summary").click();
  await page.locator("#role-guide > summary").click();
  await page.selectOption("#suggested-role","HR Business Partner");
  await page.click("#append-role");
  assert.equal(await page.inputValue('[name="role"]'), "HR Business Partner");
  assert.match(await page.inputValue('[name="skills"]'), /Workforce planning/);
  assert.equal(await page.evaluate(async()=> (await chrome.storage.local.get("searchPreferences")).searchPreferences), undefined);
  await page.locator("#search-review > summary").click();
  await page.selectOption("#setup-provider","claude-web");
  await page.waitForSelector("#open-claude");
  assert.equal(await page.isVisible("#task-times"), false);
  await page.waitForFunction(()=>!document.querySelector("#setup-provider").disabled);
  await page.selectOption("#setup-provider","chatgpt-web");
  await page.waitForSelector("#open-chatgpt");
  await page.waitForSelector("#task-times");
  assert.equal(await page.inputValue("#task-times"), "both");
  await page.check("#schedule-confirmed");
  await page.selectOption("#task-times", "evening");
  assert.equal(await page.isChecked("#schedule-confirmed"), false);
  await page.waitForFunction(()=>!document.querySelector("#setup-provider").disabled);
  const chat=await context.newPage();
  const url="https://chatgpt.com/c/synthetic-fixture";
  await chat.goto(url);
  await page.evaluate(async url=>{
    const {request}=await import("./bridge.mjs");
    const resume={name:"Fixture.pdf",data:btoa("%PDF-1.0 fixture")};
    await request("saveResume",{resume});
    await request("connectWebChat",{url});
    await request("saveSetup",{provider:"chatgpt-web",complete:true,source:url,scheduleConfirmed:true});
    await request("saveCopy",{label:"Fixture"});
  },url);
  await page.reload();
  await page.waitForSelector("#views");
  assert.equal(await page.isVisible("#setup-panel"),false);
  await page.click('a[href="#autofill"]');
  await page.locator("#java-answers > summary").click();
  await page.fill('[name="javaYears"]',"2");
  await page.fill('[name="springYears"]',"1");
  await page.fill('[name="expectedCtcLpa"]',"12");
  await page.fill('[name="joiningDate"]',"2031-04-01");
  await page.locator("#question-guide > summary").click();
  await page.fill("#question-label","Years of experience in talent acquisition");
  await page.fill("#question-value","1");
  await page.click("#append-answer");
  await page.click('#profile button[type="submit"]');
  await page.getByText("Autofill profile saved.",{exact:true}).waitFor();
  await page.reload();
  await page.waitForSelector('#java-answers[open]');
  assert.equal(await page.inputValue('[name="javaYears"]'), "2");
  assert.equal(await page.inputValue('[name="springYears"]'), "1");
  assert.equal(await page.inputValue('[name="answerBank"]'), "Years of experience in talent acquisition = 1");
  await page.click('a[href="#sources"]');
  await page.click("#edit-search");
  await page.click("#use-profile-targets");
  await page.waitForFunction(()=>document.querySelector('[name="joining"]').value==="1 April 2031");
  assert.equal(await page.inputValue('[name="compensation"]'), "₹12 LPA+ annual CTC");
  // Exercise the same migration used on extension update with an old record.
  await page.evaluate(async()=>{
    const {normalizeJob}=await import("./model.mjs");
    const job=normalizeJob({company:"Fixture",title:"Engineer",requisition:"test-01"});
    await chrome.storage.local.set({jobs:[job]});
    const storage=await import("./tracker-store.mjs?migration");
    if ((await storage.getJobs()).length!==1) throw Error("Migration failed");
    if ((await chrome.storage.local.get("jobs")).jobs) throw Error("Legacy copy remains");
  });
  await page.reload();
  await page.click('a[href="#applications"]');
  await page.getByText("Add missing listing link",{exact:true}).click();
  await page.fill('[aria-label="Original job listing URL"]',listing);
  await page.getByText("Save link",{exact:true}).click();
  await page.waitForSelector("#jobs a[href='"+listing+"']");
  assert.equal(await page.inputValue("#job-sort"),"added");
  assert.equal(await page.isVisible("#bulk-actions"),false);
  await page.check("#jobs .pick");
  assert.equal(await page.isVisible("#bulk-actions"),true);
  await page.uncheck("#jobs .pick");
  await page.click("#jobs .job-menu summary");
  await page.click("#jobs .job-menu button:text-is('Skip')");
  await page.selectOption("#skip-reason","salary");
  assert.match(await page.evaluate(async()=> (await import("./bridge.mjs")).request("diagnostics")),/skip salary 1/);
  await page.click("#undo");
  await page.waitForSelector("#jobs .pick");
  await page.click("#jobs .extras summary");
  await page.fill("#jobs textarea","Synthetic note");
  await page.getByText("Save follow-up",{exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("#message").textContent.includes("Follow-up saved"));
  await page.reload();
  await page.click("#jobs .extras summary");
  assert.equal(await page.inputValue("#jobs textarea"),"Synthetic note");
  const popup=await context.newPage();
  await popup.goto(base+"popup.html");
  await popup.click("#global-pause");
  await page.waitForSelector('#global-pause[aria-pressed="true"]');
  await page.click("#global-pause");
  await page.waitForSelector('#global-pause[aria-pressed="false"]');
  // The worker uses chrome.tabs.create, while Visit listing uses target="_blank".
  // Check the new tab's destination without depending on the first Playwright
  // page event or a network load from the synthetic employer.
  const open=async (selector,tracked=false)=>{
    console.log("Checking listing from",selector);
    const jobId=tracked && await page.getAttribute("#jobs .job-row","data-id");
    const before=await page.evaluate(async()=> (await chrome.tabs.query({})).map(tab=>tab.id));
    await page.click(selector);
    const match=await page.waitForFunction(async ({before,listing})=>{
      const tabs=await chrome.tabs.query({});
      return tabs.find(tab=>!before.includes(tab.id) && (tab.pendingUrl || tab.url)===listing)?.id;
    },{before,listing},{polling:100});
    const tabId=await match.jsonValue();
    const key="application:"+tabId;
    if (tracked) {
      assert.ok(jobId);
      await page.waitForFunction(async ({key,jobId})=>
        (await chrome.storage.session.get(key))[key]?.jobId===jobId,{key,jobId},{polling:100});
    }
    await page.evaluate(id=>chrome.tabs.remove(id),tabId);
    if (tracked) await page.waitForFunction(async key=>
      !(await chrome.storage.session.get(key))[key],key,{polling:100});
  };
  await open("#jobs .row-actions button:first-child",true);
  await page.click('[data-status="All"]');
  await open('#jobs a[href="'+listing+'"]');
  await page.evaluate(async()=>{
    const {request}=await import("./bridge.mjs");
    const {jobs}=await request("state");
    const {addRun}=await import("./runs.mjs");
    const run=addRun(jobs[0],"Manual",{stage:"open",state:"Needs review",code:"tab_closed",detail:"Fixture"});
    await request("importJobs",{batch:JSON.stringify([{...jobs[0],...run.change}])});
  });
  await page.click('a[href="#history"]');
  await page.click(".activity-row summary");
  await open('#activity a[href="'+listing+'"]');
  await page.click('a[href="#applications"]');
  await page.selectOption("#jobs .status-select","Applied");
  await page.waitForSelector('#jobs [data-status="Applied"]');
  await page.click('#filters [data-status="Applied"]');
  assert.equal(await page.inputValue("#job-sort"),"applied");
  assert.equal(await page.isVisible("#next"),false);
  await page.selectOption("#jobs .status-select","Interview");
  await page.waitForSelector('#jobs [data-status="Interview"]');
  await page.click("#density");
  await page.selectOption("#job-sort","fit");
  await page.reload();
  await page.waitForSelector('#jobs.compact [data-status="Interview"]');
  assert.equal(await page.inputValue("#job-sort"),"fit");
  await page.click('#filters [data-status="Queued"]');
  assert.equal(await page.inputValue("#job-sort"),"added");
  await page.click('a[href="#analytics"]');
  await page.waitForSelector("#stats .metric");
  const direct=await context.newPage();
  await direct.goto("https://www.linkedin.com/jobs/view/98765/");
  await direct.setContent('<button>Easy Apply</button>');
  await page.evaluate(async()=> (await import("./bridge.mjs")).request("refreshObservers"));
  await direct.click("button");
  await page.waitForFunction(async()=> (await (await import("./bridge.mjs")).request("diagnostics"))
    .includes("LinkedIn · Job site · User actions · manual click apply 1"));
  await direct.goto(listing+"/apply");
  await direct.setContent('<form id="application"><input aria-label="City"><button type="button">Next</button></form>');
  await page.evaluate(async()=> (await import("./bridge.mjs")).request("refreshObservers"));
  await direct.click("button");
  await page.waitForFunction(async()=> (await (await import("./bridge.mjs")).request("diagnostics"))
    .includes("Other · Job site · same tab from LinkedIn · User actions · manual click next 1"));
  await direct.close();
  const fixture=await context.newPage();
  await fixture.goto(listing);
  // Use a unique label so ordinary report recommendations cannot match it.
  const privateLabel="canary unmapped q7x42";
  await fixture.setContent(`<form id="application"><input type="email"><input aria-label="City"><input aria-label="${privateLabel}">
    <input type="file" aria-label="Resume"><button type="button">Next</button></form>`);
  await page.evaluate(async url=>{
    const [tab]=await chrome.tabs.query({url});
    const target={tabId:tab.id};
    await chrome.scripting.executeScript({target,files:["content.js"]});
    await chrome.scripting.executeScript({target,func:()=>globalThis.jobApplyForms.fill({email:"sample@example.org"},null,true)});
  },listing);
  assert.equal(await fixture.inputValue("input[type=email]"),"sample@example.org");
  await fixture.locator("input[type=email]").focus();
  await fixture.fill("input[type=email]","changed@example.org");
  await fixture.keyboard.press("Tab");
  await fixture.keyboard.type("Town");
  await fixture.keyboard.press("Tab");
  await page.waitForFunction(async()=> (await (await import("./bridge.mjs")).request("diagnostics")).includes("field manual city"));
  await fixture.evaluate(()=>{
    document.querySelector("button").click(); // untrusted
    document.querySelector("form").insertAdjacentHTML("beforeend",
      '<textarea aria-label="Current company"></textarea><button type="button">Review application</button>');
  });
  await fixture.click("text=Next");
  await fixture.fill("textarea","privateAnswer");
  await fixture.keyboard.press("Tab");
  await writeFile(join(dir,"privateFile.pdf"),"%PDF-1.0 synthetic");
  await fixture.setInputFiles("input[type=file]",join(dir,"privateFile.pdf"));
  await fixture.click("text=Review application");
  await page.waitForFunction(async()=> (await (await import("./bridge.mjs")).request("diagnostics")).includes("manual click review 1"));
  await fixture.close();
  const downloadPromise=page.waitForEvent("download");
  await page.click("#generate-report");
  const reportFile=await downloadPromise;
  assert.equal(reportFile.suggestedFilename(),"improvement-report.txt");
  await page.waitForSelector("#improvement");
  const summary=await page.inputValue("#improvement");
  assert.equal(await readFile(await reportFile.path(),"utf8"),summary);
  assert.match(summary,/marked Interview 1/);
  assert.match(summary,/manual click next 1\b/);
  assert.match(summary,/manual resumeSelected 1/);
  assert.match(summary,/field changed employer textarea 1/);
  assert.doesNotMatch(summary,/privateAnswer|privateFile|field changed (email|city)/);
  assert.match(summary,/field edited email input 1/);
  assert.match(summary,/field manual city input 1/);
  assert.match(summary,/field unmapped unknown input 1/);
  assert.ok(!summary.toLowerCase().includes(privateLabel),"Report exposed the unmapped field label");
  assert.doesNotMatch(summary,/example|Fixture|Town|Synthetic note|skip salary/i);
  page.once("dialog",dialog=>dialog.accept());
  await page.click("#clear-report");
  await page.waitForSelector("#improvement",{state:"hidden"});
  await page.click("#generate-report");
  await page.waitForSelector("#improvement");
  assert.match(await page.inputValue("#improvement"),/No diagnostic events/);
  // Playwright owns the navigation. The extension reads a real rendered tab.
  // Temporary tab creation, pagination and cleanup are tested in portals.test.mjs.
  const jobsTab=await context.newPage();
  const searchUrl="https://www.linkedin.com/jobs/search/?keywords=fixture";
  const listingUrl="https://www.linkedin.com/jobs/view/12345/";
  await jobsTab.route(searchUrl,route=>route.fulfill({contentType:"text/html",body:`<!doctype html>
    <article class="job-card-container">
      <a href="/jobs/view/12345/?tracking=discard">Backend Engineer</a>
      <div class="artdeco-entity-lockup__subtitle">Example</div>
      <div class="job-card-container__metadata-item">Sample City</div>
    </article>`}));
  await jobsTab.goto(searchUrl);
  await jobsTab.waitForSelector(".job-card-container a[href]");
  await page.bringToFront();
  await page.click('a[href="#sources"]');
  await page.waitForSelector("#source-overview");
  assert.equal(await page.locator("[data-source-panel]:visible").count(),1);
  await page.evaluate(()=>chrome.storage.session.set({scanProgress:{started:Date.now(),done:10,total:20}}));
  await page.waitForSelector('#scan-sources[aria-busy="true"]:disabled');
  assert.match(await page.textContent("#scan-feedback"),/10 of 20/);
  await page.evaluate(()=>chrome.storage.session.remove("scanProgress"));
  await page.waitForSelector('#scan-feedback',{state:"hidden"});
  await page.click('[data-source="connections"]');
  await page.waitForSelector("#manage-connections");
  assert.equal(await page.isVisible("#scan-sources"),false);
  await page.click('[data-source="overview"]');
  await page.click("#choose-sites");
  await page.waitForSelector("#portal-settings[open]");
  assert.deepEqual(await page.locator("#portal-list input").evaluateAll(inputs=>inputs.map(i=>i.value)),["www.linkedin.com","www.naukri.com"]);
  await page.check('#portal-list input[value="www.linkedin.com"]');
  await page.check("#auto-portals");
  await page.click("#portals button");
  await page.waitForFunction(()=>document.querySelector("#portal-state").textContent.includes("1 selected"));
  await page.waitForSelector("#source-overview");
  await page.waitForFunction(()=>document.querySelector("#portal-mode").textContent.includes("Automatic searches on"));
  const scan=await page.evaluate(async()=>{
    const {readPortals}=await import("./portals.mjs");
    const {findResumeJobs}=await import("./resume-discovery.mjs");
    const sites=await readPortals((await chrome.storage.local.get("portalHosts")).portalHosts);
    const mock=async()=>({ok:true,json:async()=>({jobs:[]})});
    const {report,review}=await findResumeJobs(["backend"],mock,[],{},"greenhouse fixture Fixture",sites);
    await chrome.storage.local.set({reviewLeads:review.map(row=>({...row,at:report.at})),
      searchReports:[{...report,added:0,duplicatesAtImport:0}]});
    return {links:sites.flatMap(site=>site.rows.map(row=>row.absolute_url)),
      issues:sites.map(site=>site.error||site.warning).filter(Boolean),review:review.map(row=>row.job.url)};
  });
  assert.deepEqual(scan.issues,[]);
  assert.deepEqual(scan.links,[listingUrl]);
  assert.deepEqual(scan.review,[listingUrl]);
  assert.equal(jobsTab.url(),searchUrl);
  assert.ok(!jobsTab.isClosed());
  await page.waitForFunction(()=>document.querySelector("#review-count").textContent==="1");
  await page.waitForFunction(()=>document.querySelector("#scan-sites").textContent.includes("1 for review"));
  await page.click('#last-scan button:first-child');
  await page.waitForSelector("#source-reports");
  await page.selectOption("#report-filter","portal");
  assert.equal(await page.locator("#report-sources p").count(),1);
  assert.match(await page.textContent("#report-sources"),/LinkedIn/);
  await page.click('[data-source="review"]');
  await page.waitForSelector(`#review-leads a[href="${listingUrl}"]`);
  assert.match(await page.textContent("#report-summary"),/1 listings? checked/);
  assert.match(await page.textContent("#review-leads"),/Found /);
  await page.evaluate(async()=>{
    const {reviewLeads:[row]}=await chrome.storage.local.get("reviewLeads");
    await chrome.storage.local.set({reviewLeads:[row,{...row,at:row.at+1,
      job:{...row.job,title:"Later fixture",url:"https://www.linkedin.com/jobs/view/55555/"}}]});
  });
  await page.waitForFunction(()=>document.querySelector("#review-leads a").textContent.includes("Later fixture"));
  await page.locator("#review-leads article").first().getByText("Dismiss",{exact:true}).click();
  await page.waitForFunction(()=>document.querySelector("#review-count").textContent==="1");
  await page.click('#review-leads button:text-is("Track for manual review")');
  await page.waitForFunction(()=>document.querySelector("#review-count").textContent==="0");
  const manual=await page.evaluate(async url=>{
    const {request}=await import("./bridge.mjs");
    return (await request("jobs")).find(job=>job.url===url);
  },listingUrl);
  assert.ok(manual,"The selected LinkedIn lead should be tracked");
  assert.equal(manual.status,"Needs review");
  assert.equal(manual.applicationMethod,"manual");
  assert.equal(manual.scheduled,false);
  await page.evaluate(async()=>{
    const {request}=await import("./bridge.mjs");
    await request("saveSearchPreferences",{values:{role:"Engineer",weights:"0,100,0,0,0,0"}});
    const batch=["Designer","Engineer"].map((title,i)=>({
      company:"Sort fixture",title,location:"Town",url:"https://jobs.example.org/sort-"+i,
      ...(i ? {expiresOn:"2020-01-01",postedDate:"2019-12-01"} : {})
    }));
    await request("importJobs",{batch:JSON.stringify(batch)});
  });
  await page.click('a[href="#applications"]');
  await page.click('#filters [data-status="All"]');
  await page.fill("#job-query","Sort fixture");
  await page.selectOption("#job-sort","fit");
  await page.waitForFunction(()=>document.querySelectorAll("#jobs .job-time").length===2);
  const scores=await page.locator("#jobs summary").allTextContents();
  assert.deepEqual(scores.filter(text=>text.includes("/100 fit")).map(parseFloat),[100,0]);
  await page.selectOption("#job-sort","new");
  assert.deepEqual(await page.locator("#jobs .job-time").allTextContents(),["Posted 2019-12-01","Posting date unknown"]);
  assert.deepEqual(errors,[]);
  console.log("Disposable browser checks passed.");
} finally {
  await context?.close();
  await rm(dir,{recursive:true,force:true});
}
