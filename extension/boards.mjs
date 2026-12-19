import {publicDetails} from "./matching.mjs";

// Public Greenhouse board IDs. A saved custom list always takes precedence.
export const defaultBoards = `greenhouse 2k 2K
greenhouse 2u 2U
greenhouse adyen Adyen
greenhouse affirm Affirm
greenhouse agoda Agoda
greenhouse airtable Airtable
greenhouse algolia Algolia
greenhouse alphagrepsecurities AlphaGrep Securities
greenhouse anthropic Anthropic
greenhouse appdirect AppDirect
greenhouse arcesiumllc Arcesium LLC
greenhouse axon Axon
greenhouse betterhelp BetterHelp
greenhouse beyondtrust BeyondTrust
greenhouse billcom BILL
greenhouse binance Binance
greenhouse bloomreach Bloomreach
greenhouse braze Braze
greenhouse brighthire BrightHire
greenhouse bybit Bybit
greenhouse calendly Calendly
greenhouse canonical Canonical
greenhouse capco Capco
greenhouse chargepoint ChargePoint
greenhouse cision Cision
greenhouse cloudflare Cloudflare
greenhouse codesignal CodeSignal
greenhouse commercetools commercetools
greenhouse contentful Contentful
greenhouse datacamp DataCamp
greenhouse deliveroo Deliveroo
greenhouse demandbase Demandbase
greenhouse discord Discord
greenhouse dreamgames Dream Games
greenhouse dunnhumby dunnhumby
greenhouse elastic Elastic
greenhouse expel Expel
greenhouse falconx FalconX
greenhouse flexport Flexport
greenhouse fourkites FourKites
greenhouse generalassembly General Assembly
greenhouse gitlab GitLab
greenhouse gofundme GoFundMe
greenhouse gomotive Motive
greenhouse grafanalabs Grafana Labs
greenhouse groww Groww
greenhouse guidepoint Guidepoint
greenhouse gusto Gusto, Inc.
greenhouse hackerrank HackerRank
greenhouse healthie Healthie
greenhouse imc IMC
greenhouse india AQR India
greenhouse inmobi InMobi
greenhouse instabase Instabase
greenhouse instawork Instawork
greenhouse intercom Fin
greenhouse iterable Iterable
greenhouse jumio Jumio
greenhouse khanacademy Khan Academy
greenhouse knowbe4 KnowBe4
greenhouse komodohealth Komodo Health
greenhouse labelbox Labelbox
greenhouse launchdarkly LaunchDarkly
greenhouse lightningai Lightning AI
greenhouse mavenclinic Maven Clinic
greenhouse mixpanel Mixpanel
greenhouse modernhealth Modern Health
greenhouse moloco Moloco
greenhouse mongodb MongoDB
greenhouse netlify Netlify
greenhouse newrelic New Relic
greenhouse okx OKX
greenhouse onetrust OneTrust
greenhouse pagerduty PagerDuty
greenhouse paypay PayPay
greenhouse pdtpartners PDT Partners
greenhouse pingcap TiDB
greenhouse platformscience Platform Science
greenhouse purestorage Everpure
greenhouse razorpaysoftwareprivatelimited Razorpay Software Private Limited
greenhouse reddit Reddit
greenhouse remotecom Remote
greenhouse render Render
greenhouse retool Retool
greenhouse rockstargames Rockstar Games
greenhouse scaleai Scale AI
greenhouse schonfeld Schonfeld
greenhouse sezzle Sezzle
greenhouse shift4 Shift4
greenhouse shipmonk ShipMonk
greenhouse singlestore SingleStore
greenhouse stackadapt StackAdapt
greenhouse starburst Starburst
greenhouse stripe Stripe
greenhouse sumologic Sumo Logic
greenhouse tempus Tempus
greenhouse thefork The Fork
greenhouse thetradedesk The Trade Desk
greenhouse tide Tide
greenhouse togetherai Together AI
greenhouse tripadvisor Tripadvisor
greenhouse tripledotstudios Tripledot Studios
greenhouse turing Turing
greenhouse twilio Twilio
greenhouse twitch Twitch
greenhouse udacity Udacity
greenhouse upwork Upwork
greenhouse vercel Vercel
greenhouse via Via
greenhouse virtu Virtu Financial
greenhouse vonage Vonage
greenhouse worldquant WorldQuant
greenhouse yext Yext
greenhouse yougov YouGov
greenhouse yugabyte YugabyteDB
greenhouse zetaglobal Zeta Global
greenhouse zinnia Zinnia
greenhouse zinnov Zinnov
greenhouse zocdoc Zocdoc
greenhouse zscaler Zscaler`;

const hosts = {greenhouse:"boards-api.greenhouse.io", lever:"api.lever.co", ashby:"api.ashbyhq.com",
  smartrecruiters:"api.smartrecruiters.com"};

export function boardsFrom(value = defaultBoards) {
  const lines = [...new Set(value.trim().split(/\r?\n/).map(s=>s.trim()).filter(Boolean))];
  if (!lines.length || lines.length>160) throw Error("Choose 1–160 boards, one per line.");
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

export async function boardRows(board,fetcher,signal,mayMatch) {
  // For large Greenhouse lists, skip the description payload entirely on
  // boards with no possible target location or only old postings.
  const indexOnly=board.provider==="greenhouse" && mayMatch;
  const url=indexOnly ? board.url.split("?")[0] : board.url;
  const response = await fetcher(url,{credentials:"omit",redirect:"error",cache:"no-cache",signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000)});
  if (!response.ok) throw Error(board.company);
  const data = await response.json();
  const rows = board.provider === "lever" ? data : board.provider === "smartrecruiters" ? data.content : data.jobs;
  if (!Array.isArray(rows)) throw Error("Unexpected board response");
  if (indexOnly && rows.some(row=>row && row.content===undefined && mayMatch(row))) {
    return boardRows(board,fetcher,signal);
  }
  if (board.provider === "greenhouse") return rows.filter(Boolean).map(({id,absolute_url,title,location,content,updated_at,first_published})=>
    ({id,absolute_url,title,location,content,updated_at,details:publicDetails({postedDate:first_published?.slice(0,10)})}));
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
