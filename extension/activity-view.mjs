import {applicationActivity,lastEvent,methodOf,stages,reviewGroups,reviewText} from "./runs.mjs";

export function activityView({getJobs,element,find,listingLink,openJob,run,show,timeLabel}) {
  function attemptRow(attempt, expanded) {
    const last = lastEvent(attempt);
    const isAutomatic = last.state === "Confirmed" && methodOf(attempt) === "Automatic";
    const outcome = isAutomatic ? "Automatically applied" : last.state;
    const row = element("details", "", "activity-attempt");
    row.dataset.run = attempt.id;
    row.open = expanded.has(attempt.id);
    const header = element("summary");
    const label = element("span", "", "activity-role");
    label.append(element("strong", [attempt.mode + " attempt", timeLabel.format(new Date(last.at))].join(" · ")),
      element("span", stages[last.stage], "muted"));
    header.append(label, element("span", outcome, isAutomatic ? "activity-result applied-result" : "activity-result"));
    row.append(header);
    const events = element("ol", "", "activity-events");
    for (const event of attempt.events) {
      const item = element("li");
      item.append(element("strong", timeLabel.format(new Date(event.at)) + " · " + stages[event.stage]),
        element("span", event.detail, "event-text"),
        element("code", event.code));
      if (event.fields.length) item.append(element("span", "Fields: " + event.fields.join(", "), "event-text muted"));
      events.append(item);
    }
    row.append(events);
    return row;
  }

  function activityRow({job, attempts, status}, expandedJobs, expandedAttempts) {
    const row = element("details", "", "activity-row");
    row.dataset.job = job.id;
    row.open = expandedJobs.has(job.id);
    const header = element("summary");
    const label = element("span", "", "activity-role");
    const count = `${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"}`;
    const latest = lastEvent(attempts[0]);
    label.append(element("strong", [job.company, job.title].join(" · ")),
      element("span", [job.requisition, count, `Last activity ${timeLabel.format(new Date(latest.at))}`].filter(Boolean).join(" · "), "muted"));
    const submitted = ["Applied", "Automatically applied"].includes(status);
    header.append(label, element("span", status, submitted ? "activity-result applied-result" : "activity-result"));
    row.append(header, listingLink(job), element("p", latest.detail, "activity-detail"));
    if (latest.fields.length) row.append(element("p", "Fields: " + latest.fields.join(", "), "activity-detail muted"));
    const list = element("div", "", "activity-attempts");
    list.append(...attempts.map(attempt => attemptRow(attempt, expandedAttempts)));
    row.append(list);
    if (["Queued", "Needs review"].includes(job.status) && job.url) {
      const resume = element("button", "Open in browser", "secondary activity-open");
      resume.type = "button";
      resume.addEventListener("click", run(() => openJob(job)));
      row.append(resume);
    }
    return row;
  }

  function renderReview() {
    if (!find("run-review").open) return;
    const groups = reviewGroups(getJobs());
    const scope = find("review-scope");
    const previous = scope.value || "latest";
    const options = [new Option("Latest run", "latest"), new Option("All runs", "all")];
    for (const group of groups) {
      options.push(new Option(group.label + " · " + timeLabel.format(new Date(group.at)) + " · " + group.entries[0].job.company, group.key));
    }
    scope.replaceChildren(...options);
    scope.value = options.some(option => option.value === previous) ? previous : "latest";
    const group = groups.find(item => item.key === scope.value) ?? groups[0];
    const entries = scope.value === "all" ? groups.flatMap(item => item.entries) : group?.entries ?? [];
    find("review-report").textContent = entries.length ? reviewText(entries) : "No application attempt has been recorded yet.";
    find("copy-review").disabled = !entries.length;
  }

  find("review-scope").addEventListener("change", renderReview);
  find("run-review").addEventListener("toggle", renderReview);
  find("copy-review").addEventListener("click", run(async () => {
    await navigator.clipboard.writeText(find("review-report").textContent);
    show("Diagnostic report copied.");
  }));

  function renderActivity() {
    renderReview();
    const container = find("activity");
    const expandedJobs = new Set([...container.querySelectorAll("details[data-job][open]")].map(row => row.dataset.job));
    const expandedAttempts = new Set([...container.querySelectorAll("details[data-run][open]")].map(row => row.dataset.run));
    const applications = applicationActivity(getJobs());
    const total = `${applications.length} ${applications.length === 1 ? "application" : "applications"} with activity`;
    const counts = ["Automatically applied", "Needs review", "Failed", "Awaiting confirmation"].flatMap(status => {
      const count = applications.filter(application => application.status === status).length;
      return count ? [`${count} ${status.toLowerCase()}`] : [];
    });
    find("activity-summary").textContent = [total, ...counts].join(" · ");
    find("export-activity").disabled = !applications.length;
    const selection = find("activity-filter").value;
    const visible = selection === "all" ? applications : applications.filter(application => application.status === selection);
    container.replaceChildren(...visible.map(application => activityRow(application, expandedJobs, expandedAttempts)));
    if (!visible.length) container.append(element("p", "No activity in this view.", "empty muted"));
  }

  return renderActivity;
}
