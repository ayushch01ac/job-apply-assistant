// Read only rendered search results. Do not navigate, use account APIs or
// persist search URLs, page text, session identifiers or applicant details.
export const portals = [
  {name:"LinkedIn",start:"/jobs/search/", host:"www.linkedin.com", search:"^/jobs/(?:search|search-results|collections)(?:/|$)", listing:"^/jobs/view/(?:[^/]+-)?[0-9]+/?$",
    card:".job-card-container, .jobs-search-results__list-item, .base-card, li[data-occludable-job-id]",
    company:".artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .base-search-card__subtitle",
    location:".job-card-container__metadata-item, .artdeco-entity-lockup__caption, .job-search-card__location"},
  {name:"Naukri",start:"/jobs-in-india",host:"www.naukri.com",search:"^/(?:(?:[^/]+-)?jobs(?:-[^/]*)?|mnjuser/(?:recommendedjobs|jobs))/?$",listing:"^/job-listings-[^/]+-[0-9]+/?$",
    card:".srp-jobtuple-wrapper, .jobTuple, .cust-job-tuple, .jobTupleHeader",company:".comp-name, .subTitle, .companyName",location:".locWdth, .location"}
];

// Old selections may contain retired sites. Keep validation strict for new saves.
export function savedPortalHosts(hosts) {
  return portals.map(site=>site.host).filter(host=>Array.isArray(hosts) && hosts.includes(host));
}

export function selectedPortals(hosts) {
  if (!Array.isArray(hosts) || hosts.some(host=>!portals.some(site=>site.host===host))) throw Error("Choose a supported job site.");
  return portals.filter(site=>hosts.includes(site.host));
}

export function resultPage(href,site) {
  try {
    const url=new URL(href);
    return url.origin==="https://"+site.host && !url.username && !url.password &&
      new RegExp(site.search,"i").test(url.pathname) && !new RegExp(site.listing,"i").test(url.pathname);
  } catch { return false; }
}

// Serialized by chrome.scripting into the top frame. Never trust arbitrary anchors.
export function visibleListings(expected,site,advance=false) {
  if (location.href!==expected || location.origin!=="https://"+site.host ||
      !new RegExp(site.search,"i").test(location.pathname)) return null;
  const rows=[], seen=new Set(), path=new RegExp(site.listing,"i");
  const label=node=>(node?.innerText || "").trim().split("\n")[0].trim().slice(0,250);
  let lastCard;
  for (const link of document.querySelectorAll("a[href]")) {
    if (!link.getClientRects().length) continue;
    let url;
    try { url=new URL(link.href); } catch { continue; }
    if (url.origin!==location.origin || url.username || url.password || !path.test(url.pathname) || seen.has(url.pathname)) continue;
    const card=link.closest(site.card+", [data-job-card], [itemtype$='/JobPosting']");
    if (!card) continue;
    const title=label(link.querySelector("strong, [aria-hidden=true], [itemprop=title]")) || label(link) || link.title?.trim().slice(0,250);
    const company=label(card.querySelector(site.company+", [itemprop=hiringOrganization], [data-company]"));
    const place=label(card.querySelector(site.location+", [itemprop=jobLocation], [data-location]"));
    if (!company || !title || title===company || /^(apply|view job|save|details)$/i.test(title)) continue;
    seen.add(url.pathname);
    lastCard=card;
    const closed=/no longer accepting|applications? closed|position filled|job expired/i.test(card.innerText);
    const id=url.pathname.match(/(\d+)\/?$/)?.[1] || url.pathname;
    rows.push({company,title,location:{name:place},id,absolute_url:url.origin+url.pathname,closed,
      content:label(card.querySelector(".tags-gt, .skills, [itemprop=skills]"))});
    if (rows.length>=100) break;
  }
  // LinkedIn's search-results layout renders buttons. Only use an explicit
  // posting ID or a matching selected card and direct detail-panel link.
  if (site.host==="www.linkedin.com" && location.pathname.startsWith("/jobs/search-results/")) {
    const selectedId=new URL(expected).searchParams.get("currentJobId");
    const detail=Array.from(document.querySelectorAll("a[href]")).find(a=>{
      const url=new URL(a.href,expected);
      return url.origin===location.origin && url.pathname==="/jobs/view/"+selectedId+"/" && a.getClientRects().length;
    });
    if (detail && /^\d+$/.test(selectedId) && label(detail) && !seen.has(detail.pathname) && rows.length<100) {
      let panel=detail.parentElement;
      for (let depth=0;panel && depth<10;depth++,panel=panel.parentElement) {
        const companies=[...panel.querySelectorAll('a[href*="/company/"]')].filter(a=>a.origin===location.origin && label(a));
        if (!companies.length) continue;
        if (new Set(companies.map(a=>a.pathname)).size>1) break;
        const line=panel.innerText.split("\n").find(s=>/ · .*ago/i.test(s));
        if (!line) continue;
        const place=line.split(" · ")[0].trim().slice(0,250);
        seen.add(detail.pathname);
        rows.push({id:selectedId,company:label(companies[0]),title:label(detail),location:{name:place},
          absolute_url:location.origin+detail.pathname,closed:/no longer accepting|applications? closed|position filled|job expired/i.test(panel.innerText)});
        break;
      }
    }
    for (const card of document.querySelectorAll('[role="button"]')) {
      if (rows.length>=100) break;
      if (!card.getClientRects().length || !card.querySelector('[aria-label^="Dismiss "][aria-label$=" job"]')) continue;
      const lines=card.innerText.split("\n").map(s=>s.trim()).filter(Boolean);
      const title=lines[0]?.replace(/^Selected, /,"").replace(/\s*\(Verified job\)$/i,"").trim();
      const company=lines[1],place=lines[2];
      if (!title || !company || !place || company===title || [title,company,place].some(v=>v.length>250)) continue;
      const holder=card.closest("[data-job-id],[data-occludable-job-id]");
      let id=holder?.dataset.jobId || holder?.dataset.occludableJobId;
      if (!id && detail && label(detail)===title && (/^Selected, /.test(card.getAttribute("aria-label")||lines[0]) ||
          card.getAttribute("aria-selected")==="true" || card.getAttribute("aria-pressed")==="true")) id=selectedId;
      if (!/^\d+$/.test(id)) continue;
      const path="/jobs/view/"+id+"/";
      if (seen.has(path)) continue;
      seen.add(path);
      lastCard=card;
      rows.push({id,company,title,location:{name:place},absolute_url:location.origin+path,
        closed:/no longer accepting|applications? closed|position filled|job expired/i.test(card.innerText)});
    }
  }
  if (advance && document.visibilityState==="hidden" && location.href===expected)
    lastCard?.scrollIntoView({block:"start"});
  return rows;
}

export async function readPortals(hosts,signal) {
  return Promise.all(selectedPortals(hosts).map(async site=>{
    const result={name:site.name,rows:[],portal:true};
    const origin="https://"+site.host+"/*";
    try {
      if (!await chrome.permissions.contains({origins:[origin]})) return {...result,error:"Site access needed"};
      const open=await chrome.tabs.query({url:origin});
      const results=open.filter(t=>resultPage(t.url,site));
      const tabs=results.filter(t=>!t.discarded);
      if (!tabs.length) return {...result,error:results.length ? "Search tab is sleeping. Reopen it." :
        open.length ? "Open job results instead of a profile or feed." : "Open a job search tab"};
      result.tabs=Math.min(tabs.length,5);
      let missed=0, changed=0, failed=0;
      for (const tab of tabs.slice(0,5)) {
        if (signal?.aborted) break;
        try {
          const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:visibleListings,args:[tab.url,site]});
          if (frame?.result===null) { changed++; missed++; continue; }
          if (!frame?.result?.length) { missed++; continue; }
          result.rows.push(...frame.result);
        } catch { missed++; failed++; }
      }
      if (!result.rows.length) result.error=failed===result.tabs ? "Could not read tab. Check site access." :
        changed===result.tabs ? "Page changed. Wait for results and retry." :
        "No readable cards. Load results with direct job links.";
      else if (missed || tabs.length>5) result.warning="Partial tab coverage";
    } catch { result.error="Could not read job tabs"; }
    return result;
  }));
}
