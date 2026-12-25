# Job Apply Assistant

This project helps a user discover jobs from their résumé and through their existing assistant, review them in a Chromium extension, and track applications locally. Keep the core workflow usable with the user's existing ChatGPT Plus subscription and local tools. Prefer deterministic JavaScript for validation, matching, form handling, and tracking. Keep a pasted JSON batch usable when a desktop connector or scheduled feed is unavailable.

## Improvement reviews

For requests to improve the extension, review any available **Analytics → Download improvement report** snapshot. Prioritize recurring failures, reproduce them with synthetic data and add regression tests. Compare version sample sizes and distinguish user edits from verified failures. Keep diagnostics local, category-only and limited to a rolling 20 days. Preserve tracker history separately.

## Find the relevant code

| Task | Start here |
| --- | --- |
| Improvement reports, field signals and retention | `extension/diagnostics.mjs`, `extension/content.js`, `extension/worker.mjs` |
| Job identity, deduplication, manual batch parsing, profile normalization | `extension/model.mjs` |
| Local PDF extraction and recurring employer-board matching | `extension/local-search.mjs`, `extension/boards.mjs`, `extension/matching.mjs`, `extension/resume-text.mjs`, `extension/vendor/pdfjs/`, `extension/resume-discovery.mjs` |
| Opt-in signed-in search tabs, local review leads and search reports | `extension/portals.mjs`, `extension/discovery-view.mjs`, `extension/local-search.mjs` |
| IndexedDB migration, job edits and saved PDF copies | `extension/tracker-store.mjs` |
| Queue ranking, opening windows, alerts, dashboard metrics and prompts | `extension/queue.mjs`, `extension/insights.mjs` |
| Browser account setup, result health and provider URL checks | `extension/schedule.mjs`, `extension/dashboard.*`, `extension/worker.mjs` |
| Local CLI scheduling, overlap warnings and fallback | `extension/daily.mjs`, `bridge/search.mjs` |
| Scheduled Library, loopback and browser-chat imports | `extension/feed.mjs`, `extension/web-chat.mjs` |
| Sync and discovery alarms, setup completion, tab lifecycle, approvals and serialized tracker writes | `extension/worker.mjs` |
| One-time multi-step runs, destination validation and step limits | `extension/flow.mjs`, `extension/worker.mjs`, `extension/content.js` |
| Field recognition, résumé attachment, submission and receipt detection on a page | `extension/content.js` |
| Attempts and activity history, encrypted backup and restore | `extension/activity-view.mjs`, `extension/runs.mjs`, `extension/backup.mjs` |
| First-install setup, résumé handoff, saved listing links and toolbar controls | `extension/dashboard.*`, `extension/popup.*`, `extension/pause.mjs` |
| Role suggestions, alternate titles, screening question editor and search prompt | `extension/roles.mjs`, `extension/search.mjs`, `extension/dashboard.mjs` |
| Desktop tool and local queue | `plugins/job-apply-queue/server.mjs` (MCP), `bridge/server.mjs` (HTTP and disk), `plugins/job-apply-queue/settings.mjs` (shared settings) |

## Develop and verify

- Use Node.js 22 or later. The project uses native ES modules and the Node test runner. There is no build or package installation step.
- Run the closest test first, for example `node --test extension/tests/model.test.mjs` for identity changes or `node --test extension/tests/forms.test.mjs` for page behavior. Run `npm test` from the root before handing off. The bridge integration test needs a loopback socket. Report a blocked test separately from a passing one.
- For browser-facing changes, load `extension/` unpacked in a disposable Chrome or Brave profile and reload after edits. Use synthetic job and profile data. For bridge changes, `npm start` starts the local server and prints a private pairing token. See `README.md` for pairing and import steps.

For setup or scheduling changes, run `node --test extension/tests/discovery.test.mjs extension/tests/worker.test.mjs extension/tests/web-chat.test.mjs`. Test rejection of mismatched domains, unconfirmed tasks and local-only setup. In a disposable browser profile, check both provider guides, finish setup with synthetic data, reopen the tracker, pause in the popup, and resume in the tracker. Close a listing tab and reopen it from **All** and **Application activity**. Exercise a legacy requisition-only record through **Add missing listing link**.

## Setup and scheduling

- First install requires a saved résumé, a recurring ChatGPT or Claude task and a matching connected result source. Offer ChatGPT conversation, Claude scheduled task or ChatGPT Library feed. Require explicit user confirmation after they check the next run in Scheduled. The extension has no direct schedule verification API. Never treat a copied prompt or connected destination as proof of a recurring task.
- Enforce setup in the worker as well as the dashboard. Validate exact provider origins and conversation or task paths, open tab or validated Library feed, site permission and the confirmed source. Preserve completed profiles. Missing completion records, browser matching, generic chats, local pairing and CLI schedules cannot bypass first setup.
- Guide users through provider scheduling, the two daily times in the displayed time zone, reuse of existing tasks, permission requests and recovery if scheduling or Library support is unavailable. Keep the CLI and desktop MCP bridge optional and outside first install. Do not start a paid CLI run during onboarding.
- Keep Browser account, Browser employer boards and Local CLI separate. Hosted models are provider-controlled. Never imply that CLI model preferences or fallbacks apply to browser tasks. Prepare one-time search is a guided prompt, separate from Sync now.
- Measure freshness from valid batch timestamps, including zero-match results. Keep each source’s health independent and only advance the import timestamp for new jobs. Automatic tab recovery requires opt-in and a confirmed provider conversation. Reset consent on URL changes, respect pause, check permissions and limit retries between local slots.
- Retain supplemental browser matching, generic conversation imports, manual JSON and desktop connectors after setup. Check exact conversation addresses again in the top frame. Only import explicitly formatted public job shortlists. Some providers deliver each run in a separate conversation.
- Hide onboarding on completed installs. Keep connection changes under **Job sources → Manage connections** and the single résumé upload under **Autofill profile** after setup.
- Extract text locally with the bundled PDF.js files. The user explicitly copies and pastes the setup prompt to share résumé text with an assistant. Keep the PDF and extracted text out of job-board requests and public feeds.
- Keep the local search’s 12:30 PM and 6 PM slots in the browser’s local time. Restore missing alarms on startup and respect both global pause and source-specific settings. Preserve pairing, feed selection and résumé when pausing. Provider-hosted schedules are managed in the provider account.
- Use the saved HTTPS listing for **Visit listing** across statuses. Keep the tracked **Open** action available for application workflows. When adding a missing URL, preserve the existing job ID, status and attempts.

- Keep search capacity (20 verified listings per run) distinct from transport limits (6 Library rows, 12 per chat block, 3 per bridge batch) and application tab limits. Keep hosted review leads and search reports outside public feeds.
- Only inspect rendered job cards in opted-in search tabs on explicitly supported origins, with site permission and a fresh top-frame URL check. Use review-only leads for portal cards and unsupported relocation budgets. Recheck pause, setup and search settings before serialized writes. Never log or retain page text, session data or search URLs.

## Cost and storage

- Keep matching, fit scoring, reminders, form handling, analytics and résumé selection local. Keep CLI scheduling opt-in. Do not start extra scheduled AI searches.
- Use IndexedDB through the serialized worker for tracked jobs and saved PDF copies. Preserve the migration marker and job order. Keep notes and attachment names out of plain tracker exports.
- Keep custom screening answers interactive only. Preserve exact labels and screening review during automated steps. Extend the disposable Chromium checks in `bridge/browser-smoke.mjs` when changing tracker workflows.

## Preserve project behavior

- Keep feed input to public job metadata. Preserve the versioned feed format and source-specific batch limits. Check duplicate imports against existing history and retain the user's status, attempts and applied date.
- Route tracker mutations through the service worker's serialized event handling. Exercise retry and tab-navigation paths when changing application state.
- Keep manual listings eligible for user-initiated filling only. Multi-step submission requires separate per-role approval. Check the profile, destination and previous attempts before each step. Never repeat an uncertain click. Test with `node --test extension/tests/flow.test.mjs extension/tests/forms.test.mjs extension/tests/worker.test.mjs`.
- Keep site access, autofill, résumé upload, data-processing consent and employer submission approval distinct. Preserve destination checks and profile-change invalidation. Keep ambiguous fields and uncertain submissions available for human review. Record automatic success only on recognized employer confirmation.
- Keep profile values, résumé files, tokens, actual feed IDs and tracker exports out of committed defaults, logs added for debugging, and test fixtures. Preserve compatibility with existing backups and keep approvals and pairing credentials out of restores.
