import {canonical, requisitionKeys} from "./model.mjs";

const week=7*86400000;
export const foundAt=row=>row.firstSeen??row.at;

// Build once per scan or render. Equal job titles alone do not identify a vacancy.
export function trackedIndex(jobs) {
  const urls=new Set(jobs.map(job=>canonical(job.url)).filter(Boolean));
  const ids=new Set(jobs.flatMap(requisitionKeys));
  return job=>urls.has(canonical(job.url)) || requisitionKeys(job).some(id=>ids.has(id));
}

export function activeReview(rows,jobs,dismissed=[],now=Date.now()) {
  const tracked=trackedIndex(jobs);
  const hidden=new Set(dismissed);
  return rows.filter(({job,at})=>{
    const key=canonical(job.url);
    if (!key || !(at>now-week) || hidden.has(key) || tracked(job)) return false;
    hidden.add(key);
    return true;
  }).sort((a,b)=>foundAt(b)-foundAt(a) || (b.job.postedDate??"").localeCompare(a.job.postedDate??""));
}

export function mergeReview(previous,result,jobs,dismissed) {
  const {report,review,rechecked}=result;
  const prior=new Map(previous.map(row=>[canonical(row.job.url),row]));
  const fresh=review.map(row=>{
    const old=prior.get(canonical(row.job.url));
    return {...row,at:report.at,firstSeen:old ? foundAt(old) : report.at};
  });
  const carry=previous.filter(row=>!rechecked.has(canonical(row.job.url)));
  const rows=activeReview([...fresh,...carry],jobs,dismissed).slice(0,100);
  for (const source of report.sources) if (source.portal)
    source.newLeads=rows.filter(row=>row.site===source.name && !prior.has(canonical(row.job.url))).length;
  return rows;
}
