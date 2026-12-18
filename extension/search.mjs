export function normalizeSearchPreferences(values = {}) {
  const preferences = {};
  for (const key of ["role", "experience", "locations", "compensation", "skills", "joining", "relocation", "relocationMin"]) {
    preferences[key] = typeof values[key] === "string" ? values[key].trim().slice(0, 200) : "";
  }
  if (!/^\d+(?:\.\d+)?$/.test(preferences.relocationMin) || Number(preferences.relocationMin) <= 0) preferences.relocationMin = "";
  return {...preferences, includeUnlisted: values.includeUnlisted !== false};
}

export function searchCriteria(values, daily = false) {
  const {role, experience, locations, compensation, includeUnlisted, skills, joining, relocation, relocationMin} = normalizeSearchPreferences(values);
  return [
    daily ? "Find up to three verified openings." : "Find up to twelve fresh, high-fit openings. Return fewer if you cannot verify enough matches.",
    role && `Role and skills: ${role}.`, experience && `Experience: ${experience}.`,
    locations && `Locations in descending priority: ${locations}.`, compensation && `Compensation target: ${compensation}.`,
    includeUnlisted ? "Include jobs with undisclosed pay and label it unlisted." : "Only include jobs with disclosed compensation.",
    skills && `Prefer these skills when ranking: ${skills}.`, joining && `Joining availability: ${joining}.`,
    relocation && relocationMin && `Last priority only: ${relocation}. Require a disclosed annual INR compensation range reaching ₹${relocationMin} LPA. Show the range. ${includeUnlisted ? "For undisclosed pay require dated, linked evidence for the same employer, comparable role level and Indian market reaching this budget. Label the salary unlisted and the budget inferred." : "Exclude unlisted pay."} Skip unsupported roles. Rank by fit within each location tier.`,
    daily ? "Check descriptions and titles. Prioritize the last 72 hours, then widen to seven days." : "Use the most recently supplied résumé and the preferences above. Separate professional experience from personal projects. Check descriptions as well as job titles. Prioritize the last 72 hours and widen to seven days for strong matches. Deduplicate by employer and requisition or canonical listing URL.",
    daily ? "Search employer sites and job boards. Skip closed or unverifiable openings." : "Use the résumé or skills summary provided. Search employer career pages, LinkedIn Jobs, Naukri, employer Workday portals and other job boards. Verify the specific opening, company and listing URL. Include active listings even when Apply requires signing in or the form cannot be automated. Set applicationMethod to manual for these and give the original job-specific HTTPS link. Skip generic login pages and search results. Also include current public employer or recruiter posts explicitly inviting applications by email for the exact role. Label these Apply by email, quote the published recipient in the shortlist, and use the HTTPS invitation page as the source. Skip closed, expired or unverifiable routes."
  ].filter(Boolean).join("\n");
}

export function searchPrompt(values) {
  return [searchCriteria(values),
    "Send only public job metadata: company, title, location, requisition (blank if unknown), and url. For email invitations also set applicationMethod to email. Call queue_jobs in groups of at most three, or return one JSON object with a jobs array for manual import. Do not send messages or submit applications."
  ].filter(Boolean).join("\n");
}
