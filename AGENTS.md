# Job Apply Assistant

This project helps a user discover jobs from their résumé and through their existing assistant, review them in a Chromium extension, and track applications locally. Keep the core workflow usable with the user's existing ChatGPT Plus subscription and local tools. Prefer deterministic JavaScript for validation, matching, form handling, and tracking. Keep a pasted JSON batch usable when a desktop connector or scheduled feed is unavailable.

## Find the relevant code

| Task | Start here |
| --- | --- |
| Job identity, deduplication, manual batch parsing, profile normalization | `extension/model.mjs` |
| Local PDF extraction and recurring employer-board matching | `extension/resume-text.mjs`, `extension/vendor/pdfjs/`, `extension/resume-discovery.mjs` |
| Scheduled Library, loopback and browser-chat imports | `extension/feed.mjs`, `extension/web-chat.mjs` |
| Sync and discovery alarms, setup completion, tab lifecycle, approvals and serialized tracker writes | `extension/worker.mjs` |
| One-time multi-step runs, destination validation and step limits | `extension/flow.mjs`, `extension/worker.mjs`, `extension/content.js` |
| Field recognition, résumé attachment, submission and receipt detection on a page | `extension/content.js` |
| Attempts and activity history, encrypted backup and restore | `extension/runs.mjs`, `extension/backup.mjs` |
| First-install setup, résumé handoff, saved listing links and toolbar controls | `extension/dashboard.*`, `extension/popup.*`, `extension/pause.mjs` |
| Search preferences and ordinary copied prompt | `extension/search.mjs` |
| Desktop tool and local queue | `plugins/job-apply-queue/server.mjs` (MCP), `bridge/server.mjs` (HTTP and disk), `plugins/job-apply-queue/settings.mjs` (shared settings) |

## Develop and verify

- Use Node.js 22 or later. The project uses native ES modules and the Node test runner. There is no build or package installation step.
- Run the closest test first, for example `node --test extension/tests/model.test.mjs` for identity changes or `node --test extension/tests/forms.test.mjs` for page behavior. Run `npm test` from the root before handing off. The bridge integration test needs a loopback socket. Report a blocked test separately from a passing one.
- For browser-facing changes, load `extension/` unpacked in a disposable Chrome or Brave profile and reload after edits. Use synthetic job and profile data. For bridge changes, `npm start` starts the local server and prints a private pairing token. See `README.md` for pairing and import steps.

For setup or scheduling changes, run `node --test extension/tests/discovery.test.mjs extension/tests/worker.test.mjs`. In a disposable browser profile, finish setup, reopen the tracker, pause in the popup, and resume in the tracker. Close a listing tab and reopen it from **All** and **Application activity**. Exercise a legacy requisition-only record through **Add missing listing link**.

## Setup and scheduling

- Open setup on fresh install. Save the chosen provider and completion state per browser profile. Check for a saved résumé and the selected provider’s feed or pairing before marking setup complete. Signed-in browser chat and local search work without a bridge or Library feed. Browser chat can import manually or poll a user-connected HTTPS conversation. Match the exact address again inside the top frame and accept only explicitly formatted public job shortlists.
- Hide onboarding on completed installs. Keep connection changes under **Job sources → Manage connections** and the single résumé upload under **Autofill profile** after setup.
- Extract text locally with the bundled PDF.js files. The user explicitly copies and pastes the setup prompt to share résumé text with an assistant. Keep the PDF and extracted text out of job-board requests and public feeds.
- Keep the local search’s 12:30 PM and 6 PM slots in the browser’s local time. Restore missing alarms on startup and respect both global pause and source-specific settings. Preserve pairing, feed selection and résumé when pausing. Provider-hosted schedules are managed in the provider account.
- Use the saved HTTPS listing for **Visit listing** across statuses. Keep the tracked **Open** action available for application workflows. When adding a missing URL, preserve the existing job ID, status and attempts.

## Preserve project behavior

- Keep feed input to public job metadata. Preserve the versioned feed format and source-specific batch limits. Check duplicate imports against existing history and retain the user's status, attempts and applied date.
- Route tracker mutations through the service worker's serialized event handling. Exercise retry and tab-navigation paths when changing application state.
- Keep manual listings eligible for user-initiated filling only. Multi-step submission requires separate per-role approval. Check the profile, destination and previous attempts before each step. Never repeat an uncertain click. Test with `node --test extension/tests/flow.test.mjs extension/tests/forms.test.mjs extension/tests/worker.test.mjs`.
- Keep site access, autofill, résumé upload, data-processing consent and employer submission approval distinct. Preserve destination checks and profile-change invalidation. Keep ambiguous fields and uncertain submissions available for human review. Record automatic success only on recognized employer confirmation.
- Keep profile values, résumé files, tokens, actual feed IDs and tracker exports out of committed defaults, logs added for debugging, and test fixtures. Preserve compatibility with existing backups and keep approvals and pairing credentials out of restores.
