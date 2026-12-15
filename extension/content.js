(() => {
  if (globalThis.jobApplyForms?.fillStandard) return;

  const rules = [
    ["firstName", /^(?:legal |given )?(?:first name|given name|firstname|givenname)$/],
    ["lastName", /^(?:legal )?(?:last name|family name|surname|lastname|familyname)$/],
    ["fullName", /^(?:name|full name|fullname|legal name|candidate name|applicant name)$/],
    ["email", /^(?:e mail|email|email id|email address|e mail address|personal email|emailaddress)$/],
    ["phone", /^(?:phone|phone number|phone number input|phonenumber|phonenumberinput|mobile|mobile number|mobile phone|contact number|telephone|telephone number|cell phone)$/],
    ["city", /^(?:city|current city|city of residence|current location|currentcity)$/],
    ["country", /^(?:country|country of residence|country or territory|country region)$/],
    ["linkedin", /^linkedin(?: profile)?(?: url| link)?$/],
    ["github", /^github(?: profile)?(?: url| link)?$/],
    ["employer", /^(?:current employer|current company|current organization|current organisation)$/],
    ["currentTitle", /^(?:current job title|current title|current designation|current position)$/],
    ["joiningDate", /^(?:earliest (?:available )?(?:joining|start) date|available start date|date available to start|when can you start|available to start on|joining date)$/],
    ["expectedCtcLpa", /^(?:annual )?expected (?:annual )?(?:ctc|salary|compensation)(?: in)? (?:inr )?(?:lpa|lakhs per annum|lakh per annum)(?: inr)?$/]
  ];
  const autocomplete = {
    "given-name": "firstName", "family-name": "lastName", name: "fullName",
    email: "email", tel: "phone", "address-level2": "city", "country-name": "country"
  };
  const restricted = /\b(password|otp|verification|captcha|search|referr(?:al|ed)|recruiter|emergency|alternate|alternative|secondary|manager|supervisor|signature|authorized|authorised|consent|citizenship|sponsorship|gender|ethnicity|disability|demographic|reference|guardian)\b/;
  let observer;
  let watching = "";
  let automaticClick = false;
  let automaticToken = "";

  function normalized(value) {
    return (value ?? "").split(/\s*\r?\n\s*/)[0].toLowerCase()
      .normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z\d\s]/g, " ").replace(/\s+/g, " ").trim();
  }

  function labels(field) {
    const aria = (field.getAttribute("aria-labelledby") ?? "").split(/\s+/)
      .map(id => id ? document.getElementById(id)?.textContent : "").filter(Boolean);
    return [...Array.from(field.labels ?? [], label => label.textContent), ...aria,
      field.getAttribute("aria-label"), field.getAttribute("placeholder"),
      field.getAttribute("data-automation-id"), field.name, field.id].map(normalized).filter(Boolean);
  }

  function keyFor(field, candidates) {
    if (candidates.some(label => restricted.test(label))) return "";
    const match = rules.find(([, pattern]) => candidates.some(label => pattern.test(label)));
    if (match) return match[0];
    const hint = field.autocomplete?.split(/\s+/).at(-1);
    if (autocomplete[hint]) return autocomplete[hint];
    if (field.type === "email") return "email";
    return field.type === "tel" && !candidates.some(label => /country|code|extension/.test(label)) ? "phone" : "";
  }

  function visible(field) {
    return field.getClientRects().length > 0 && getComputedStyle(field).visibility === "visible"
      && !field.closest("[inert], [aria-hidden='true']");
  }

  function inputs(root = document) {
    return [...root.querySelectorAll("input, textarea, select")].filter(field =>
      visible(field) && !field.disabled && !field.readOnly);
  }

  function availableControls() {
    const container = document.querySelector("main") ?? document.body;
    return [...container.querySelectorAll("h1,h2,h3,[role=heading],[role=alert],[role=status],[data-automation-id='pageTitle']")]
      .filter(visible).map(element => normalized(element.innerText ?? element.textContent));
  }

  function dataFor(field, key, profile) {
    const value = key === "fullName"
      ? [profile.firstName, profile.lastName].filter(Boolean).join(" ")
      : profile[key];
    if (!value) return "";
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
    if (field.type === "number" && (key === "phone" || !/^\d+(?:\.\d+)?$/.test(value))) return "";
    if (field instanceof HTMLSelectElement) {
      return [...field.options].find(option => !option.disabled && option.value &&
        normalized(option.textContent) === normalized(value))?.value ?? "";
    }
    return value;
  }

  function emit(field) {
    field.dispatchEvent(new Event("input", {bubbles: true}));
    field.dispatchEvent(new Event("change", {bubbles: true}));
  }

  function put(field, value) {
    const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(field, value);
    emit(field);
  }

  function attachResume(resumeFields, resume) {
    if (!resumeFields.length) return {attached: false, resumeIssue: "resume_field_not_found"};
    const blank = resumeFields.find(input => !input.files.length);
    if (!blank) return {attached: false, resumeIssue: "resume_already_selected"};
    if (blank.accept && !blank.accept.split(",").some(type =>
      [".pdf", "application/pdf", "application/*", "*/*"].includes(type.trim().toLowerCase()))) {
      return {attached: false, resumeIssue: "resume_pdf_not_accepted"};
    }
    const bytes = Uint8Array.from(atob(resume.data), character => character.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], resume.name, {type: "application/pdf"}));
    blank.files = transfer.files;
    emit(blank);
    return blank.files.length ? {attached: true} : {attached: false, resumeIssue: "resume_rejected"};
  }

  function resumeInput(field) {
    const names = labels(field);
    return field.type === "file" && names.some(label => /\b(resume|cv)\b|^resumefile$/.test(label))
      && !names.some(label => /cover|identity|degree/.test(label));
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
    let filled = 0;
    const review = new Set();
    for (const {field, candidates, key} of named) {
      if (String(field.value).trim()) continue;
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
    const resumeFields = resume ? fields.filter(resumeInput) : [];
    return {filled, ...(resume ? attachResume(resumeFields, resume) : {attached: false}), review: [...review].slice(0, 8)};
  }

  function fillCars24(profile, resume) {
    const form = document.querySelector("#applicationForm");
    const name = form?.querySelector("input#candidateName");
    const email = form?.querySelector("input[type=email], input[autocomplete=email], input[placeholder='Enter your email id' i]");
    const phone = form?.querySelector("input[type=tel], input[autocomplete=tel-national], input[placeholder^='Enter your mobile number' i]");
    const country = form?.querySelector("select#candidateCountryCode");
    const file = form?.querySelector("input#candidateResume[type=file]");
    if (!form || ![name, email, phone, country].every(field => field && visible(field)) ||
        form.querySelector("input[type=password], input[autocomplete=one-time-code]")) {
      return {blocked: "Brave could not find the CARS24 application fields on this page.", code: "cars24_form_not_found"};
    }

    let filled = 0;
    const review = [];
    function setAnswer(field, value, label) {
      if (field.value.trim()) return;
      if (value && !field.disabled && !field.readOnly) {
        put(field, value);
        if (field.value === value) {
          filled++;
          return;
        }
      }
      review.push(label);
    }
    setAnswer(name, dataFor(name, "fullName", profile), "Full name");
    setAnswer(email, profile.email, "Email ID");

    const savedNumber = (profile.phone ?? "").replace(/[\s().-]/g, "");
    const number = savedNumber.match(/^\+91([6-9]\d{9})$/)?.[1] ??
      (normalized(profile.country) === "india" ? savedNumber.match(/^([6-9]\d{9})$/)?.[1] : "");
    const india = [...country.options].find(option => !option.disabled && option.value &&
      ["91 india", "india 91"].includes(normalized(option.textContent)));
    if (!phone.value.trim() && number && india && !phone.disabled && !phone.readOnly && !country.disabled) {
      if (country.value !== india.value) put(country, india.value);
      setAnswer(phone, country.value === india.value ? number : "", "Mobile number");
    } else if (!phone.value.trim()) {
      review.push("Mobile number and country code");
    }

    const attachment = resume ? attachResume(file && !file.disabled ? [file] : [], resume) : {attached: false};
    if (!file?.files?.length) review.push("Upload résumé");
    const consent = form.querySelector("input#candidateConsent[type=checkbox]");
    if (!consent?.checked) review.push("Personal data consent");
    return {filled, review, ...attachment};
  }

  function stopped(code, detail, fields = []) {
    return {clicked: false, code, detail, fields};
  }

  function standardForm() {
    const forms = [...document.querySelectorAll("form")].filter(form => {
      if (!visible(form)) return false;
      const fields = inputs(form);
      if (fields.filter(resumeInput).length !== 1) return false;
      const identity = new Set(fields.map(field => keyFor(field, labels(field))));
      return identity.has("email") && (identity.has("fullName") || (identity.has("firstName") && identity.has("lastName")));
    });
    return forms.length === 1 ? forms[0] : null;
  }

  function fillStandard(profile, resume, autoSubmit) {
    const form = standardForm();
    if (!form) return {blocked: "No single application form with identifiable name, email and résumé fields was found.", code: "standard_form_not_found"};
    const button = submitButton(form, true, true);
    const action = button?.getAttribute("formaction") || form.getAttribute("action");
    if (action && new URL(action, location.href).origin !== location.origin) {
      return {blocked: "The application form points to a different website.", code: "submit_origin_mismatch"};
    }
    const result = fill(profile, null, true, form);
    if (result.blocked || !autoSubmit) {
      return result.blocked || !resume ? result : {...result, ...attachResume(inputs(form).filter(resumeInput), resume)};
    }
    const issue = button ? submissionIssue(profile, button, true, true)
      : stopped("submit_control_not_unique", "No single application Submit button was found. Review this step in Brave.");
    if (issue) return {...result, submissionIssue: issue};
    return {...result, ...attachResume(inputs(form).filter(resumeInput), resume)};
  }

  function sendEvent(type, token, data = {}) {
    chrome.runtime.sendMessage({type, token, ...data}).catch(() => {});
  }

  function submitKeka(profile, expectedRequisition, token) {
    const actual = location.pathname.match(/^\/careers\/applyjob\/(\d+)\/?$/i)?.[1];
    if (actual !== expectedRequisition || !actual) return stopped("requisition_mismatch", "Open the exact authorized Keka application.");
    const main = document.querySelector("main") ?? document.body;
    if (verificationRequired(main)) return stopped("verification_required", "The form contains a verification step.");
    const button = submitButton(main);
    if (!button) return stopped("submit_control_not_unique", "The page has no single verified Submit button.");
    return submissionIssue(profile, button) ?? clickSubmit(button, token);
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

  function submissionIssue(profile, button, standard = false, beforeAttachment = false) {
    const form = button.form;
    if (standard && verificationRequired(document)) return stopped("verification_required", "The page contains a verification step.");
    const visibleFormFields = [...form.elements].filter(field => !field.disabled && visible(field));
    const identity = new Set();
    let attached = false;

    for (const field of visibleFormFields) {
      if (["submit", "button", "reset", "fieldset", "output"].includes(field.type)) continue;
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
    const policyText = normalized(form.innerText.replace(/\s+/g, " "));
    const action = button.getAttribute("formaction") || form.getAttribute("action");
    if (action && new URL(action, location.href).origin !== location.origin) {
      return stopped("submit_origin_mismatch", "The submit button points to a different website.");
    }
    if (standard && (button.getAttribute("formtarget") || form.getAttribute("target") || "_self").toLowerCase() !== "_self") {
      return stopped("submit_target_changed", "The form opens a separate submission target.");
    }
    if (standard && (button.getAttribute("formmethod") || form.getAttribute("method") || "get").toLowerCase() !== "post") {
      return stopped("unverified_submission_method", "This form has no verified POST submission. Review it in Brave.");
    }
    if (/\b(?:i agree|by (?:clicking|submitting|applying)|terms (?:of|and)|privacy policy|your consent)\b/.test(policyText)) {
      return stopped("declaration_required", "The form includes a declaration or agreement.");
    }
    if (form.querySelector("[aria-required=true][role=combobox], [aria-required=true][role=checkbox], [aria-required=true][role=radiogroup]")) {
      return stopped("custom_input_required", "A required custom field needs review.");
    }
    if (!identity.has("email") || !(identity.has("fullName") || (identity.has("firstName") && identity.has("lastName"))) ||
        !attached || (beforeAttachment ? visibleFormFields.some(field => field.type !== "file" && field.validity?.valid === false)
          : !form.checkValidity())) return stopped("required_details_incomplete", "Check the contact fields, required answers, and attached résumé.");
    return null;
  }

  function submitStandard(profile, token) {
    const form = standardForm();
    const button = form && submitButton(form, true);
    if (!button) return stopped("submit_control_not_unique", "No single application Submit button was found.");
    return submissionIssue(profile, button, true) ?? clickSubmit(button, token);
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

  globalThis.jobApplyForms = {fill, fillCars24, fillStandard, watch, confirmation, submitKeka, submitStandard};
})();
