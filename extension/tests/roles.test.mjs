import test from "node:test";
import assert from "node:assert/strict";
import {addAnswer, appendTerms, matchingGuides, roleGuides} from "../roles.mjs";
import {assess, boardDetails} from "../matching.mjs";
import {findResumeJobs, resumeTerms} from "../resume-discovery.mjs";
import {searchCriteria} from "../search.mjs";
import {normalizeProfile} from "../model.mjs";

async function board(resume, prefs, rows) {
  const jobs = rows.map(([title, content], id) => ({
    title, content, id: id+1, absolute_url: "https://example.org/" + id
  }));
  const fetcher = async () => ({ok:true, json:async () => ({jobs})});
  const result = await findResumeJobs(resumeTerms(resume), fetcher, [], prefs, "greenhouse sample Fixture");
  return result.jobs.map(job => job.title);
}

for (const [role, alias, skill] of [
  ["Product Manager", "Product Management Lead", "Product discovery"],
  ["HR Manager", "People Operations Manager", "Payroll"],
  ["HR Business Partner", "HRBP", "Workforce planning"],
  ["Talent Acquisition Specialist", "Technical Recruiter", "Sourcing"],
  ["Data Analyst", "BI Analyst", "Power BI"],
  ["Product Designer", "UX Designer", "Figma"],
  ["Digital Marketing Manager", "Online Marketing Manager", "SEO"],
  ["Customer Success Manager", "Client Success Manager", "Customer retention"]
]) {
  test(role + " finds equivalent titles from a résumé and from explicit preferences", async () => {
    const resume = role + " " + skill;
    const rows = [[alias, skill], ["Backend Engineer","Java"], ["Project Manager",""]];
    assert.deepEqual(await board(resume, {}, rows), [alias]);
    const prefs = {role, skills:skill, experience:"4 years"};
    assert.deepEqual(await board("Backend Engineer", prefs, [...rows, [role, "8 years of experience"]]), [alias]);
    const fit = assess({company:"Example", title:alias, ...boardDetails(skill,alias)}, prefs, resumeTerms(resume));
    assert.ok(fit.matched.includes(skill));
    assert.match(fit.breakdown,/Role 20\/20/);
    assert.ok(searchCriteria(prefs).includes(alias.replace("Technical ", "")));
    assert.ok(!searchCriteria(prefs).includes("Java"));
  });
}

test("technical ranking stays isolated, including HR language in engineering vacancies", async () => {
  const prefs = {role:"Java Backend Engineer, Software Engineer II", skills:"Spring Boot, Redis", experience:"3+ years"};
  const text = "Spring Boot, Employee relations, Payroll, Compliance";
  assert.deepEqual(boardDetails(text,"Software Engineer II",true).preferredSkills, ["Spring Boot"]);
  assert.deepEqual(await board("Java Software Engineer. Worked with a Product Manager.", prefs, [
    ["HR Manager",text], ["Software Engineer II",text], ["Backend Engineer",""], ["Frontend Engineer",text],
    ["Backend Engineer", "5 years of experience"]
  ]), ["Software Engineer II","Backend Engineer"]);
  assert.doesNotMatch(searchCriteria(prefs),/HRBP|Product Manager|\bRecruiter\b/);
});

test("free-text roles still work and broad abbreviations do not choose a profession", async () => {
  assert.deepEqual(matchingGuides("PM, TA, IT",new Set()), []);
  assert.deepEqual(await board("Copy Editor", {role:"Copy Editor"}, [["Copy Editor",""],["HR Manager",""]]), ["Copy Editor"]);
  assert.deepEqual(await board("Human Resources", {role:"HR Manager, HRBP"}, [["HRBP",""],["Human Resources Manager",""]]).then(r=>r.sort()), ["HRBP","Human Resources Manager"]);
  assert.equal(roleGuides.every(guide=>guide.skills.join(", ").length <= 200), true);
});

test("suggestions never truncate or replace saved skills and screening answers", () => {
  assert.equal(appendTerms("Java, SQL",["sql","Excel"]), "Java, SQL, Excel");
  assert.throws(()=>appendTerms("x".repeat(198),["Excel"]));
  const before = normalizeProfile({javaYears:"2",springYears:"1",answerBank:"Favorite tool? = Example"});
  const answerBank = addAnswer(before.answerBank, "Years of experience in payroll *", "3");
  const after = normalizeProfile({...before,answerBank});
  assert.deepEqual(after,{...before,answerBank:"Favorite tool? = Example\nYears of experience in payroll = 3"});
  assert.throws(()=>addAnswer(answerBank,"YEARS of experience in payroll","2"));
  assert.throws(()=>addAnswer("x".repeat(3998),"Favorite tool?","Other"));
  assert.throws(()=>addAnswer("","Favorite tool?","Unclear = Other"));
});
