import {matchingGuides} from "./roles.mjs";
import {resultPage,visibleListings} from "./portals.mjs";

// Only saved role/location labels or fixed vocabulary can become URL fields.
function labels(value="") {
  return value.split(/[,;|/\n]/).map(s=>s.trim().replace(/\s+/g," "))
    .filter(s=>/^[\p{L}][\p{L}\d .+#&()-]{0,59}$/u.test(s) && !/\d{4}/.test(s));
}
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");

export function portalQueries(prefs,terms,slot) {
  const roles=labels(prefs.role).map(role=>role
    .replace(/^(?:permanent|full[ -]time)\s+/i,"").replace(/\s*\(.*\)$/,"")
    .replace(/\s+roles? at .*/i,"").trim()).filter(Boolean);
  const keywords=new Set(terms);
  const guides=matchingGuides(prefs.role||"",keywords);
  const titles=roles.concat(guides.flatMap(g=>g.titles));
  const backend=roles.length ? /\bback[ -]?end\b/i.test(roles.join(" ")) :
    !titles.length && (keywords.has("backend") || keywords.has("spring boot"));
  if (backend) {
    if (/\bjava\b/i.test([prefs.role,prefs.skills].join(" ")) || (!roles.length && keywords.has("java")))
      titles.push("Java Backend Developer","Spring Boot Developer","Java Microservices Developer");
    titles.push("Backend Engineer","Software Engineer II","SDE 2 Backend");
  }
  if (!titles.length && keywords.has("software engineer")) titles.push("Software Engineer");
  const unique=[...new Map(titles.map(t=>[t.toLowerCase(),t])).values()];
  const places=labels(prefs.locations);
  if (prefs.relocationMin) places.push(...labels(prefs.relocation));
  const first={role:unique[0]||"",place:places[0]||""};
  const other={role:unique.length>1 ? unique[1+slot%(unique.length-1)] : first.role,
    place:places.length>1 ? places[1+slot%(places.length-1)] : first.place};
  return [first,other];
}

export function searchUrl(site,{role,place}) {
  const url=new URL("https://"+site.host+site.start);
  const title=slug(role), city=slug(place);
  if (!title) return url.href;
  switch(site.name) {
    case "LinkedIn":
      url.searchParams.set("keywords",role);
      if (place) url.searchParams.set("location",place);
      url.searchParams.set("sortBy","DD");
      url.searchParams.set("f_TPR","r604800");
      break;
    case "Naukri": url.pathname="/"+title+"-jobs"+(city?"-in-"+city:""); break;
  }
  return url.href;
}

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freshCards(site,url,signal) {
  if (signal.aborted || !resultPage(url,site)) return [];
  const tab=await chrome.tabs.create({url,active:false});
  const seen=new Map();
  const deadline=Date.now()+9500;
  let owned=true, page, reads=0;
  const activated=info=>{if (info.tabId===tab.id) owned=false;};
  chrome.tabs.onActivated.addListener(activated);
  try {
    while (owned && !signal.aborted && Date.now()<deadline) {
      await delay(500);
      const current=await chrome.tabs.get(tab.id);
      if (current.active || current.pinned || !owned) { owned=false; break; }
      if (signal.aborted) break;
      if (current.pendingUrl || !current.url || current.url==="about:blank") continue;
      if (!resultPage(current.url,site)) {
        if (current.status==="complete") throw Error("redirect");
        continue;
      }
      if (page && page!==current.url) break;
      const [frame]=await chrome.scripting.executeScript({target:{tabId:tab.id},
        func:visibleListings,args:[current.url,site,reads<2]});
      if (!frame?.result?.length) continue;
      page=current.url;
      for (const row of frame.result) seen.set(row.absolute_url,row);
      if (++reads>=3 || seen.size>=100) break;
    }
    return [...seen.values()].slice(0,100);
  } finally {
    const last=await chrome.tabs.get(tab.id).catch(()=>null);
    chrome.tabs.onActivated.removeListener(activated);
    if (owned && last && !last.active && !last.pinned && (!page || page===last.url))
      await chrome.tabs.remove(tab.id).catch(()=>{});
  }
}

// Read existing tabs first, then add fresh results without navigating a user's tabs.
export async function refreshPortals(sites,results,prefs,terms,signal,now=new Date()) {
  const slot=Math.floor(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000)*2+Number(now.getHours()>=18);
  const queries=portalQueries(prefs,terms,slot);
  const pending=sites.entries();
  async function scan() {
    for (const [index,site] of pending) {
      const result=results[index];
      if (signal.aborted) return;
      const urls=new Set(queries.map(query=>searchUrl(site,query)));
      if (site.name==="LinkedIn" && urls.size===1 && queries[0].role) {
        const next=new URL(searchUrl(site,queries[0]));
        next.searchParams.set("start","25");
        urls.add(next.href);
      }
      const rows=new Map(result.rows.map(row=>[row.absolute_url,row]));
      let succeeded=0, issue;
      for (const url of urls) {
        if (signal.aborted) return;
        try {
          if (!await chrome.permissions.contains({origins:["https://"+site.host+"/*"]})) {
            issue="Site access needed";
            break;
          }
          const cards=await freshCards(site,url,signal);
          if (!cards.length) { issue="No readable cards. Check results or sign in."; continue; }
          succeeded++;
          for (const row of cards) rows.set(row.absolute_url,row);
        } catch {
          issue="Search unavailable. Check sign-in or open results manually.";
          break;
        }
      }
      result.rows=[...rows.values()];
      result.searches=succeeded;
      if (rows.size) {
        delete result.error;
        if (issue) result.warning=issue;
      } else result.error=issue || "No readable cards";
    }
  }
  await Promise.all(sites.map(()=>scan()));
}
