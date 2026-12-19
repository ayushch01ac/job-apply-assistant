import {portals} from "./portals.mjs";
import {request} from "./bridge.mjs";

const labels={matched:"Board matches",review:"Review only",duplicate:"Duplicate",invalid:"Invalid",
  role:"Role or skills",excluded:"Excluded employer",experience:"Experience",location:"Location",
  salary:"Pay",closed:"Closed",older:"Older than 14 days",overflow:"Beyond limit"};
const date=at=>new Date(at).toLocaleString();
const find=id=>document.getElementById(id);

export async function bindDiscovery({element,listingLink,run,show}) {
  const {portalHosts=[],reviewLeads=[],searchReports=[]}=await chrome.storage.local.get(["portalHosts","reviewLeads","searchReports"]);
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
  function connections(hosts) {
    find("portal-state").textContent=hosts.length ? "· "+hosts.length+" selected" : "· Off";
    for (const input of checks) input.checked=hosts.includes(input.value);
  }
  find("portals").onsubmit=run(async()=>{
    const hosts=checks.filter(c=>c.checked).map(c=>c.value);
    const origins=hosts.map(host=>"https://"+host+"/*");
    if (origins.length && !await chrome.permissions.request({origins})) throw Error("Site selection unchanged. Allow access to read search tabs.");
    await request("savePortals",{hosts});
    show("Selection saved. Use Search local sources now to check your open tabs.");
  });
  find("scan-sources").onclick=run(async()=>{
    await request("scanSources");
    show("Local search requested. The report updates when the search finishes.");
  });
  function leads(rows) {
    const active=rows.filter(row=>row.at>Date.now()-7*86400000);
    find("review-count").textContent=String(active.length);
    find("review-leads").replaceChildren(...active.map(({job,reason,site})=>{
      const article=element("article");
      const link=listingLink(job);
      link.textContent=job.title+" · "+job.company;
      article.append(link,element("p",[job.location,site,reason].filter(Boolean).join(" · "),"muted"));
      for (const track of [true,false]) {
        const button=element("button",track?"Track for manual review":"Dismiss","secondary");
        button.onclick=run(async()=>{
          await request("reviewLead",{url:job.url,track});
          show(track?"Check Applications for this role. Existing records were preserved.":"Removed from this list.");
        });
        article.append(button);
      }
      return article;
    }));
    if (!active.length) find("review-leads").textContent="No local leads waiting for review.";
  }
  const select=find("report-run");
  function reports(history) {
    select.replaceChildren(...history.map((r,i)=>new Option(date(r.at),String(i))));
    select.disabled=!history.length;
    function display() {
      const report=history[Number(select.value)];
      find("report-summary").textContent=!report ? "Waiting for the first local search." :
        report.failed===report.sources.length ? "All sources unavailable. Check access and retry." :
        report.total+(report.total===1 ? " listing" : " listings")+" checked · "+report.added+" new in tracker · "+report.duplicatesAtImport+" duplicates at import · "+report.failed+" sources unavailable";
      const dates=report?.dates ?? {};
      find("report-dates").textContent=Object.keys(dates).sort().reverse()
        .map(date=>date+" · "+dates[date]).join("  |  ") || "No posting dates available.";
      find("report-totals").replaceChildren();
      find("report-sources").replaceChildren();
      if (!report) return;
      if (report.failed!==report.sources.length) for (const [key,label] of Object.entries(labels)) {
        const card=element("div");
        card.append(element("strong",String(report.counts[key]||0)),label);
        find("report-totals").append(card);
      }
      const sources=[...report.sources].sort((a,b)=>Number(!!b.portal)-Number(!!a.portal) ||
        (b.counts.matched||0)-(a.counts.matched||0) || a.name.localeCompare(b.name));
      for (const source of sources) {
        const line=element("p");
        const detail=source.error || [source.total+" checked",...Object.entries(source.counts).map(([key,n])=>labels[key]+" "+n),source.warning].filter(Boolean).join(" · ");
        line.append(element("strong",source.name)," · ",detail);
        find("report-sources").append(line);
      }
    }
    select.onchange=display;
    display();
  }
  connections(portalHosts);
  leads(reviewLeads);
  reports(searchReports);
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area!=="local") return;
    if (changes.portalHosts) connections(changes.portalHosts.newValue??[]);
    if (changes.reviewLeads) leads(changes.reviewLeads.newValue??[]);
    if (changes.searchReports) reports(changes.searchReports.newValue??[]);
  });
}
