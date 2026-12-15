import {webUrl} from "./model.mjs";

export const feedOrigin = "http://127.0.0.1/*";
export const feedUrl = "http://127.0.0.1:43117/v1/shortlist";
export const feedAlarm = "local-shortlist";
const weekMs = 7 * 24 * 60 * 60 * 1000;

export function feedJobs(feed, now = Date.now()) {
  if (feed?.format !== "job-apply-assistant/v1" || !Array.isArray(feed.batches) || feed.batches.length > 40) {
    throw new Error("The local bridge did not return a valid shortlist.");
  }
  return feed.batches.flatMap(batch => {
    const createdAt = Date.parse(batch?.publishedAt);
    if (!Number.isFinite(createdAt) || now - createdAt > weekMs || createdAt - now > 5 * 60_000 ||
        !Array.isArray(batch.jobs) || batch.jobs.length > 3) return [];
    return batch.jobs.filter(job => webUrl(job?.url) && typeof job.company === "string" &&
      job.company.trim() && typeof job.title === "string" && job.title.trim()).map(job => ({
      company: job.company, title: job.title, location: job.location, requisition: job.requisition, url: job.url
    }));
  });
}

export async function downloadFeed(token, fetcher = fetch) {
  let response;
  try {
    response = await fetcher(feedUrl, {
      headers: {Authorization: "Bearer " + token}, credentials: "omit", cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(5000)
    });
  } catch {
    throw new Error("Start the local bridge with npm start, then sync again.");
  }
  if (response.status === 401) throw new Error("Pair again with the token printed by the local bridge.");
  if (!response.ok) throw new Error("The local bridge could not return the shortlist.");
  const body = await response.text();
  if (body.length > 450_000) throw new Error("The local shortlist is larger than expected.");
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("The local bridge returned an invalid response.");
  }
  return feedJobs(payload);
}
