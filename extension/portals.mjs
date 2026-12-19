// Read only rendered search results. Do not navigate, use account APIs or
// persist search URLs, page text, session identifiers or applicant details.
export const portals = [
  {name:"LinkedIn",start:"/jobs/search/", host:"www.linkedin.com", search:"^/jobs/(?:search|collections)(?:/|$)", listing:"^/jobs/view/(?:[^/]+-)?[0-9]+/?$",
    card:".job-card-container, .jobs-search-results__list-item, .base-card, li[data-occludable-job-id]",
    company:".artdeco-entity-lockup__subtitle, .job-card-container__primary-description, .base-search-card__subtitle",
    location:".job-card-container__metadata-item, .artdeco-entity-lockup__caption, .job-search-card__location"},
  {name:"Naukri",start:"/jobs-in-india",host:"www.naukri.com",search:"^/(?:(?:[^/]+-)?jobs(?:-[^/]*)?|mnjuser/(?:recommendedjobs|jobs))/?$",listing:"^/job-listings-[^/]+-[0-9]+/?$",
    card:".srp-jobtuple-wrapper, .jobTuple, .cust-job-tuple, .jobTupleHeader",company:".comp-name, .subTitle, .companyName",location:".locWdth, .location"},
  {name:"Instahyre",start:"/candidate/opportunities/",host:"www.instahyre.com",search:"^/(?:candidate/opportunities|search-jobs|jobs|[a-z0-9-]+-jobs)(?:/|$)",listing:"^/[a-z0-9-]+-[0-9]+/?$",
    card:".opportunity, .opportunity-card, .job-card, .opportunity-container, .employer-block, .opportunity-item",company:".company-name, .employer-name, .employer-job-name .company",title:".job-title, .job-name, .employer-job-name .designation",location:".locations, .job-location, .location"},
  {name:"Wellfound",start:"/jobs",host:"wellfound.com",search:"^/(?:jobs/?$|jobs/search(?:/|$)|(?:role|location|role-and-location)/)",listing:"^/jobs/[0-9]+-[^/]+/?$",
    card:"[data-test='StartupResult'], [data-testid='job-card'], article",company:"[data-test='startup-link'], a[href^='/company/']",location:"[data-test='job-location'], .location"},
  {name:"Foundit",start:"/search/jobs-in-india",host:"www.foundit.in",search:"^/(?:search|srp)(?:/|$)",listing:"^/job/[^/]+-[0-9]+/?$",
    card:".card-apply-content, .job-card, .srpResultCard, .jobWrapper",company:".companyName, .company-name, .companyNameLink",location:".location, .job-location, .loc"},
  {name:"Shine",start:"/job-search/jobs",host:"www.shine.com",search:"^/job-search/",listing:"^/jobs/[^/]+/[^/]+/[0-9]+/?$",
    card:"[class*='jobCard_jobCard'], article, .job-card",company:"[class*='companyName'], .company-name",location:"[class*='location'], .location"}
];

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
export function visibleListings(expected,site) {
  if (location.href!==expected || location.origin!=="https://"+site.host ||
      !new RegExp(site.search,"i").test(location.pathname)) return null;
  const rows=[], seen=new Set(), path=new RegExp(site.listing,"i");
  const label=node=>(node?.innerText || "").trim().split("\n")[0].trim().slice(0,250);
  for (const link of document.querySelectorAll("a[href]")) {
    if (!link.getClientRects().length) continue;
    let url;
    try { url=new URL(link.href); } catch { continue; }
    if (url.origin!==location.origin || url.username || url.password || !path.test(url.pathname) || seen.has(url.pathname)) continue;
    const card=link.closest(site.card+", [data-job-card], [itemtype$='/JobPosting']");
    if (!card) continue;
    let title=(site.title && label(card.querySelector(site.title))) || label(link.querySelector("strong, [aria-hidden=true], [itemprop=title]")) || label(link) || link.title?.trim().slice(0,250);
    let company=label(card.querySelector(site.company+", [itemprop=hiringOrganization], [data-company]"));
    if (site.host==="www.instahyre.com" && !company) {
      // Some cards use a single “Employer - Role” heading and a separate
      // details link. Only accept a complete heading on the linked card.
      const heading=label(card.querySelector(".employer-job-name"));
      const pair=heading.match(/^(.+?)\s+[-–—]\s+(.+)$/);
      if (pair) [,company,title]=pair;
      else if (heading && heading!==title) company=heading;
    }
    const place=label(card.querySelector(site.location+", [itemprop=jobLocation], [data-location]"));
    if (!company || !title || title===company || /^(apply|view job|save|details)$/i.test(title)) continue;
    seen.add(url.pathname);
    const closed=/no longer accepting|applications? closed|position filled|job expired/i.test(card.innerText);
    const id=url.pathname.match(/(\d+)\/?$/)?.[1] || url.pathname;
    rows.push({company,title,location:{name:place},id,absolute_url:url.origin+url.pathname,closed,
      content:label(card.querySelector(".tags-gt, .skills, [itemprop=skills]"))});
    if (rows.length>=100) break;
  }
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
