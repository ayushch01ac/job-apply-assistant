import {activeReview,foundAt} from "./review.mjs";
import {assess} from "./matching.mjs";
import {portals,selectedPortals,savedPortalHosts} from "./portals.mjs";
import {portalQueries,searchUrl} from "./portal-search.mjs";
import {request} from "./bridge.mjs";

const labels={matched:"Board matches",review:"Review only",duplicate:"Duplicate",invalid:"Invalid",
  role:"Role or skills",excluded:"Excluded employer",experience:"Experience",location:"Location",
  salary:"Pay",closed:"Closed",older:"Older than 14 days",overflow:"Beyond limit"};
const date=at=>new Date(at).toLocaleString();
const find=id=>document.getElementById(id);

export function showSource(name) {
  for (const panel of document.querySelectorAll("[data-source-panel]")) panel.hidden=panel.dataset.sourcePanel!==name;
  for (const button of find("source-nav").querySelectorAll("button"))
    button.setAttribute("aria-pressed",String(button.dataset.source===name));
}

export function portalStatus(site,report) {
  const source=report?.sources.find(s=>s.portal && s.name===site.name);
  if (!source) return "Waiting for a scan";
  if (source.error) return source.error;
  return [source.total.toLocaleString()+" checked",(source.counts.review||0)+" for review",source.newLeads!=null && source.newLeads+" new",source.warning].filter(Boolean).join(" · ");
}

function range(low,high,unit) {
  if (low==null && high==null) return "";
  const value=low==null ? "Up to "+high : high==null ? low+"+" : low===high ? low : low+"–"+high;
  return value+" "+unit;
}

export function reviewDetails(row,prefs,terms) {
  const {job,site,reason}=row;
  const {score,matched,missing}=assess(job,prefs,terms);
  const pay=range(job.salaryMinLpa,job.salaryMaxLpa,"LPA");
  const facts=[job.location,job.workMode,range(job.experienceMin,job.experienceMax,"years"),
    pay || "Pay unlisted",score!=null && score+"% fit"];
  const dates=[site,"Found "+date(foundAt(row)),job.postedDate && "Posted "+job.postedDate,
    job.expiresOn && "Closes "+job.expiresOn];
  return [facts.filter(Boolean).join(" · "),dates.filter(Boolean).join(" · "),
    matched.length && "Matching skills · "+matched.join(", "),
    missing.length && "Other skills · "+missing.join(", "),reason].filter(Boolean);
}

export async function bindDiscovery({getJobs,element,listingLink,run,show,renderBoardState}) {
  const {portalHosts=[],reviewLeads=[],searchReports=[],autoPortals=false,searchPreferences={},discovery}=await chrome.storage.local.get(
    ["portalHosts","reviewLeads","searchReports","autoPortals","searchPreferences","discovery"]);
  const automatic=find("auto-portals");
  automatic.checked=autoPortals;
  let prefs=searchPreferences, terms=discovery?.terms, enabled=autoPortals;
  let latest, savedHosts=portalHosts;
  for (const button of find("source-nav").querySelectorAll("button")) {
    button.setAttribute("aria-controls","source-"+button.dataset.source);
    button.onclick=()=>{
      showSource(button.dataset.source);
      if (button.dataset.source==="settings") find("search-review").open=true;
    };
  }
  find("choose-sites").onclick=()=>{
    showSource("settings");
    find("search-review").open=false;
    find("portal-settings").open=true;
    find("portal-settings").querySelector("summary").focus();
  };
  function overview() {
    const metrics=find("last-scan");
    metrics.replaceChildren();
    if (latest) {
      const unavailable=latest.sources.length===latest.failed;
      for (const [label,value,target] of [
        ["Listings checked",latest.total,"reports"],
        ["Added to tracker",latest.added,"applications"],
        ["For review",latest.counts.review||0,"review"],
        ["Unavailable",latest.failed,"issue"]
      ]) {
        const button=element("button");
        button.append(element("strong",unavailable && target!=="issue" ? "—" : value.toLocaleString()),label);
        button.onclick=()=>{
          if (target==="applications") { location.hash="#applications"; return; }
          if (target==="review") { showSource("review"); return; }
          find("report-filter").value=target==="issue" ? "issue" : "all";
          find("report-run").selectedIndex=0;
          find("report-run").onchange();
          showSource("reports");
          find("report-sources").parentElement.open=true;
          find("report-sources").scrollTop=0;
        };
        metrics.append(button);
      }
    }
    const box=find("scan-sites");
    box.replaceChildren();
    if (!savedHosts.length) box.textContent="No sites selected. Employer boards can still run.";
    find("portal-mode").textContent=!savedHosts.length ? "" : enabled ?
      "Automatic searches on · No open tabs needed. Check Review for listing links." :
      "Open tabs only · Choose sites to turn on automatic searches. Matches go to Review.";
    const [query]=portalQueries(prefs,terms,0);
    for (const site of selectedPortals(savedHosts)) {
      const row=element("div","","portal-result");
      const link=element("a","Open jobs");
      link.href=searchUrl(site,query);
      link.target="_blank";
      link.rel="noopener noreferrer";
      link.setAttribute("aria-label","Open jobs on "+site.name);
      const source=latest?.sources.find(s=>s.portal && s.name===site.name);
      const message=element("span",portalStatus(site,latest),source?.error?"portal-issue":"muted");
      row.append(element("strong",site.name),message);
      if (!enabled || source?.error || source?.warning) row.append(link);
      box.append(row);
    }
  }
  const scan=find("scan-sources"), feedback=find("scan-feedback"), progress=find("scan-progress");
  let timeout;
  function showProgress(state) {
    clearTimeout(timeout);
    const expired=state && state.started+180000<=Date.now();
    const busy=Boolean(state && !expired);
    scan.setAttribute("aria-busy",String(busy));
    renderBoardState();
    scan.textContent=busy ? "Searching…" : "Search local sources now";
    progress.hidden=!busy;
    feedback.hidden=!state;
    if (!state) return;
    if (expired) {
      feedback.textContent="The last scan did not finish. Try again.";
      return;
    }
    timeout=setTimeout(()=>showProgress(state),state.started+180000-Date.now()+50);
    if (state.total) {
      progress.max=state.total;
      progress.value=state.done;
      feedback.textContent="Checked "+state.done+" of "+state.total+" employer boards. Previous results remain below.";
    } else {
      progress.removeAttribute("value");
      feedback.textContent="Checking selected job sites and employer boards…";
    }
  }
  const checks=portals.map(site=>{
    const label=element("label");
    const check=element("input");
    check.type="checkbox";
    check.value=site.host;
    check.checked=portalHosts.includes(site.host);
    label.append(check," "+site.name);
    find("portal-list").append(label);
    return check;
  });
  function connections(values) {
    const hosts=savedPortalHosts(values);
    savedHosts=hosts;
    find("portal-state").textContent=hosts.length ? "· "+hosts.length+" selected" : "· Off";
    for (const input of checks) input.checked=hosts.includes(input.value);
  }
  find("portals").onsubmit=run(async()=>{
    const hosts=checks.filter(c=>c.checked).map(c=>c.value);
    const origins=hosts.map(host=>"https://"+host+"/*");
    if (origins.length && !await chrome.permissions.request({origins})) throw Error("Site selection unchanged. Allow access to read search tabs.");
    await request("savePortals",{hosts,auto:automatic.checked});
    showSource("overview");
    show("Site selection saved. Use Search local sources now or wait for the next scan.");
  });
  find("scan-sources").onclick=run(async()=>{
    find("message").hidden=true;
    if (scan.getAttribute("aria-busy")==="true") return;
    const result=await request("scanSources");
    if (!result?.completed) show("Scan stopped after a pause or settings change. Previous results are unchanged.");
  });
  let currentRows=reviewLeads;
  function leads() {
    const active=activeReview(currentRows,getJobs());
    find("review-count").textContent=String(active.length);
    find("review-leads").replaceChildren(...active.map(row=>{
      const {job}=row;
      const article=element("article");
      const link=listingLink(job);
      link.textContent=job.title+" · "+job.company;
      article.append(link);
      for (const [i,line] of reviewDetails(row,prefs,terms).entries())
        article.append(element("p",line,i ? "muted" : ""));
      for (const [label,action] of [["Track for manual review",{track:true}],["Mark applied today",{applied:true}],["Dismiss",{track:false}]]) {
        const button=element("button",label,"secondary");
        button.onclick=run(async()=>{
          await request("reviewLead",{url:job.url,...action});
          show(action.applied?"Recorded as applied today.":action.track?"Check Applications for this role. Existing records were preserved.":"Dismissed for future local scans.");
        });
        article.append(button);
      }
      return article;
    }));
    if (!active.length) find("review-leads").textContent="No local leads waiting for review.";
  }
  const select=find("report-run");
  function reports(history) {
    latest=history[0];
    overview();
    select.replaceChildren(...history.map((r,i)=>new Option(date(r.at),String(i))));
    select.disabled=!history.length;
    function display() {
      const report=history[Number(select.value)];
      find("report-summary").textContent=!report ? "Waiting for the first local search." :
        report.failed===report.sources.length ? "All sources unavailable. Check access and retry." :
        report.total.toLocaleString()+(report.total===1 ? " listing" : " listings")+" checked · "+report.added+" new in tracker · "+report.duplicatesAtImport+" duplicates at import · "+report.failed+" sources unavailable";
      const {older,undated,...dates}=report?.dates ?? {};
      const breakdown=find("report-dates");
      breakdown.replaceChildren();
      const entries=Object.entries(dates).sort(([a],[b])=>b.localeCompare(a));
      if (older) entries.push(["Older than 14 days",older]);
      if (undated) entries.push(["Date unavailable",undated]);
      if (!entries.length) breakdown.textContent="No posting dates available.";
      for (const [day,n] of entries) {
        const row=element("div");
        row.append(day,element("strong",n.toLocaleString()));
        breakdown.append(row);
      }
      find("report-totals").replaceChildren();
      find("report-sources").replaceChildren();
      if (!report) return;
      if (report.failed!==report.sources.length) for (const [key,label] of Object.entries(labels)
        .sort(([a],[b])=>(report.counts[b]||0)-(report.counts[a]||0))) {
        if (!report.counts[key]) continue;
        const card=element("div");
        card.append(element("strong",report.counts[key].toLocaleString()),label);
        find("report-totals").append(card);
      }
      const filter=find("report-filter").value;
      const sources=report.sources.filter(s=>filter==="all" || (filter==="portal" && s.portal) ||
        (filter==="issue" && (s.error || s.warning)) || (filter==="match" && (s.counts.matched || s.counts.review))).sort((a,b)=>Number(!!b.portal)-Number(!!a.portal) ||
        (b.counts.matched||0)-(a.counts.matched||0) || a.name.localeCompare(b.name));
      if (!sources.length) find("report-sources").textContent="No sources in this category.";
      for (const source of sources) {
        const line=element("p");
        const detail=source.error || [source.total+" checked",...Object.entries(source.counts).map(([key,n])=>labels[key]+" "+n),source.warning].filter(Boolean).join(" · ");
        line.append(element("strong",source.name),element("span",detail));
        find("report-sources").append(line);
      }
    }
    find("report-filter").onchange=select.onchange=display;
    display();
  }
  connections(portalHosts);
  leads();
  reports(searchReports);
  let progressUpdated=false;
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==="session" && changes.scanProgress) {
      progressUpdated=true;
      showProgress(changes.scanProgress.newValue);
    }
    if (area!=="local") return;
    if (changes.autoPortals || changes.searchPreferences || changes.discovery) {
      if (changes.autoPortals) automatic.checked=enabled=Boolean(changes.autoPortals.newValue);
      if (changes.searchPreferences) prefs=changes.searchPreferences.newValue??{};
      if (changes.discovery) terms=changes.discovery.newValue?.terms;
      overview();
    }
    if (changes.portalHosts) {
      connections(changes.portalHosts.newValue??[]);
      if (!changes.searchReports) overview();
    }
    if (changes.reviewLeads) currentRows=changes.reviewLeads.newValue??[];
    if (changes.reviewLeads || changes.discovery || changes.searchPreferences) leads();
    if (changes.searchReports) reports(changes.searchReports.newValue??[]);
  });
  const {scanProgress}=await chrome.storage.session.get("scanProgress");
  if (!progressUpdated) showProgress(scanProgress);
  return leads;
}
