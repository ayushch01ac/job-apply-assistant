# Job Apply Assistant

This project helps a user discover jobs through their existing assistant, review them in a Chromium extension, and track applications locally. Keep the core workflow usable with the user's existing ChatGPT Plus subscription and local tools. Prefer deterministic JavaScript for validation, matching, form handling, and tracking. Keep a pasted JSON batch usable when a desktop connector or scheduled feed is unavailable.

## Find the relevant code

| Task | Start here |
| --- | --- |
| Job identity, deduplication, manual batch parsing, profile normalization | `extension/model.mjs` |
| Scheduled Library and loopback feed ingestion | `extension/feed.mjs` |
| Sync alarms, tab lifecycle, permissions, approvals and tracker writes | `extension/worker.mjs` |
| Field recognition, résumé attachment, submission and receipt detection on a page | `extension/content.js` |
| Attempts and activity history, encrypted backup and restore | `extension/runs.mjs`, `extension/backup.mjs` |
| Tracker UI and copied search prompt, toolbar UI | `extension/dashboard.*`, `extension/popup.*` |
| Desktop tool and local queue | `plugins/job-apply-queue/server.mjs` (MCP), `bridge/server.mjs` (HTTP and disk), `plugins/job-apply-queue/settings.mjs` (shared settings) |

## Develop and verify

- Use Node.js 22 or later. The project uses native ES modules and the Node test runner. There is no build or package installation step.
- Run the closest test first, for example `node --test extension/tests/model.test.mjs` for identity changes or `node --test extension/tests/forms.test.mjs` for page behavior. Run `npm test` from the root before handing off. The bridge integration test needs a loopback socket. Report a blocked test separately from a passing one.
- For browser-facing changes, load `extension/` unpacked in a disposable Chrome or Brave profile and reload after edits. Use synthetic job and profile data. For bridge changes, `npm start` starts the local server and prints a private pairing token. See `README.md` for pairing and import steps.

## Preserve project behavior

- Keep feed input to public job metadata. Preserve the versioned feed format and source-specific batch limits. Check duplicate imports against existing history and retain the user's status, attempts and applied date.
- Route tracker mutations through the service worker's serialized event handling. Exercise retry and tab-navigation paths when changing application state.
- Keep site access, autofill, résumé upload, data-processing consent and employer submission approval distinct. Preserve destination checks and profile-change invalidation. Keep ambiguous fields and uncertain submissions available for human review. Record automatic success only on recognized employer confirmation.
- Keep profile values, résumé files, tokens, actual feed IDs and tracker exports out of committed defaults, logs added for debugging, and test fixtures. Preserve compatibility with existing backups and keep approvals and pairing credentials out of restores.
