export function normalizeSearchPreferences(values = {}) {
  const preferences = {};
  for (const key of ["role", "experience", "locations", "compensation"]) {
    preferences[key] = typeof values[key] === "string" ? values[key].trim().slice(0, 200) : "";
  }
  return {...preferences, includeUnlisted: values.includeUnlisted !== false};
}

export function searchPrompt(values) {
  const {role, experience, locations, compensation, includeUnlisted} = normalizeSearchPreferences(values);
  return [
    "Find up to twelve fresh, high-fit openings. Return fewer if you cannot verify enough matches.",
    role && `Role and skills: ${role}.`, experience && `Experience: ${experience}.`,
    locations && `Locations: ${locations}.`, compensation && `Compensation target: ${compensation}.`,
    includeUnlisted ? "Include jobs with undisclosed pay and label it unlisted." : "Only include jobs with disclosed compensation.",
    "Use the résumé or skills summary provided. Prefer employer career pages. Check the exact requisition immediately before queuing: confirm an active application form or follow Apply to its matching form. Also include current public employer or recruiter posts explicitly inviting applications by email for the exact role. Label these Apply by email, quote the published recipient in the shortlist, and use the HTTPS invitation page as the source. Skip closed, expired or unverifiable routes.",
    "Send only public job metadata: company, title, location, requisition (blank if unknown), and url. For email invitations also set applicationMethod to email. Call queue_jobs in groups of at most three, or return one JSON object with a jobs array for manual import. Do not send messages or submit applications."
  ].filter(Boolean).join("\n");
}
