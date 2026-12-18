// Suggestions are search terms, never claims about the applicant. Keep broad
// abbreviations such as PM and TA out of title matching unless typed explicitly.
export const roleGuides = [
  {
    titles: ["Product Manager", "Product Management Lead", "Manager Product Management"],
    skills: ["Product strategy", "Product discovery", "Roadmapping", "User research", "Product analytics", "A/B testing", "Prioritization", "Jira"],
    topics: ["product management", "product discovery", "roadmapping"]
  },
  {
    titles: ["HR Manager", "Human Resources Manager", "Human Resource Manager", "People Operations Manager", "Manager Human Resources", "Manager HR"],
    skills: ["Employee relations", "Performance management", "Payroll", "HRIS", "HR operations", "Employee engagement", "Compliance"],
    topics: ["human resources", "employee relations", "payroll"]
  },
  {
    titles: ["HR Business Partner", "HRBP", "HR Partner", "Human Resources Business Partner", "Human Resource Business Partner", "People Business Partner"],
    skills: ["Workforce planning", "Organizational development", "Change management", "Employee relations", "Talent management", "Succession planning"],
    topics: ["HR business partnering", "workforce planning", "talent management"]
  },
  {
    titles: ["Talent Acquisition Specialist", "Recruiter", "Talent Acquisition Partner", "TA Specialist", "Talent Acquisition Associate", "Recruitment Specialist", "Talent Acquisition Executive"],
    skills: ["Talent acquisition", "Sourcing", "Recruiting", "Recruitment", "Candidate screening", "Interviewing", "ATS", "Employer branding"],
    topics: ["talent acquisition", "recruitment", "candidate sourcing"]
  },
  {
    titles: ["Data Analyst", "BI Analyst", "Business Intelligence Analyst"],
    skills: ["SQL", "Excel", "Tableau", "Power BI", "Data visualization", "Statistics"],
    topics: ["data analysis", "Power BI"]
  },
  {
    titles: ["Product Designer", "UX Designer", "User Experience Designer"],
    skills: ["Figma", "Prototyping", "User research", "Usability testing", "Interaction design", "Design systems"],
    topics: ["product design", "user research"]
  },
  {
    titles: ["Digital Marketing Manager", "Online Marketing Manager"],
    skills: ["SEO", "SEM", "Google Analytics", "Content marketing", "Paid media", "Campaign management"],
    topics: ["digital marketing", "SEO"]
  },
  {
    titles: ["Customer Success Manager", "Client Success Manager"],
    skills: ["Customer retention", "Onboarding", "Account management", "CRM", "Salesforce"],
    topics: ["customer success", "account management"]
  }
];

export const roleSkills = [...new Set(roleGuides.flatMap(guide => guide.skills))];

const normalize = value => value.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const aliases = new Map(roleGuides.map(guide => [guide, guide.titles.map(normalize)]));
const titleText = value => " " + normalize(value) + " ";

export function guideFor(title) {
  const text = titleText(title);
  return roleGuides.find(guide => aliases.get(guide).some(alias => text.includes(" " + alias + " ")));
}

export function titleMatches(title, guides) {
  const text = titleText(title);
  return guides.some(guide => aliases.get(guide).some(alias => text.includes(" " + alias + " ")));
}

// Multi-word phrases supplement the existing unigram/bigram résumé index.
// Stored résumés continue to work without extraction or migration.
const phrases = [...new Set([...aliases.values()].flat().concat(roleSkills.map(normalize)))]
  .filter(phrase => phrase.split(" ").length > 2);
export function resumePhrases(text) {
  const input = titleText(text);
  return phrases.filter(phrase => input.includes(" " + phrase + " "));
}

export function matchingGuides(role, terms) {
  if (!role.trim()) return roleGuides.filter(guide => aliases.get(guide).some(alias => terms.has(alias)));
  return [...new Set(role.split(/[,;|\n]/).map(guideFor).filter(Boolean))];
}

// Append entire entries only. A long suggestion must never truncate saved text.
export function appendTerms(value, suggestions) {
  const existing = new Set(value.split(/[,;|\n]/).map(normalize));
  const additions = suggestions.filter(term => !existing.has(normalize(term)));
  const result = [value, ...additions].filter(Boolean).join(", ");
  if (result.length > 200) throw Error("These suggestions exceed 200 characters. Copy just the terms you want.");
  return result;
}

export function addAnswer(bank, label, value) {
  const question = label.trim().replace(/\s*\*$/, "").trim();
  const answer = value.trim();
  if (question.length < 6 || !answer || [question, answer].some(s => / = |[\r\n]/.test(s))) {
    throw Error("Use a question of at least six characters and a single-line answer without the separator.");
  }
  const exact = s => s.normalize("NFKC").replace(/\s+/g," ").replace(/\s*\*$/,"").trim().toLowerCase();
  if (bank.split(/\r?\n/).some(line => exact(line.split(" = ")[0]) === exact(question))) {
    throw Error("This question is already saved. Edit its answer below.");
  }
  const result = [bank, question + " = " + answer].filter(Boolean).join("\n");
  if (result.length > 4000) throw Error("Keep the answer list within 4,000 characters.");
  return result;
}
