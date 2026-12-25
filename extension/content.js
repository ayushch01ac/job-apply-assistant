(() => {
  if (globalThis.jobApplyForms?.automaticResumeSupported) return;

  const rules = [
    ["firstName", /^(?:legal |given )?(?:first name|given name|first name given name|given name first name|firstname|givenname)$/],
    ["lastName", /^(?:legal )?(?:last name|family name|last name surname|surname last name|surname|lastname|familyname)$/],
    ["fullName", /^(?:name|full name|fullname|legal name|candidate name|applicant name)$/],
    ["email", /^(?:e mail|email|email id|email address|primary email|email address input|e mail address|personal email|emailaddress)$/],
    ["phone", /^(?:phone|phone number|phone number input|phonenumber|phonenumberinput|mobile|mobile number|mobile phone|mobile phone number|mobile no|phone no|contact no|contact number|telephone|telephone number|cell phone)$/],
    ["phoneCode", /^(?:(?:country|dial|dialing|calling|phone|telephone) code|country calling code|phone country code|phone country region code|tel country code)$/],
    ["city", /^(?:city|current city|town city|city town|city of residence|current location|currentcity)$/],
    ["country", /^(?:country|country of residence|country or territory|country region)$/],
    ["linkedin", /^linkedin(?: profile)?(?: url| link)?$/],
    ["portfolio", /^(?:personal (?:website|portfolio)|portfolio)(?: url| link| website)?$/],
    ["preferredLocation", /^preferred (?:work |job )?(?:location|city)$/],
    ["github", /^github(?: profile)?(?: url| link)?$/],
    ["employer", /^(?:current employer|current company|current company name|current organization|current organisation)$/],
    ["currentTitle", /^(?:current job title|current title|current designation|current position|current role)$/],
    ["joiningDate", /^(?:earliest (?:available )?(?:joining|start) date|available start date|date available to start|when can you start|available to start on|joining date)$/]
  ];
  const employmentUnits = {javaYears:"years",springYears:"years",currentCtcLpa: "LPA", expectedCtcLpa: "LPA", noticePeriodDays: "days", experienceYears: "years"};

  function employmentKey(label) {
    const question = label.replace(/^(?:candidate|applicant) /, "").replace(/^(?:what is (?:your |the )?|your )/, "");
    const skill = question.match(/^(?:years of (?:professional )?experience (?:with|in) (java|spring boot)|(java|spring boot) experience (?:in )?years)$/);
    if (skill) return (skill[1] || skill[2])==="java" ? "javaYears" : "springYears";
    if (question==="preferred work mode" || question==="preferred working arrangement") return "workMode";
    const pay = question.match(/^(?:annual )?(current|expected) (?:annual )?(?:ctc|salary|compensation)(?: in)? (?:inr )?(?:lpa|lakhs? per annum)(?: inr)?$/);
    if (pay) return pay[1] === "current" ? "currentCtcLpa" : "expectedCtcLpa";
    if (/^(?:current |official )?notice period(?: in)? days$/.test(question)) return "noticePeriodDays";
    if (/^(?:current |official )?notice period$/.test(question)) return "noticePeriod";
    if (/^(?:(?:total |overall )?(?:work |professional )?experience(?: in)? years|(?:total )?years of (?:work |professional )?experience)$/.test(question)) return "experienceYears";
    return "";
  }

  const autocomplete = {
    "given-name": "firstName", "family-name": "lastName", name: "fullName",
    email: "email", tel: "phone", "tel-national": "phone", "tel-country-code": "phoneCode", "address-level2": "city", "country-name": "country"
  };
  const restricted = /\b(password|otp|verification|captcha|search|referr(?:al|ed)|recruiter|emergency|alternate|alternative|secondary|manager|supervisor|signature|authorized|authorised|consent|citizenship|sponsorship|gender|ethnicity|disability|demographic|reference|guardian)\b/;
  let observer;
  let watching = "";
  let automaticClick = false;
  let automaticToken = "";
  const attachedFiles = new WeakMap();

  function normalized(value) {
    return (value ?? "").split(/\s*\r?\n\s*/)[0].toLowerCase()
      .normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z\d\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function labels(field) {
    const aria = (field.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .map(id => id ? document.getElementById(id)?.textContent : "").filter(Boolean);
    const fieldLabels = Array.from(field.labels ?? [], label => {
      if (!(field instanceof HTMLSelectElement) || !label.contains?.(field)) return label.textContent;
      const copy = label.cloneNode(true);
      copy.querySelector("select")?.remove();
      return copy.textContent;
    });
    const host=globalThis.location?.hostname || "";
    const selectors={
      "job-boards.greenhouse.io":".application--field, .field",
      "boards.greenhouse.io":".field",
      "jobs.lever.co":".application-question, .application-field",
      "jobs.eu.lever.co":".application-question, .application-field",
      "jobs.ashbyhq.com":".ashby-application-form-field-entry",
      "jobs.smartrecruiters.com":"[data-test='form-field']"
    };
    const wrapper=Object.hasOwn(selectors,host) && field.closest(selectors[host]);
    const portalLabel=wrapper && wrapper.querySelectorAll("input:not([type=hidden]),select,textarea").length===1
      ? wrapper.querySelector("label,legend,.application-label,[data-testid=question-title]")?.textContent : "";
    const group = field.closest("[data-automation-id^=formField], .form-group, .jobs-easy-apply-form-element, .fb-dash-form-element, .formField");
    const caption = group?.querySelector("label,legend")?.textContent;
    const automation = field.getAttribute("data-automation-id");
    const workdayName = {legalNameSection_firstName: "given name", legalNameSection_lastName: "family name",
      phoneNumber: "phone", emailAddress: "email", addressSection_city: "city"}[automation];
    const fileGroup = field.type === "file" && field.closest('[data-automation-id*="resume" i], [class*="resume-upload" i], [id*="resume-upload" i]');
    return [...fieldLabels, ...aria, portalLabel, caption, fileGroup ? "resume" : "", typeof workdayName === "string" ? workdayName : "",
      field.getAttribute("aria-label"), field.getAttribute("placeholder"),
      automation, field.getAttribute("data-testid"), field.name, field.id]
      .map(value => normalized(value?.replace(/([a-z0-9])([A-Z])/g, "$1 $2")).replace(/^(?:please )?(?:enter |provide )?(?:your )?/, "")
        .replace(/ (?:required|optional)$/, "").replace(/^(?:legal name section|contact information|personal information|form field|user|applicant|candidate) (?!name$)/, ""))
      .filter(Boolean);
  }

  function keyFor(field, candidates) {
    if (candidates.some(label => restricted.test(label) || /\b(?:spouse|parent|referee|friend|previous employer|middle name|preferred name|next of kin|business email|work email)\b/.test(label))) return "";
    // Use the displayed question before generic field names for answers with units.
    const employment = employmentKey(candidates[0] ?? "");
    if (employment) return employment;
    for (const candidate of candidates) {
      const match = rules.find(([, pattern]) => pattern.test(candidate));
      if (match) return match[0];
    }
    const hint = field.autocomplete?.split(/\s+/).at(-1);
    if (autocomplete[hint]) return autocomplete[hint];
    if (field.type === "email") return "email";
    return field.type === "tel" && !candidates.some(label => /country|code|extension/.test(label)) ? "phone" : "";
  }

  function visible(field) {
    return field.getClientRects().length > 0 && getComputedStyle(field).visibility === "visible"
      && !field.closest("[inert], [aria-hidden='true']");
  }

  // Chromium may log an error while evaluating validity even when the getter
  // returns normally. Check pattern syntax first without changing the page.
  function malformedPattern(field) {
    const pattern = field.getAttribute?.("pattern");
    if (!pattern || !["text", "email", "tel", "url", "search", "password"].includes(field.type)) return false;
    try {
      new RegExp(pattern, "v");
      return false;
    } catch {
      return true;
    }
  }

  function needsValidationReview(field) {
    try {
      return malformedPattern(field) || field.validity?.valid === false;
    } catch {
      return true;
    }
  }

  function verifiedForm(form) {
    try {
      return form.checkValidity();
    } catch {
      return false;
    }
  }

  function inputs(root = document) {
    return [...root.querySelectorAll("input, textarea, select")].filter(field =>
      visible(field) && !field.disabled && !field.readOnly);
  }

  function availableControls() {
    const container = document.body ?? document.querySelector("main");
    return [...container.querySelectorAll("h1,h2,h3,[role=heading],[role=alert],[role=status],[data-automation-id='pageTitle']")]
      .filter(visible).map(element => normalized(element.innerText ?? element.textContent));
  }

  function dialingCode(field, profile) {
    const saved = (profile.phone ?? "").replace(/[\s().-]/g, "");
    if (!/^\+?\d{6,15}$/.test(saved)) return null;
    const country = normalized(profile.country);
    const options = [...field.options].filter(option => !option.disabled && option.value).flatMap(option => {
      const digits = option.textContent.match(/\+\s*(\d{1,4})\b/)?.[1] ?? option.value.match(/^\+?(\d{1,4})$/)?.[1];
      return digits ? [{digits, value: option.value,
        country: normalized(option.textContent).replace(/\b\d+\b/g, "").trim()}] : [];
    });
    const matches = saved.startsWith("+")
      ? options.filter(option => saved.startsWith("+" + option.digits) && saved.length - option.digits.length > 5)
        .sort((a, b) => b.digits.length - a.digits.length)
      : options.filter(option => country && option.country === country);
    const best = matches[0];
    if (!best) return null;
    const preferred = matches.find(option => option.digits === best.digits && option.country === country) ?? best;
    const number = saved.startsWith("+") ? saved.slice(preferred.digits.length + 1) : saved;
    return {value: preferred.value, number};
  }

  function phoneControls(form, profile) {
    const selects = inputs(form).filter(field => field instanceof HTMLSelectElement && keyFor(field, labels(field)) === "phoneCode");
    if (selects.length === 0) return null;
    if (selects.length !== 1) return {};
    const [select] = selects;
    return {select, dialing: dialingCode(select, profile)};
  }

  function dataFor(field, key, profile) {
    let value = profile[key];
    if (key === "fullName") value = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    if (key === "noticePeriod") value = profile.noticePeriodDays;
    if (key === "phoneCode") return field instanceof HTMLSelectElement ? dialingCode(field, profile)?.value ?? "" : "";
    if (key === "phone" && field.form) {
      const phone = phoneControls(field.form, profile);
      if (phone) return phone.dialing?.number ?? "";
    }
    if (!value) return "";
    if (key === "noticePeriod") {
      if (field.type === "number" || /\b(?:weeks?|months?|years?)\b/.test(normalized(field.placeholder))) return "";
      value += value === "1" ? " day" : " days";
    }
    if (key === "joiningDate") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
      if (field.type === "date") return value;
      const [year, month, day] = value.split("-");
      if (/dd[ /-]mm[ /-]yyyy/i.test(field.placeholder)) {
        const separator = field.placeholder.includes("-") ? "-" : "/";
        return [day, month, year].join(separator);
      }
      return /yyyy-mm-dd/i.test(field.placeholder) ? value : "";
    }
    if (key === "phone" && (field.type === "number" || field.maxLength === 10)) {
      const digits = value.replace(/[ ().-]/g, "");
      if (normalized(profile.country) === "india" && /^\+91\d{10}$/.test(digits)) return digits.slice(3);
      return /^\d{7,15}$/.test(digits) ? digits : "";
    }
    if (field.type === "number" && (!/^\d+(?:\.\d+)?$/.test(value))) return "";
    if (field instanceof HTMLSelectElement) {
      const unit = employmentUnits[key];
      if (unit) {
        const suffix = value === "1" ? unit.replace(/s$/, "") : unit;
        const answers = [value, value + " " + suffix].map(text => text.toLowerCase());
        return [...field.options].find(option => !option.disabled && option.value &&
          answers.includes(option.textContent.trim().toLowerCase()))?.value ?? "";
      }
      return [...field.options].find(option => !option.disabled && option.value &&
        normalized(option.textContent) === normalized(value))?.value ?? "";
    }
    return value;
  }

  function emit(field) {
    field.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
    field.dispatchEvent(new Event("change", {bubbles: true, composed: true}));
  }

  function put(field, value) {
    const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
    emit(field);
  }

  function attachResume(resumeFields, resume) {
    if (!resumeFields.length) return {attached: false, resumeIssue: "resume_field_not_found"};
    if (resumeFields.length !== 1) return {attached: false, resumeIssue: "resume_ambiguous"};
    const blank = resumeFields.find(input => !input.files.length);
    if (!blank) {
      const matches = resumeFields.some(input => {
        const attachment = attachedFiles.get(input);
        return attachment && attachment.file === input.files[0] && attachment.name === resume.name && attachment.data === resume.data;
      });
      return matches ? {attached: true, reused: true} : {attached: false, resumeIssue: "resume_already_selected"};
    }
    if (blank.accept && !blank.accept.split(",").some(type =>
      [".pdf", "application/pdf", "application/*", "*/*"].includes(type.trim().toLowerCase()))) {
      return {attached: false, resumeIssue: "resume_pdf_not_accepted"};
    }
    const bytes = Uint8Array.from(atob(resume.data), character => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], resume.name, {type: "application/pdf"}));
    blank.files = transfer.files;
    emit(blank);
    const selected = blank.files[0];
    if (!selected || selected.name !== resume.name || selected.size !== bytes.length) return {attached: false, resumeIssue: "resume_rejected"};
    attachedFiles.set(blank, {file: selected, name: resume.name, data: resume.data});
    return {attached: true};
  }

  function resumeInput(field) {
    const names = labels(field);
    return field.type === "file" && names.some(label => /\b(resume|cv)\b|^resumefile$/.test(label))
      && !names.some(label => /cover|identity|degree|transcript|certificate|photo|passport/.test(label));
  }

  // A trusted edit is a signal, never proof of a wrong answer. Observe only
  // the first change on controls seen during this fill, without reading edits.
  const observers=new WeakMap();
  function countFields(items) {
    try { globalThis.chrome?.runtime?.sendMessage({type:"fieldCounts",items,source:actionSource})?.catch(()=>{}); }
    catch { /* A reloaded extension must not interrupt the form. */ }
  }
  const watchedFields = new WeakSet();
  function controlType(field) {
    if (field instanceof HTMLSelectElement) return "select";
    if (field.getAttribute("role")==="combobox") return "combobox";
    return ["textarea","radio","checkbox"].includes(field.type) ? field.type : "input";
  }

  // Delegation covers controls mounted after a fill. Never read typed answers,
  // filenames or individual keystrokes. Only observe the current application.
  let observedPage, actionSource="Fill", applicationOnly=false;
  function observeActions(source,formOnly=false) {
    if (!globalThis.chrome?.runtime?.id || !document.addEventListener) return;
    if (source) {
      actionSource=source;
      applicationOnly=formOnly;
    }
    if (observedPage) {
      observedPage=location.href;
      return;
    }
    observedPage=location.href;
    const action = name => {
      try { chrome.runtime.sendMessage({type:"applicationAction",name,source:actionSource})?.catch(()=>{}); }
      catch { /* Extension reloaded. */ }
    };
    function inApplication(target) {
      // A manual wizard may have only optional controls or a custom Next
      // button. Recognize those containers without relaxing automation checks.
      const explicit=target.closest?.('.jobs-easy-apply-modal,.chatbot_Drawer,form[id*="application" i],form[data-automation-id="jobApplication"]');
      const root=explicit || applicationStep(true);
      return root && stepContainer(root).contains(target) &&
        !root.querySelector('input[type=password],input[autocomplete="one-time-code"]');
    }
    document.addEventListener("click",event=>{
      if (!event.isTrusted || location.href!==observedPage) return;
      const button=event.target.closest('button,a,[role=button],input[type=button],input[type=submit]');
      if (!button) return;
      const label=normalized(button.innerText || button.getAttribute("aria-label") ||
        (button instanceof HTMLInputElement ? button.value : ""));
      const name = /^(next( step)?|continue|save (and )?continue|continue to next step)$/.test(label) ? "next" :
        /^review( (your )?application)?$/.test(label) ? "review" :
        /^(back|previous( step)?|go back)$/.test(label) ? "back" :
        /^(submit( (your )?application)?|send application|confirm and submit)$/.test(label) ? "submit" :
        /^(easy apply|apply( now| for this job)?)$/.test(label) ? "apply" :
        /^(upload|attach|replace|choose|select)( (your )?(resume|cv|file))?$/.test(label) ? "upload" :
        /^(save|save draft|save and exit)$/.test(label) ? "save" :
        /^(edit|modify)\b/.test(label) ? "edit" :
        /^add\b/.test(label) ? "add" :
        /^(remove|delete)\b/.test(label) ? "remove" :
        /^(cancel|close|discard)$/.test(label) ? "cancel" : "other";
      if ((name==="apply" && !applicationOnly) || inApplication(button)) action(name);
    },true);
    document.addEventListener("drop",event=>{
      if (event.isTrusted && location.href===observedPage && event.dataTransfer?.files?.length &&
          inApplication(event.target)) action("fileDropped");
    },true);
    document.addEventListener("invalid",event=>{
      if (event.isTrusted && location.href===observedPage && inApplication(event.target) &&
          !labels(event.target).some(label=>restricted.test(label))) action("invalid");
    },true);
    document.addEventListener("change",event=>{
      const field=event.target;
      if (!event.isTrusted || location.href!==observedPage || observers.has(field) ||
          !field.matches?.("input,textarea,select") ||
          ["password","hidden","search","submit","button","reset","image"].includes(field.type) ||
          !inApplication(field)) return;
      const candidates=labels(field);
      if (candidates.some(label=>restricted.test(label))) return;
      if (field.type==="file") {
        if (field.files?.length) action(resumeInput(field)?"resumeSelected":"fileSelected");
        return;
      }
      const outcome=watchedFields.has(field)?"revised":"changed";
      watchedFields.add(field);
      countFields([{key:keyFor(field,candidates)||"unknown",control:controlType(field),outcome}]);
    },true);
  }

  function observeFields(named) {
    if (!globalThis.chrome?.runtime?.id) return;
    const items=[];
    for (const {field,key,candidates} of named) {
      if (!field.addEventListener || candidates.some(label=>restricted.test(label))) continue;
      if (observers.has(field)) field.removeEventListener("change",observers.get(field));
      watchedFields.add(field);
      const control=controlType(field);
      const category={key:key||"unknown",control};
      const filled=!!String(field.value).trim();
      const outcome=filled?"filled":["combobox","select"].includes(control)?"selection":
        !key?"unmapped":needsValidationReview(field)?"rejected":"empty";
      items.push({...category,outcome});
      const changed=event=>{
        if (!event.isTrusted || (observedPage && location.href!==observedPage)) return;
        field.removeEventListener("change",changed);
        observers.delete(field);
        countFields([{...category,outcome:filled?"edited":"manual"}]);
      };
      observers.set(field,changed);
      field.addEventListener("change",changed);
    }
    if (items.length) countFields(items);
  }

  function fill(profile, resume, isApplicationPath = false, root = document) {
    const fields = inputs(root);
    if (fields.some(field => field.type === "password" || field.autocomplete === "one-time-code")) {
      return { blocked: "Finish signing in or verifying your account, then open the application form.", code: "sign_in_or_verification" };
    }
    const ordinary = fields.filter(field => ![
      "button", "checkbox", "color", "file", "hidden", "image", "password", "radio", "reset", "search", "submit"
    ].includes(field.type));
    const named = ordinary.map(field => {
      const candidates = labels(field);
      return {field, candidates, key: keyFor(field, candidates)};
    });
    const identityKeys = new Set(named.map(item => item.key).filter(key =>
      ["firstName", "lastName", "fullName", "email", "phone"].includes(key)));
    if (!isApplicationPath && identityKeys.size < 2 && !availableControls().some(text => text === "application" || text === "apply for this job")) {
      return {blocked: "Open an employer application form before filling it.", code: "application_form_not_found"};
    }
    observeActions();
    const blanks=named.filter(({field})=>!String(field.value).trim());
    let filled = 0;
    const review = new Set();
    for (const {field, candidates, key} of named) {
      if (key === "phoneCode" || String(field.value).trim()) continue;
      if (field.getAttribute("role") === "combobox" && !(field instanceof HTMLSelectElement)) {
        if (field.required || field.getAttribute("aria-required") === "true") review.add(candidates[0] || "Required selection");
        continue;
      }
      if (key === "phone" && field.form) {
        const phone = phoneControls(field.form, profile);
        if (phone) {
          if (!phone.dialing) {
            review.add("Mobile number and country code");
            continue;
          }
          if (phone.select.value !== phone.dialing.value) put(phone.select, phone.dialing.value);
          if (phone.select.value !== phone.dialing.value) {
            review.add("Phone country code");
            continue;
          }
        }
      }
      const value = key ? dataFor(field, key, profile) : "";
      if (value) {
        put(field, value);
        if (field.value === value) {
          filled++;
          continue;
        }
      }
      if (field.required || field.getAttribute("aria-required") === "true") {
        review.add(candidates[0] || "Unlabelled required field");
      }
    }
    if (globalThis.chrome?.runtime?.id) queueMicrotask(()=>observeFields(blanks));
    const resumeFields = resume ? formResumeFields(root) : [];
    return {filled, ...(resume ? attachResume(resumeFields, resume) : {attached: false}), review: [...review].slice(0, 8)};
  }

  function stopped(code, detail, fields = []) {
    return {clicked: false, code, detail, fields};
  }

  function formResumeFields(form) {
    return [...form.querySelectorAll("input[type=file]")]
      .filter(field => !field.disabled && !field.closest("[inert], [aria-hidden='true']") && resumeInput(field));
  }

  function standardForm() {
    const forms = [...document.querySelectorAll("form")].filter(form => {
      if (!visible(form)) return false;
      const fields = inputs(form);
      const identity = new Set(fields.map(field => keyFor(field, labels(field))));
      if (!identity.has("email") || !(identity.has("fullName") || (identity.has("firstName") && identity.has("lastName")))) return false;
      const uploads = formResumeFields(form);
      if (uploads.length === 1) return true;
      const formName = normalized([form.id, form.name, form.getAttribute("aria-label")].join(" ")
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2"));
      const button = submitButton(form, true, true);
      const label = normalized(button?.innerText || button?.value || button?.getAttribute("aria-label"));
      return uploads.length === 0 && (/\b(?:application|apply)\b/.test(formName)
        || /^(?:apply(?: now| for this job)?|submit application|send application)$/.test(label));
    });
    return forms.length === 1 ? forms[0] : null;
  }

  // A user-invoked fill can start midway through an application. Keep this
  // detector separate from unattended filling and single-page submission.
  function applicationStep(allowReview = false) {
    const dialogs = [...document.querySelectorAll('[role="dialog"],dialog[open],.jobs-easy-apply-modal,.chatbot_Drawer')].filter(visible);
    const top = dialogs.filter(item => !dialogs.some(other => item !== other && item.contains(other)));
    if (top.length > 1) return null;
    const scope = top[0] ?? document.querySelector("main") ?? document.body;
    if (!scope) return null;
    const forms = [...scope.querySelectorAll("form")].filter(visible);
    const roots = forms.length ? forms : [scope];
    const path = /\/(?:apply|applyjob|application|easy-apply)(?:\/|$)/i.test(location.pathname);
    const heading = [...scope.querySelectorAll("h1,h2,h3,[role=heading],[data-automation-id=pageTitle]")]
      .filter(visible).map(node => node.innerText).join(" ");
    const matches = roots.filter(root => {
      const fields = inputs(root);
      const uploads = formResumeFields(root);
      const keys = new Set(fields.map(field => keyFor(field, labels(field))).filter(Boolean));
      const contact = ["firstName", "lastName", "fullName", "phone", "email"].filter(key => keys.has(key));
      const hint = normalized([root.id, root.className, root.getAttribute("aria-label"), scope.getAttribute("aria-label"),
        scope.className, heading].join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\s+/g, " "));
      if (/\b(newsletter|subscribe|sign in|log in|login|register|sign up|job alert|contact us|password reset)\b/.test(hint)) return false;
      const marker = path || /\b(apply|application|easy apply|applying|job questions)\b/.test(hint)
        || root.querySelector('[data-automation-id="bottom-navigation-next-button"],[data-easy-apply-next-button]');
      const action = stepControl(root);
      if (allowReview && /\breview\b/.test(hint) && action?.kind === "submit") return true;
      if (allowReview && !marker && !uploads.length && !/application/i.test(action?.button.innerText || "")) return false;
      if (uploads.length || contact.length >= 2 && (marker || keys.has("email") || keys.has("phone"))) return true;
      return marker && (keys.size > 0 || fields.some(field => field.required)
        || (allowReview && /\breview\b/.test(hint)));
    });
    return matches.length === 1 ? matches[0] : null;
  }

  function stepIssue(root) {
    if (!root) return {blocked: "Open one application step. For an embedded form, open the employer’s form directly.", code: "application_form_not_found"};
    if (inputs(root).some(field => field.type === "password" || field.autocomplete === "one-time-code")) {
      return {blocked: "Complete sign-in or verification before filling this step.", code: "sign_in_or_verification"};
    }
    const controls = [...root.querySelectorAll("[formaction]")];
    if (!sameOriginAction(root) || controls.some(button => !sameOriginAction(root, button))) {
      return {blocked: "The application form points to a different website.", code: "submit_origin_mismatch"};
    }
    return null;
  }

  // Custom answers are available only on an interactive fill. They never
  // count as verified answers in the submission and step validation paths.
  function reviewedAnswers(root,profile) {
    const entries = (profile.answerBank || "").split(/\r?\n/).map(s=>s.split(" = ").map(v=>v.trim()))
      .filter(pair=>pair.length===2 && pair[0].length>=6 && pair[1]);
    if (profile.switchReason) entries.push(["Reason for switching",profile.switchReason],["Reason for job change",profile.switchReason]);
    const exact=s=>s?.normalize("NFKC").replace(/\s+/g," ").replace(/\s*\*$/,"").trim().toLowerCase();
    const filled=[];
    if (!entries.length) return filled;
    for (const field of inputs(root)) {
      if (!["text","textarea","number"].includes(field.type) || field.value || field.readOnly || field.disabled || !visible(field) ||
          field.getAttribute("role")==="combobox" || field.autocomplete==="one-time-code") continue;
      const names=labels(field);
      if (keyFor(field,names) || names.some(s=>restricted.test(s) ||
          /\b(visa|salary|ctc|compensation|pay|authoriz\w*|agreement|certif\w*|terms|privacy|age|date of birth|race|religion|veteran|marital|attest|declare|sensitive)\b/.test(s))) continue;
      const labelsForField=Array.from(field.labels ?? [],label=>label.textContent).filter(Boolean);
      if (!labelsForField.length && field.getAttribute("aria-label")) labelsForField.push(field.getAttribute("aria-label"));
      if (labelsForField.length!==1) continue;
      const matches=entries.filter(([key])=>exact(key)===exact(labelsForField[0]));
      if (matches.length!==1) continue;
      const answer=matches[0][1];
      // Numeric custom responses are only for explicit years, never salary,
      // headcounts, generic numeric questions or inferred total experience.
      if (field.type === "number" && (!/^(?:how many )?years of (?:professional |work )?experience (?:do you have )?(?:with|in) .+/.test(exact(labelsForField[0])) ||
          !/^\d+(?:\.\d+)?$/.test(answer) || Number(answer)>80 ||
          names.some(name => /\b(?:months?|weeks?|days?|hours?|minimum|maximum)\b/.test(name)) ||
          (field.min && Number(answer)<Number(field.min)) || (field.max && Number(answer)>Number(field.max)))) continue;
      if (field.maxLength>0 && answer.length>field.maxLength) continue;
      put(field,answer);
      if (field.value===answer) filled.push("Check saved screening answer");
    }
    return filled;
  }

  function fillStep(profile, resume, allowConsent, root = applicationStep(), interactive = false) {
    const issue = stepIssue(root);
    if (issue) return issue;
    const result = fill(profile, resume, true, root);
    if (result.blocked) return result;
    const consentChecked = consentFor(root, allowConsent);
    const review = new Set(result.review);
    if (interactive) {
      const answers=reviewedAnswers(root,profile);
      result.filled+=answers.length;
      for (const label of answers) review.add(label);
    }
    for (const field of inputs(root)) {
      if (needsValidationReview(field) || ((field.required || field.getAttribute("aria-required") === "true") &&
          (field.type === "checkbox" ? !field.checked : !field.value))) review.add(labels(field)[0] || "Required answer");
    }
    return {...result, consentChecked, review: [...review].slice(0, 8)};
  }

  async function waitForForm(detect = standardForm) {
    if (detect()) return;
    await new Promise(resolve => {
      const changes = new MutationObserver(() => {
        if (detect()) finish();
      });
      const timeout = setTimeout(finish, 2000);
      function finish() {
        clearTimeout(timeout);
        changes.disconnect();
        resolve();
      }
      changes.observe(document.documentElement, {childList: true, subtree: true, attributes: true});
    });
  }

  function consentLabel(field) {
    const linked = (field.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .filter(Boolean).map(id => document.getElementById(id)?.textContent ?? "");
    const label = [...Array.from(field.labels ?? [], item => item.textContent), ...linked]
      .filter(Boolean).join(" ") || field.getAttribute("aria-label") || "";
    return normalized(label.replace(/\s+/g, " "));
  }

  function resumeConsentField(form) {
    const processingConsent = /^i (?:consent (?:to|for)|agree to|authori[sz]e) (?:the )?(?:collection|processing|use|storage)(?: (?:and|or) (?:collection|processing|use|storage)){0,3}(?: of)? (?:my )?(?:personal (?:data|information)|resume|cv)(?: for (?:(?:this|my|the) (?:job )?application|recruitment purposes))?(?: in accordance with (?:(?:the )?(?:company s )?|our |your )privacy (?:policy|notice))?$/;
    const fields = [...(form.elements ?? [])].filter(field =>
      field.type === "checkbox" && !field.disabled && visible(field) && processingConsent.test(consentLabel(field)));
    return fields.length === 1 ? fields[0] : null;
  }

  function consentFor(form, enabled) {
    const field = enabled && resumeConsentField(form);
    if (!field || field.checked) return false;
    field.click();
    return field.checked === true;
  }

  function sameOriginAction(form, button) {
    const action = button?.getAttribute("formaction") || form.getAttribute("action");
    return !action || new URL(action, document.baseURI || location.href).origin === location.origin;
  }

  function fillStandard(profile, resume, autoSubmit, allowConsent = false) {
    const form = standardForm();
    if (!form) return {blocked: "No single job application form could be identified. Open the application step in the browser.", code: "standard_form_not_found"};
    const button = submitButton(form, true, true);
    if (!sameOriginAction(form, button)) {
      return {blocked: "The application form points to a different website.", code: "submit_origin_mismatch"};
    }
    const result = fill(profile, null, true, form);
    if (result.blocked) return result;
    const consentChecked = consentFor(form, allowConsent);
    const uploads = formResumeFields(form);

    if (autoSubmit) {
      const issue = button ? submissionIssue(profile, button, true, true, allowConsent)
        : stopped("submit_control_not_unique", "No single application Submit button was found. Review this step in the browser.");
      if (issue) return {...result, consentChecked, submissionIssue: issue};
      return {...result, consentChecked, ...attachResume(uploads, resume)};
    }
    const attachment = resume ? attachResume(uploads.length === 1 ? uploads : [], resume) : {attached: false};
    const required = inputs(form).filter(field => ["checkbox", "radio"].includes(field.type) && !field.checked &&
      (field.required || field.getAttribute("aria-required") === "true" || labels(field).some(label => /consent|terms|privacy/.test(label))));
    const review = new Set(result.review);
    if (uploads.some(file => !file.files?.length)) review.add("Upload résumé");
    for (const field of required) review.add(labels(field)[0] || "Required selection");
    return {...result, consentChecked, ...attachment, review: [...review].slice(0, 8)};
  }

  function fillKnown(profile, resume, isApplicationPath, allowConsent) {
    const result = fill(profile, resume, isApplicationPath);
    if (result.blocked || !allowConsent) return result;
    const form = standardForm();
    if (!form || !sameOriginAction(form, submitButton(form, true, true))) return result;
    return {...result, consentChecked: consentFor(form, true)};
  }

  function stepContainer(root) {
    const dialog = root.closest('[role="dialog"],dialog[open],.jobs-easy-apply-modal');
    if (dialog) return dialog;
    const main = root.closest("main");
    if (main?.querySelector('[data-automation-id="bottom-navigation-next-button"]') &&
        main.querySelectorAll("form").length === 1) return main;
    return root;
  }

  function stepControl(root) {
    const container = stepContainer(root);
    const matches = [];
    for (const button of container.querySelectorAll('button,input[type="submit"],input[type="button"],[role="button"]')) {
      if (!visible(button)) continue;
      const label = normalized((button.innerText || button.value || button.getAttribute("aria-label") || "").replace(/\s+/g, " "));
      const next = /^(?:next(?: step)?|continue|save (?:and )?continue|review(?: application| your application)?|continue to next step)$/.test(label);
      const final = /^(?:submit(?: application| your application)?|send application|confirm and submit)$/.test(label);
      if (next && /submit|send application/i.test(button.getAttribute("aria-label") || "")) return null;
      if (next || final) matches.push({button, kind: next ? "next" : "submit"});
    }
    return matches.length === 1 ? matches[0] : null;
  }

  // Only keep a description of the controls for detecting repeated steps.
  // Never send page text, typed answers or file contents back as a step ID.
  function stepSignature(root) {
    const fields = [...inputs(root), ...formResumeFields(root)];
    const text = [stepControl(root)?.kind, ...fields.map(field => field.type + ":" + labels(field)[0])].join("|");
    let hash = 0;
    for (const c of text) hash = Math.imul(hash, 31) + c.charCodeAt(0) | 0;
    return String(hash);
  }

  function flowCheck(root, profile, pdf, allowConsent) {
    const issue = stepIssue(root);
    if (issue) return issue;
    const stop = (blocked, code = "flow_review") => ({blocked, code});
    const area = stepContainer(root);
    const control = stepControl(root);
    if (!control) return stop("Find the next application step manually. There is no unique Next, Review or Submit button.");
    const {button, kind} = control;
    if (button.disabled || button.getAttribute("aria-disabled") === "true" || button.closest("a[href]") ||
        (button.form && button.form !== root) || !sameOriginAction(root, button) ||
        (button.getAttribute("formtarget") || root.getAttribute("target") || "_self").toLowerCase() !== "_self") {
      return stop("The action is disabled or its target could not be verified.");
    }
    const method = button.getAttribute("formmethod") || root.getAttribute("method") || "";
    const portalAction = /(^|\.)(linkedin\.com|naukri\.com|myworkdayjobs\.com)$/.test(location.hostname)
      && button.type === "button" && !button.hasAttribute("formaction");
    if ((kind === "submit" || button.type === "submit" && button.form) && !portalAction && method.toLowerCase() !== "post") {
      return stop("Review this form because its submission method is unverified.");
    }
    const custom = '[aria-invalid="true"],[aria-busy="true"],[role="alert"]:not(:empty),[contenteditable="true"],[role=checkbox],[role=radio],[role=combobox]:not(select),[aria-required="true"]:not(input,textarea,select)';
    if (verificationRequired(document) || [...area.querySelectorAll(custom)].some(visible)) {
      return stop("Check verification, validation messages and custom fields before continuing.");
    }
    const consent = allowConsent && resumeConsentField(root);
    let text = normalized(area.innerText.replace(/\s+/g, " "));
    if (consent?.checked) text = text.replace(consentLabel(consent), "");
    if (/\b(i agree|i certify|i acknowledge|i authorize|by (?:clicking|submitting|applying|continuing)|terms (?:of|and)|privacy policy|your consent|declaration)\b/.test(text)) {
      return stop("An agreement or declaration needs your review.");
    }
    const identity = [];
    const uploads = formResumeFields(root);
    if (uploads.length > 1) return stop("Select the correct résumé field manually.");
    const fields = new Set([...inputs(area), ...area.querySelectorAll('input[type=file],input[type=radio],input[type=checkbox],input[readonly],textarea[readonly]')]);
    for (const field of fields) {
      if (field === consent && field.checked) continue;
      if (field.form && field.form !== root) return stop("A field belongs to a different form.");
      if (["button", "submit", "reset"].includes(field.type)) continue;
      if (field.type === "file") {
        const saved = attachedFiles.get(field);
        if (!pdf || !uploads.includes(field) || !saved || saved.file !== field.files[0] ||
            saved.data !== pdf.data || saved.name !== pdf.name) return stop("The saved PDF could not be verified on this step.");
        continue;
      }
      const key = keyFor(field, labels(field));
      const expected = key && dataFor(field, key, profile);
      if (["checkbox", "radio", "password"].includes(field.type) || needsValidationReview(field) ||
          field.getAttribute("aria-invalid") === "true" || !expected || String(field.value).trim() !== expected) {
        return stop("A selection, screening answer or existing value needs review.");
      }
      if (["firstName", "lastName", "fullName", "email"].includes(key)) identity.push(key);
    }
    return {kind, identity, attached: uploads.length === 1, signature: stepSignature(root)};
  }

  async function prepareStep(profile, pdf, allowConsent, expectedUrl, seen) {
    const root = applicationStep(true);
    if (!root || !stepControl(root)) return {waiting: true};
    const signature = stepSignature(root);
    if (seen.includes(signature)) return {waiting: true};
    if (location.href !== expectedUrl) return {blocked: "The page changed during this step."};
    if (verificationRequired(document)) return {blocked: "Complete verification before continuing."};
    const result = fillStep(profile, pdf, allowConsent, root);
    if (result.blocked) return result;
    // Allow controlled components to re-render before checking retained answers.
    await new Promise(resolve => setTimeout(resolve, 300));
    if (location.href !== expectedUrl || root !== applicationStep(true) || signature !== stepSignature(root)) {
      return {blocked: "The form changed while filling. Review the new fields."};
    }
    const checked = flowCheck(root, profile, pdf, allowConsent);
    if (result.review.length) return {blocked: "Required answers need review.", review: result.review};
    return {...checked, filled: result.filled, consentChecked: result.consentChecked};
  }

  function clickStep(profile, pdf, allowConsent, expectedUrl, prepared, token) {
    if (location.href !== expectedUrl) return stopped("destination_changed", "The page changed before clicking.");
    const root = applicationStep(true);
    const current = flowCheck(root, profile, pdf, allowConsent);
    if (current.blocked || current.signature !== prepared.signature || current.kind !== prepared.kind ||
        current.attached !== prepared.attached || current.identity.join() !== prepared.identity.join()) {
      return stopped("step_changed", current.blocked || "The application step changed. Review it before continuing.");
    }
    const {button} = stepControl(root);
    if (current.kind === "submit") return token ? clickSubmit(button, token) : stopped("approval_required", "Approve submission first.");
    button.click();
    return {clicked: true};
  }

  function sendEvent(type, token, data = {}) {
    chrome.runtime.sendMessage({type, token, ...data}).catch(() => {});
  }

  function submitKeka(profile, expectedRequisition, token, allowConsent = false) {
    const actual = location.pathname.match(/^\/careers\/applyjob\/(\d+)\/?$/i)?.[1];
    if (actual !== expectedRequisition || !actual) return stopped("requisition_mismatch", "Open the exact authorized Keka application.");
    const main = document.querySelector("main") ?? document.body;
    if (verificationRequired(main)) return stopped("verification_required", "The form contains a verification step.");
    const candidate = submitButton(main, false, allowConsent);
    if (!candidate) return stopped("submit_control_not_unique", "The page has no single verified Submit button.");
    if (!sameOriginAction(candidate.form, candidate)) return stopped("submit_origin_mismatch", "The submit button points to a different website.");
    const consentChecked = consentFor(candidate.form, allowConsent);
    const button = submitButton(main);
    const outcome = button ? submissionIssue(profile, button, false, false, allowConsent) ?? clickSubmit(button, token)
      : stopped("submit_control_not_unique", "The page has no single verified Submit button.");
    return {...outcome, consentChecked};
  }

  function verificationRequired(root) {
    return [...root.querySelectorAll("iframe")].some(frame => /captcha|turnstile|challenge/i.test(frame.src)) ||
      root.querySelector("[data-sitekey], .g-recaptcha, .h-captcha, .cf-turnstile");
  }

  function submitButton(root, standard = false, beforeAttachment = false) {
    const selector = standard ? "button, input[type=submit]" : "form button, form input[type=submit]";
    const candidates = [...root.querySelectorAll(selector)].filter(button => {
      const name = normalized(button.innerText || button.value || button.getAttribute("aria-label"));
      const buttonLabel = standard ? /^(?:submit(?: application)?|apply(?: now| for this job)?|send application)$/
        : /^(?:submit(?: application)?|apply|apply for this job)$/;
      return visible(button) && (beforeAttachment || !button.disabled) && button.form && button.type === "submit" &&
        (!standard || button.form === root) && buttonLabel.test(name);
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  function submissionIssue(profile, button, standard = false, beforeAttachment = false, allowConsent = false) {
    const form = button.form;
    if (standard && verificationRequired(document)) return stopped("verification_required", "The page contains a verification step.");
    const uploads = standard ? formResumeFields(form) : [];
    if (standard && uploads.length !== 1) return stopped("other_document_required", "A single résumé field could not be verified.");
    // checkValidity also visits offscreen and externally associated inputs.
    if ([...form.elements].some(field => field.willValidate !== false && malformedPattern(field))) {
      return stopped("invalid_field_pattern", "The site supplied an invalid validation rule. Review the form manually.");
    }
    const visibleFormFields = [...form.elements].filter(field => !field.disabled && (visible(field) || uploads.includes(field)));
    const identity = new Set();
    const consent = allowConsent && resumeConsentField(form);
    let attached = false;

    for (const field of visibleFormFields) {
      if (["submit", "button", "reset", "fieldset", "output"].includes(field.type) || (field === consent && field.checked)) continue;
      const names = labels(field);
      if (names.some(label => /consent|terms|privacy|declaration|signature|certif|acknowledg|agreement|authorization/.test(label)) ||
          ["checkbox", "radio", "password"].includes(field.type) || field.autocomplete === "one-time-code") {
        return stopped("consent_or_selection_required", "A consent, verification, or selection needs review.", names.slice(0, 1));
      }
      if (field.type === "file") {
        if (resumeInput(field) && (field.files?.length || beforeAttachment)) attached = true;
        else if (field.files?.length || field.required) return stopped("other_document_required", "A document field needs review.", names.slice(0, 1));
        continue;
      }
      const key = keyFor(field, names);
      if (!key || !dataFor(field, key, profile)) {
        if (field.required || field.getAttribute("aria-required") === "true" || String(field.value).trim()) {
          return stopped("screening_answer_required", "A screening answer needs review.", names.slice(0, 1));
        }
        continue;
      }
      if (String(field.value).trim() !== dataFor(field, key, profile)) return stopped("profile_value_mismatch", "A field differs from the approved profile.", names.slice(0, 1));
      if (["firstName", "lastName", "fullName", "email", "phone"].includes(key)) identity.add(key);
    }
    let policyText = normalized(form.innerText.replace(/\s+/g, " "));
    if (consent?.checked) policyText = policyText.replace(consentLabel(consent), "");
    if (!sameOriginAction(form, button)) {
      return stopped("submit_origin_mismatch", "The submit button points to a different website.");
    }
    if (standard && (button.getAttribute("formtarget") || form.getAttribute("target") || "_self").toLowerCase() !== "_self") {
      return stopped("submit_target_changed", "The form opens a separate submission target.");
    }
    if (standard && (button.getAttribute("formmethod") || form.getAttribute("method") || "get").toLowerCase() !== "post") {
      return stopped("unverified_submission_method", "This form has no verified POST submission. Review it in the browser.");
    }
    if (/\b(?:i agree|by (?:clicking|submitting|applying)|terms (?:of|and)|privacy policy|your consent)\b/.test(policyText)) {
      return stopped("declaration_required", "The form includes a declaration or agreement.");
    }
    if (form.querySelector("[aria-required=true][role=combobox], [aria-required=true][role=checkbox], [aria-required=true][role=radiogroup]")) {
      return stopped("custom_input_required", "A required custom field needs review.");
    }
    if (!identity.has("email") || !(identity.has("fullName") || (identity.has("firstName") && identity.has("lastName"))) ||
        !attached || (beforeAttachment ? visibleFormFields.some(field => field.type !== "file" && needsValidationReview(field))
          : !verifiedForm(form))) return stopped("required_details_incomplete", "Check the contact fields, required answers, and attached résumé.");
    return null;
  }

  function submitStandard(profile, token, allowConsent = false) {
    const form = standardForm();
    const button = form && submitButton(form, true);
    if (!button) return stopped("submit_control_not_unique", "No single application Submit button was found.");
    return submissionIssue(profile, button, true, false, allowConsent) ?? clickSubmit(button, token);
  }

  function clickSubmit(button, token) {
    automaticClick = true;
    automaticToken = token ?? "";
    try {
      button.click();
      if (token) sendEvent("submissionAttempt", token, {method: "automatic"});
    } finally {
      automaticClick = false;
    }
    return {clicked: true};
  }

  function confirmation(platform, req, pathname, headings, didSubmit = false) {
    if (platform === "Keka") {
      const id = pathname.match(/^\/careers\/success\/(\d+)\/?$/i)?.[1];
      return Boolean(id && id === req);
    }
    if (!didSubmit || !["Workday", "Greenhouse", "Lever", "Standard form"].includes(platform)) return false;
    const phrases = new Set([
      "application submitted", "application submitted successfully", "your application has been submitted",
      "your application has been submitted successfully", "thank you for applying",
      "thanks for applying", "thank you for your application", "you have successfully applied"
    ]);
    return headings.some(heading => phrases.has(heading));
  }

  function watch({token, platform, requisition, didSubmit = false}) {
    if (watching === token) return;
    observer?.disconnect();
    watching = token;
    let recorded = false;
    let lastProblem = "";
    const initialMessages = platform === "Standard form" && !didSubmit ? new Set(availableControls()) : new Set();
    const check = () => {
      if (recorded) return;
      const messages = availableControls();
      if (confirmation(platform, requisition, location.pathname,
        messages.filter(message => !initialMessages.has(message)), didSubmit || automaticToken === token)) {
        recorded = true;
        observer?.disconnect();
        sendEvent("confirmed", token);
        return;
      }
      if (!didSubmit && automaticToken !== token) return;
      const issue = messages.some(text => /\b(?:already applied|application already submitted)\b/.test(text))
        ? "employer_reports_duplicate"
        : messages.some(text => /\b(?:could not submit|submission failed|unable to submit|failed to submit)\b/.test(text))
          ? "employer_submission_failed" : "";
      if (issue && issue !== lastProblem) {
        lastProblem = issue;
        sendEvent("submissionProblem", token, {code: issue});
      }
    };
    observer = new MutationObserver(check);
    observer.observe(document.documentElement, {childList: true, subtree: true, characterData: true});
    document.addEventListener("click", event => {
      if (watching !== token || automaticClick || !event.isTrusted) return;
      const button = event.target.closest("button,input[type=submit],[role=button]");
      const name = normalized(button?.innerText || button?.value || button?.getAttribute("aria-label"));
      if (button && (platform !== "Standard form" || (button.form && button.form === standardForm())) &&
          /^(?:submit(?: application)?|send application|confirm and submit|apply(?: now| for this job)?)$/.test(name)) {
        didSubmit = true;
        automaticToken = "";
        sendEvent("submissionAttempt", token, {method: "manual"});
      }
    }, {capture: true});
    document.addEventListener("submit", event => {
      if (watching !== token) return;
      const button = event.submitter;
      const name = normalized(button?.innerText || button?.value);
      if ((platform !== "Standard form" || event.target === standardForm()) &&
          /^(?:submit(?: application)?|send application|confirm and submit|apply(?: now| for this job)?)$/.test(name)) {
        didSubmit = true;
        if (!automaticClick && automaticToken !== token && event.isTrusted) sendEvent("submissionAttempt", token, {method: "manual"});
      }
    }, {capture: true});
    document.addEventListener("invalid", event => {
      if (watching === token && (didSubmit || automaticToken === token)) {
        sendEvent("submissionProblem", token, {code: "form_validation_error", fields: labels(event.target).slice(0, 1)});
      }
    }, {capture: true});
    check();
  }

  globalThis.jobApplyForms = {observeActions, applicationStep, fillStep, prepareStep, clickStep, fill, fillKnown, fillStandard, waitForForm, watch, confirmation, submitKeka, submitStandard, automaticResumeSupported: true};
})();
