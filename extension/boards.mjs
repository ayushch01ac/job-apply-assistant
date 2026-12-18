import {publicDetails} from "./matching.mjs";

export const defaultBoards = [
  "greenhouse mongodb MongoDB", "greenhouse gitlab GitLab", "greenhouse stripe Stripe",
  "greenhouse razorpay Razorpay", "greenhouse elastic Elastic", "greenhouse cloudflare Cloudflare"
].join("\n");

const hosts = {greenhouse:"boards-api.greenhouse.io", lever:"api.lever.co", ashby:"api.ashbyhq.com",
  smartrecruiters:"api.smartrecruiters.com"};

export function boardsFrom(value = defaultBoards) {
  const lines = [...new Set(value.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  if (!lines.length || lines.length>24) throw Error("Choose 1–24 boards, one per line.");
  return lines.map(line=>{
    const [provider, token,...name] = line.split(/\s+/);
    if (!Object.hasOwn(hosts,provider) || !/^[a-z0-9_-]{1,80}$/i.test(token ?? "") || !name.length || name.join(" ").length>100)
      throw Error("Use provider, board ID and employer name on each line.");
    const origin = "https://"+hosts[provider];
    const path = {
      greenhouse:"/v1/boards/"+token+"/jobs?content=true",
      lever:"/v0/postings/"+token+"?mode=json",
      ashby:"/posting-api/job-board/"+token,
      smartrecruiters:"/v1/companies/"+token+"/postings?limit=100"
    }[provider];
    return {provider,token,company:name.join(" "),origin,url:origin+path};
  });
}

export async function boardRows(board,fetcher) {
  const response = await fetcher(board.url,{credentials:"omit",redirect:"error",cache:"no-cache",signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error(board.company);
  const data = await response.json();
  const rows = board.provider === "lever" ? data : board.provider === "smartrecruiters" ? data.content : data.jobs;
  if (!Array.isArray(rows)) throw Error("Unexpected board response");
  if (board.provider === "greenhouse") return rows.map(({id,absolute_url,title,location,content,updated_at})=>
    ({id,absolute_url,title,location,content,updated_at}));
  return rows.filter(r=>r && r.isListed !== false).map(r=>{
    if (board.provider==="smartrecruiters") {
      const place = r.location ?? {};
      return {id:r.id,title:r.name,absolute_url:"https://jobs.smartrecruiters.com/"+board.token+"/"+encodeURIComponent(r.id),
        location:{name:[place.city,place.region,place.country].filter(Boolean).join(", ")},
        details:publicDetails({postedDate:r.releasedDate?.slice(0,10)})};
    }
    const ashby = board.provider==="ashby";
    const url = ashby ? r.jobUrl : r.hostedUrl;
    return {id:r.id || (url && URL.canParse(url) && new URL(url).pathname.split("/").filter(Boolean).at(-1)),
      title:ashby ? r.title : r.text, absolute_url:url,
      location:{name:ashby ? r.location : r.categories?.location},
      content:[r.descriptionPlain, r.additionalPlain,...(r.lists ?? []).map(item=>item.content)].join(" "),
      details:publicDetails({postedDate:r.publishedAt?.slice(0,10),workMode:r.workplaceType})};
  });
}
