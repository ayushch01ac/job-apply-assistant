import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";
import {defaultProfile} from "../model.mjs";

const source = readFileSync(new URL("../content.js", import.meta.url), "utf8");
const fixtureProfile = {...defaultProfile, firstName: "Taylor", lastName: "Example", country: "India",
  joiningDate: "2030-01-20", expectedCtcLpa: "20"};

class Input {
  constructor(label, options = {}) {
    this.labels = [{textContent: label}];
    this.type = "text";
    this.events = [];
    Object.assign(this, options);
  }
  get value() { return this.savedValue ?? ""; }
  set value(value) { this.savedValue = value; }
  getClientRects() { return [1]; }
  closest() { return null; }
  getAttribute() { return null; }
  dispatchEvent(event) { this.events.push(event.type); }
}

class Select extends Input {
  get value() { return super.value; }
  set value(value) { super.value = value; }
}

function forms(fields = [],runtime) {
  const context = vm.createContext({
    chrome:{runtime},queueMicrotask,
    document: {
      querySelectorAll: () => fields,
      querySelector: () => ({querySelectorAll: () => []})
    },
    getComputedStyle: () => ({visibility: "visible"}),
    HTMLInputElement: Input, HTMLTextAreaElement: class {}, HTMLSelectElement: Select, Event
  });
  vm.runInContext(source, context);
  return context.jobApplyForms;
}

test("fills explicit fields and preserves typed answers, salary units and unknown fields", () => {
  const first = new Input("First name");
  const last = new Input("Last name", {savedValue: "Typed"});
  const mail = new Input("Email", {type: "email"});
  const pay = new Input("Expected CTC", {required: true});
  const payLpa = new Input("Expected CTC (LPA)", {type: "number"});
  const currentPay = new Input("Current CTC (LPA)", {type: "number"});
  const start = new Input("Earliest joining date", {type: "date"});
  const ambiguous = new Input("Notice period", {required: true});
  const consent = new Input("I agree to the terms", {type: "checkbox"});
  const result = forms([first, last, mail, pay, payLpa, currentPay, start, ambiguous, consent])
    .fill({...fixtureProfile, email: "taylor@example.org"}, null, false);
  assert.equal(first.value, "Taylor");
  assert.equal(last.value, "Typed");
  assert.equal(mail.value, "taylor@example.org");
  assert.equal(payLpa.value, "20");
  assert.equal(pay.value, "");
  assert.equal(currentPay.value, "");
  assert.equal(start.value, "2030-01-20");
  assert.equal(ambiguous.value, "");
  assert.equal(consent.value, "");
  assert.equal(result.filled, 4);
  assert.deepEqual([...result.review], ["expected ctc", "notice period"]);
  assert.deepEqual(first.events, ["input", "change"]);
});

test("matches saved employment details to the question and its units", () => {
  const field = (label, options) => new Input(label, options);
  const fields = [
    field("What is your current CTC (in LPA)?", {type: "number"}),
    field("Expected annual compensation in INR lakhs per annum"),
    field("Notice period (in days)", {type: "number"}),
    field("What is your notice period?"),
    field("Total work experience (years)", {type: "number"}),
    field("Preferred work location"), field("Portfolio URL"),
    field("Current CTC (INR)", {name: "currentCtcLpa"}),
    field("Notice period (months)", {id: "noticePeriodDays"}),
    field("Notice period", {type: "number"}),
    field("Notice period", {placeholder: "Months"}),
    field("Years of experience with Java", {id: "experienceYears"}),
    field("Current CTC (LPA)", {savedValue: "Already answered"}),
    new Select("Notice period in days", {options: [{value: "zero", textContent: "0 days"}]}),
    new Select("Total experience (years)", {options: [{value: "range", textContent: "3–5"}]})
  ];
  const answers = {...fixtureProfile, currentCtcLpa: "8.75", noticePeriodDays: "0",
    experienceYears: "3.5", preferredLocation: "Example City", portfolio: "https://portfolio.example"};
  assert.equal(forms(fields).fill(answers, null, true).filled, 8);
  assert.deepEqual(fields.map(input => input.value), ["8.75", "20", "0", "0 days", "3.5",
    "Example City", "https://portfolio.example", "", "", "", "", "", "Already answered", "zero", ""]);
});

test("a sign-in form gets no saved answers", () => {
  const email = new Input("Email", {type: "email"});
  const password = new Input("Password", {type: "password"});
  assert.match(forms([email, password]).fill(defaultProfile, null, true).blocked, /signing in/);
  assert.equal(email.value, "");
});

test("a job-details newsletter is not treated as an application", () => {
  const email = new Input("Email", {type: "email"});
  assert.match(forms([email]).fill(defaultProfile, null, false).blocked, /application form/);
  assert.equal(email.value, "");
});

test("an unfamiliar form with a hidden upload and split phone fills without a site adapter", () => {
  const name = new Input("", {id: "candidateName"});
  const email = new Input("Email ID", {type: "email", savedValue: "typed@example.net"});
  const phone = new Input("Enter your mobile number", {type: "tel"});
  class Select extends Input {
    get value() { return super.value; }
    set value(value) { super.value = value; }
  }
  const country = new Select("", {id: "candidateCountryCode", savedValue: "AU", options: [
    {value: "AU", textContent: "+61 Australia"}, {value: "IN", textContent: "+91 India"}
  ]});
  const file = new Input("", {id: "candidateResume", type: "file", files: [], accept: ".doc,.docx,.pdf", getClientRects: () => []});
  const privacy = "I consent to the collection and processing of my personal data in accordance with the company's privacy policy.";
  const consent = new Input(privacy, {type: "checkbox", checked: false, click() { this.checked = true; }});
  const terms = new Input("I agree to the terms and consent to a background check.", {
    type: "checkbox", checked: false, click() { this.checked = true; }
  });
  const fields = [name, email, phone, country, file, consent, terms];
  const form = {elements: fields, getClientRects: () => [1], closest: () => null, getAttribute: () => null,
    querySelectorAll(selector) {
      if (selector === "input[type=file]") return [file];
      if (selector === "input, textarea, select") return fields;
      return [];
    }
  };
  for (const field of fields) field.form = form;
  class Transfer {
    files = [];
    items = {add: file => this.files.push(file)};
  }
  const context = vm.createContext({
    document: {querySelectorAll: selector => selector === "form" ? [form] : []},
    getComputedStyle: () => ({visibility: "visible"}), HTMLInputElement: Input,
    HTMLTextAreaElement: class {}, HTMLSelectElement: Select, Event, DataTransfer: Transfer, File, atob
  });
  vm.runInContext(source, context);
  const profile = {...fixtureProfile, email: "saved@example.net", phone: "+91 98765-43210"};
  const {fillStandard} = context.jobApplyForms;
  const result = fillStandard(profile, null, false);
  assert.equal(result.filled, 2);
  assert.equal(result.review[0], "Upload résumé");
  assert.match(result.review[1], /collection and processing/);
  assert.equal(name.value, profile.firstName + " " + profile.lastName);
  assert.equal(email.value, "typed@example.net");
  assert.equal(country.value, "IN");
  assert.equal(phone.value, "9876543210");
  assert.deepEqual(country.events, ["input", "change"]);
  assert.equal(file.files.length, 0);
  assert.equal(consent.checked, false);

  phone.value = "typed";
  const withApproval = fillStandard(profile, {name: "Fixture.pdf", data: "JVBERi0="}, false, true);
  assert.equal(withApproval.attached, true);
  assert.equal(withApproval.consentChecked, true);
  assert.equal(phone.value, "typed");
  assert.equal(file.files[0].name, "Fixture.pdf");
  assert.equal(fillStandard(profile, {name: "Fixture.pdf", data: "JVBERi0="}, false, true).reused, true);
  assert.equal(fillStandard(profile, {name: "Different.pdf", data: "JVBERi0="}, false, true).attached, false);
  assert.equal(file.files[0].name, "Fixture.pdf");
  assert.equal(consent.checked, true);
  assert.equal(terms.checked, false);
});

test("confirmation requires a matching Keka requisition or an explicit confirmation after a submit attempt", () => {
  const {confirmation} = forms();
  assert.equal(confirmation("Keka", "99085", "/careers/success/99085", []), true);
  assert.equal(confirmation("Keka", "99085", "/careers/success/11111", []), false);
  assert.equal(confirmation("Keka", "99085", "/careers/applyjob/99085", []), false);
  assert.equal(confirmation("Workday", "R12692", "/apply", ["application submitted"], false), false);
  assert.equal(confirmation("Workday", "R12692", "/apply", ["application incomplete"], true), false);
  assert.equal(confirmation("Workday", "R12692", "/apply", ["application submitted"], true), true);
  assert.equal(confirmation("Ashby", "abc", "/application", ["application submitted"], true), false);
  assert.equal(confirmation("Standard form", "", "/receipt", ["application submitted"], false), false);
  assert.equal(confirmation("Standard form", "", "/receipt", ["application submitted"], true), true);
});

test("an unfamiliar site's standard form submits its own answers and pauses before attaching when declarations are present", () => {
  const name = new Input("Name");
  const email = new Input("Email ID", {type: "email"});
  const file = new Input("Upload résumé", {type: "file", files: [], accept: ".pdf"});
  const marketingEmail = new Input("Email", {type: "email"});
  const form = {
    innerText: "I agree to the privacy policy",
    elements: [name, email, file], getClientRects: () => [1], closest: () => null,
    getAttribute: key => key === "method" ? "post" : null,
    querySelector: () => null, querySelectorAll: selector => selector.startsWith("button") ? [button] : form.elements,
    checkValidity: () => Boolean(email.value && name.value && file.files.length)
  };
  const newsletter = {getClientRects: () => [1], closest: () => null, querySelectorAll: () => [marketingEmail]};
  let clicks = 0;
  const button = new Input("Apply Now", {type: "submit", form, innerText: "Apply Now", click: () => clicks++});
  class Transfer {
    files = [];
    items = {add: file => this.files.push(file)};
  }
  const context = vm.createContext({
    document: {querySelectorAll: selector => selector === "form" ? [form, newsletter] : [], querySelector: () => null},
    location: {href: "https://careers.example.net/apply/42", origin: "https://careers.example.net"},
    getComputedStyle: () => ({visibility: "visible"}), HTMLInputElement: Input, HTMLTextAreaElement: class {},
    HTMLSelectElement: class {}, Event, DataTransfer: Transfer, File, atob
  });
  vm.runInContext(source, context);
  const profile = {...fixtureProfile, email: "candidate@example.net"};
  const resume = {name: "Fixture.pdf", data: "JVBERi0="};
  const {fillStandard, submitStandard} = context.jobApplyForms;
  let result = fillStandard(profile, resume, true);
  assert.equal(result.filled, 2);
  assert.equal(result.submissionIssue.code, "declaration_required");
  assert.equal(file.files.length, 0);
  assert.equal(marketingEmail.value, "");
  assert.equal(clicks, 0);
  form.innerText = "Application";
  form.getAttribute = key => key === "method" ? "get" : null;
  assert.equal(fillStandard(profile, resume, true).submissionIssue.code, "unverified_submission_method");
  form.getAttribute = key => key === "method" ? "post" : null;
  result = fillStandard(profile, resume, true);
  assert.equal(result.attached, true);
  assert.equal(submitStandard(profile).clicked, true);
  assert.equal(clicks, 1);

  const hidden = new Input("Other email", {type:"email", getClientRects:()=>[],
    getAttribute:key=>key==="pattern" ? "[a-z-]+" : null});
  form.elements.push(hidden);
  assert.equal(submitStandard(profile).code, "invalid_field_pattern");
  assert.equal(fillStandard(profile, resume, true).submissionIssue.code, "invalid_field_pattern");
  assert.equal(clicks, 1);
  form.elements.pop();

  const privacy = "I consent to the processing of my personal data for this application in accordance with the privacy policy.";
  const consent = new Input(privacy, {type: "checkbox", required: true, checked: false, click() { this.checked = true; }});
  file.files = [];
  form.innerText = privacy;
  form.elements.push(consent);
  assert.equal(fillStandard(profile, resume, true).submissionIssue.code, "consent_or_selection_required");
  assert.equal(consent.checked, false);
  const withConsent = fillStandard(profile, resume, true, true);
  assert.equal(withConsent.consentChecked, true);
  assert.equal(withConsent.attached, true);
  assert.equal(submitStandard(profile, undefined, true).clicked, true);
  assert.equal(clicks, 2);

});

test("Keka auto-submit only clicks one fully verified form and stops at a declaration", () => {
  const first = new Input("First name", {savedValue: fixtureProfile.firstName});
  const last = new Input("Last name", {savedValue: fixtureProfile.lastName});
  const email = new Input("Email", {type: "email", savedValue: "taylor@example.org"});
  const resume = new Input("Résumé", {type: "file", files: [{name: "Resume.pdf"}]});
  let clicks = 0;
  const form = {
    elements: [first, last, email, resume], innerText: "Application",
    checkValidity: () => true, querySelector: () => null, getAttribute: () => null
  };
  const submitter = new Input("Submit", {innerText: "Submit", type: "submit", form, click: () => clicks++});
  const root = {querySelectorAll: selector => selector.startsWith("form") ? [submitter] : [], querySelector: () => null};
  const context = vm.createContext({
    document: {querySelector: () => root},
    location: {pathname: "/careers/applyjob/410", href: "https://fixture.keka.com/careers/applyjob/410", origin: "https://fixture.keka.com"},
    getComputedStyle: () => ({visibility: "visible"}),
    HTMLInputElement: Input, HTMLTextAreaElement: class {}, HTMLSelectElement: class {}, Event
  });
  vm.runInContext(source, context);
  const profile = {...fixtureProfile, email: "taylor@example.org"};
  assert.equal(context.jobApplyForms.submitKeka(profile, "411").code, "requisition_mismatch");
  form.innerText = "Application\nBy submitting you accept the privacy policy.";
  assert.equal(context.jobApplyForms.submitKeka(profile, "410").code, "declaration_required");
  assert.equal(clicks, 0);
  form.innerText = "Application";
  form.elements.push(new Input("Current CTC", {required: true}));
  assert.equal(context.jobApplyForms.submitKeka(profile, "410").fields[0], "current ctc");
  form.elements.pop();
  assert.equal(context.jobApplyForms.submitKeka(profile, "410").clicked, true);
  assert.equal(clicks, 1);
});

test("recognizes Workday automation IDs, LinkedIn labels and mobile fields without guessing salary or skill years", () => {
  const given = new Input("");
  given.getAttribute = key => key === "data-automation-id" ? "legalNameSection_firstName" : null;
  const family = new Input("Family Name *");
  const phone = new Input("Mobile phone number (required)", {maxLength: 10});
  const company = new Input("Enter your current company name");
  const referral = new Input("Reference phone", {type: "tel"});
  const fields = [given, family, phone, company, referral];
  const result = forms(fields).fill({...fixtureProfile, phone: "+91 9876543210", employer: "Demo"}, null, true);
  assert.equal(result.filled, 4);
  assert.deepEqual(fields.map(field => field.value), ["Taylor", "Example", "9876543210", "Demo", ""]);
});

test("custom answers require an explicit interactive fill and exact unambiguous questions",()=>{
  const fields=["Years of experience in Java","What inspires you?","What inspires you most?","Citizenship details","Expected CTC","Reason for switching"].map(label=>new Input(label));
  const root={getAttribute:()=>null,querySelectorAll:selector=>selector==="input, textarea, select"?fields:[]};
  const profile={...fixtureProfile,javaYears:"2",switchReason:"Example reason",answerBank:"What inspires you? = Example answer\nCitizenship details = hidden\nExpected CTC = hidden"};
  const {fillStep}=forms(fields);
  fillStep(profile,null,false,root);
  assert.deepEqual(fields.map(f=>f.value),["2","","","","",""]);
  fillStep(profile,null,false,root,true);
  assert.deepEqual(fields.map(f=>f.value),["2","Example answer","","","","Example reason"]);
  fields[1].value="";
  fillStep({...profile,answerBank:profile.answerBank+"\nWhat inspires you? = Another answer"},null,false,root,true);
  assert.equal(fields[1].value,"");
});

test("role-specific years use exact interactive answers only and leave ambiguous or protected fields alone", () => {
  const labels = ["Years of experience in product management", "How many years of experience do you have in recruitment?",
    "Years of experience in payroll", "Years of experience in HR business partnering", "Years of experience in recruitment (months)",
    "Years of experience in sourcing", "Team size", "Years of experience in salary planning", "Years of experience in Java",
    "Years of experience in Spring Boot", "Years of experience in user research"];
  const fields = labels.map(label => new Input(label, {type:"number"}));
  fields[5].savedValue="6";
  fields[10].max="1";
  const root={getAttribute:()=>null,querySelectorAll:selector=>selector==="input, textarea, select"?fields:[]};
  const profile = {...fixtureProfile,javaYears:"4",springYears:"1",experienceYears:"8",
    answerBank:labels.map(label=>label+" = 2").join("\n")};
  const {fillStep} = forms(fields);
  fillStep(profile,null,false,root);
  assert.deepEqual(fields.map(f=>f.value),["","","","","","6","","","4","1",""]);
  const result=fillStep(profile,null,false,root,true);
  assert.deepEqual(fields.map(f=>f.value),["2","2","2","2","","6","","","4","1",""]);
  assert.ok(result.review.includes("Check saved screening answer"));
});

test("field diagnostics count only first trusted changes and omit typed values and labels", async()=>{
  const messages=[];
  const runtime={id:"fixture",sendMessage:async message=>messages.push(message)};
  const field=label=>new Input(label,{
    addEventListener(type,fn){this.listener=fn;},
    removeEventListener(){delete this.listener;}
  });
  const first=field("First name"), empty=field("Unique question"), restricted=field("Gender");
  forms([first,empty,restricted],runtime).fill(fixtureProfile,null,true);
  await Promise.resolve();
  assert.equal(restricted.listener,undefined);
  first.listener({isTrusted:false});
  assert.equal(messages.length,1);
  first.listener({isTrusted:true});
  assert.equal(first.listener,undefined);
  empty.listener({isTrusted:true});
  assert.equal(messages[1].items[0].outcome,"edited");
  assert.equal(messages[2].items[0].outcome,"manual");
  assert.doesNotMatch(JSON.stringify(messages),/Taylor|Unique|Gender|First name/);
});

test("Lever-style invalid email pattern permits autofill but skips native validation and flags review", async()=>{
  const pattern="[a-zA-Z0-9.#$%&'*+\\/=?^_`{|}~][a-zA-Z0-9.!#$%&'*+\\/=?^_`{|}~-]*@[a-zA-Z0-9-]+";
  assert.throws(()=>new RegExp(pattern,"v"),SyntaxError);
  let reads=0;
  const email=new Input("Email",{type:"email",required:true,addEventListener(){},
    getAttribute:key=>key==="pattern"?pattern:null});
  Object.defineProperty(email,"validity",{get(){reads++;throw new SyntaxError("bad pattern");}});
  const root={getAttribute:()=>null,querySelectorAll:key=>key==="input, textarea, select"?[email]:[]};
  const {fillStep}=forms([email],{id:"test",sendMessage:async()=>{}});
  const result=fillStep({...fixtureProfile,email:"test@example.org"},null,false,root,true);
  await Promise.resolve();
  assert.equal(email.value,"test@example.org");
  assert.deepEqual([...result.review],["email"]);
  assert.equal(reads,0);
  assert.equal(email.getAttribute("pattern"),pattern);
  email.getAttribute=key=>key==="pattern"?".+@.+":null;
  assert.deepEqual([...fillStep(fixtureProfile,null,false,root).review],["email"]);
  assert.equal(reads,1);
});

test("well-formed patterns still respect native validation",()=>{
  const email=new Input("Email",{type:"email",validity:{valid:false},getAttribute:key=>key==="pattern"?".+@.+":null});
  const root={getAttribute:()=>null,querySelectorAll:key=>key==="input, textarea, select"?[email]:[]};
  const {fillStep}=forms([email]);
  assert.deepEqual([...fillStep(fixtureProfile,null,false,root).review],["email"]);
  email.validity.valid=true;
  assert.deepEqual([...fillStep(fixtureProfile,null,false,root).review],[]);
});

test("manual application events are scoped, trusted and category-only on newly rendered controls",()=>{
  const listeners={}, messages=[];
  const location={href:"https://jobs.example.org/apply",pathname:"/apply"};
  const resume=new Input("Resume",{type:"file",files:[{name:"private.pdf"}]});
  const city=new Input("City",{savedValue:"private answer"});
  const restricted=new Input("Gender");
  const controls=[resume,city,restricted];
  for (const field of controls) field.matches=()=>true;
  const button=new Input("",{innerText:"Next"});
  button.closest=selector=>selector.startsWith("button")?button:null;
  const root=new Input("",{
    id:"application",contains:node=>controls.includes(node)||node===button,
    querySelector:()=>null,
    querySelectorAll:selector=>selector==="form"?[root]:selector==="input[type=file]"?[resume]:
      selector==="input, textarea, select"?controls:[]
  });
  const context=vm.createContext({
    location,chrome:{runtime:{id:"fixture",sendMessage:async message=>messages.push(message)}},
    document:{querySelectorAll:()=>[],querySelector:()=>root,
      addEventListener(type,fn){assert.ok(!listeners[type]);listeners[type]=fn;}},
    getComputedStyle:()=>({visibility:"visible"}),HTMLInputElement:Input,HTMLSelectElement:Select
  });
  vm.runInContext(source,context);
  context.jobApplyForms.observeActions();
  context.jobApplyForms.observeActions();
  listeners.click({target:button,isTrusted:false});
  listeners.click({target:button,isTrusted:true});
  for (const target of [resume,city,city,restricted,new Input("City",{matches:()=>true})])
    listeners.change({target,isTrusted:true});
  listeners.drop({target:resume,isTrusted:true,dataTransfer:{files:resume.files}});
  listeners.invalid({target:city,isTrusted:true});
  button.innerText="Add experience";
  listeners.click({target:button,isTrusted:true});
  location.href+="/another-job";
  listeners.click({target:button,isTrusted:true});
  context.jobApplyForms.observeActions("Job site");
  listeners.click({target:button,isTrusted:true});
  assert.equal(messages.pop().source,"Job site");
  assert.ok(messages.every(message=>message.source==="Fill"));
  assert.deepEqual(JSON.parse(JSON.stringify(messages.map(({source,...rest})=>rest))),[
    {type:"applicationAction",name:"next"},
    {type:"applicationAction",name:"resumeSelected"},
    {type:"fieldCounts",items:[{key:"city",control:"input",outcome:"changed"}]},
    {type:"fieldCounts",items:[{key:"city",control:"input",outcome:"revised"}]},
    {type:"applicationAction",name:"fileDropped"},
    {type:"applicationAction",name:"invalid"},
    {type:"applicationAction",name:"add"}
  ]);
});
