# Job Apply Assistant

Schedule a job search with ChatGPT or Claude, review matches in Chrome or Brave, and track applications locally.

**You need** a résumé PDF with selectable text (up to 3 MB) and **Scheduled** in your ChatGPT or Claude account. You can skip the terminal, Node.js, desktop app and API keys.

[First install](#first-install) · [Daily search options](#daily-search-options) · [Why is a job queued?](#why-is-a-job-queued) · [Change settings](#change-settings-without-reinstalling) · [Troubleshooting](#troubleshooting) · [Optional integrations](#optional-integrations)

## First install

### 1. Load the extension

1. Clone this repository or use **Code → Download ZIP** and extract it to a permanent folder.
2. Open `chrome://extensions` or `brave://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the [extension](extension/) folder containing `manifest.json`.

### 2. Set up your search

1. Upload your PDF in the tracker that opens. To reopen it, click the extension icon → **Finish setup**.
2. Optionally expand **Customize your search** to set roles, experience, skills, locations and pay.
3. Select one search method and click **Copy setup prompt with résumé text**. Review the extracted text before sharing it. The PDF stays in your browser.

**Already have a recurring search?** Reuse the existing task and results destination to avoid duplicates.

**ChatGPT conversation** (default) — Paste the prompt into a dedicated [ChatGPT chat](https://chatgpt.com/) and approve the schedule, or use **Scheduled → New task**. Copy the full `chatgpt.com/c/…` address of the results chat.

<details>
<summary><strong>Using Claude instead?</strong></summary>

1. Select **Claude · scheduled task**. In [Claude Scheduled](https://claude.ai/scheduled-task), choose **New task → Create with Claude** or start a new conversation.
2. Paste the prompt, review the times and click **Schedule**.
3. Copy the full URL of the results conversation or individual task. The general Scheduled list cannot receive imports.

</details>

<details>
<summary><strong>Using a ChatGPT Library file instead?</strong></summary>

Choose **ChatGPT · scheduled Library feed** if your task can keep updating the same private JSON file. Paste the feed prompt into ChatGPT, confirm it created the schedule and file, and copy the private Library link or file ID. This method works with the conversation tab closed.

</details>

### 3. Connect results and finish

1. In **Scheduled**, verify the next run. The prompt requests **12:30 PM and 6 PM daily** in the displayed time zone. Create one task per time if needed.
2. Return to the tracker. Select **Import only** if you want to review jobs before tabs open.
3. Paste the results URL → **Connect conversation**. Keep that tab open in the same browser profile. For Library, use the link or file ID → **Connect scheduled feed**.
4. Grant site access, check **I checked Scheduled…** and click **Finish setup**.

Use **Job sources → Sync now** to see how many jobs were added and tabs opened.

## Daily search options

Open **Job sources** to manage these independently. You can keep your existing scheduled task and results connection after updating.

| Option | Where it runs | Model choice |
| --- | --- | --- |
| **Browser account** (recommended) | ChatGPT or Claude runs your recurring task. The extension checks its results in your signed-in browser profile. | Check the task in **Scheduled**. Choose an eligible model there if available. Claude also offers **New task → Set up manually → Model**. |
| **Browser employer boards** | The extension matches your résumé against six public boards while your browser is running. Pause or resume it separately. | Uses local keyword matching without AI. |
| **Local CLI · Advanced** | Optional scheduling on your computer through the paired bridge. | Preferred model, reasoning effort and fallback order apply only to CLI runs. |

**Search now** prepares a one-time prompt from your saved preferences. Copy it into a chat with your résumé or skills summary, choose a model there and send it. The prompt does not include the PDF or extracted résumé text. **Sync now** checks existing results. For an unconnected chat, paste the JSON into **Add jobs**.

**Avoid duplicate searches.** A browser login does not start a task or sign in a CLI. The extension cannot inspect or enforce the hosted model or verify the schedule. Check the provider before enabling a second schedule. Disconnecting an import source does not stop either schedule.

## Why is a job queued?

In **Applications**, each queued role shows **No attempt recorded** or a clickable attempt count. Click the count to see exactly where the run stopped in **Activity**.

| What you see | What to do |
| --- | --- |
| Outside automatic sync | Local résumé matches and ordinary pasted jobs wait for review. Choose **Automate on sync** for a role you want. **Keep in queue** cancels it before it opens. |
| Waiting for a successful sync | Use **Job sources → Sync now**. Each successful sync opens up to three eligible roles in queue order. Check **Needs review** and **Activity** afterwards. |
| A source reported a sync error | Check the last sync message in **Job sources**. Reopen the connected conversation or reconnect the source, then use **Sync now**. |
| Imports off, paused or Import only | Resume searches, enable imports or clear **Import only** in **Job sources** as appropriate. This affects all eligible jobs. |
| Already opened or restored | Use **Open** to continue from the toolbar. Using **Open** takes it out of automatic sync. **Visit listing** just opens the saved URL. |
| Apply manually or View invitation | Open the form yourself and sign in if needed, or follow the email invitation. These jobs never start automatically. |

## Review an application

Save your résumé and answers under **Autofill profile**. Optional answers include current and expected annual CTC in LPA, notice period in days, experience in years, preferred location and portfolio URL.

| Goal | What to choose |
| --- | --- |
| Fill a form yourself | Click **Open** on the role, then the extension icon → **Fill saved answers** or **Fill and attach saved PDF**. |
| Prepare forms automatically | In **Permissions**, enable queued autofill. Automatic PDF attachment and data-processing consent have separate controls. Some sites upload files immediately. |
| Authorize a supported submission | In the extension popup, choose **Review submission approval**. Check the role before clicking **Authorize and run**. You can remember the employer for that exact site, profile and résumé. Changes require new approval. Revoke with **Clear employer approvals**. |
| Continue through several steps | Choose **Fill, continue & submit…** and confirm the employer, role and optional PDF. Each role needs its own approval. |

**Check Activity before retrying.** A tab opened by automatic sync counts as an attempt, even if it stops at employer approval. Only a recognized receipt automatically marks a job **Applied**. You can record the outcome manually.

<details>
<summary><strong>Where automation stops and how to diagnose a failure</strong></summary>

The extension checks the URL, profile and PDF throughout each run. It verifies answers before clicking a single Next, Continue or Review button and handles up to ten steps including Submit. Employers may save earlier steps. Submission requires verified name and email, plus the PDF if requested.

Handle logins, CAPTCHA, screening questions and agreements yourself. Changed or repeated steps, unsupported controls, embedded forms and unrecognized redirects may require manual completion.

In **Activity → Review application runs**, select the latest run, an earlier run or all runs. Each scheduled sync groups the jobs it opened. Manual and older attempts appear individually. The report updates as confirmations arrive and counts each reason for stopping.

Use **Copy diagnostic report** to share the report with your coding assistant. Ask it to identify recurring failures, add a synthetic regression test and preserve employer approvals and manual screening decisions. Reload the extension after a fix and compare the next run. If submission is uncertain, check the employer receipt before retrying.

</details>

## Reopen a closed tab

Click **Visit listing** beside the job or in its expanded **Application activity** entry. It opens the saved URL in a new tab. If the job has left **Queue**, look under **Needs review** or **All**. For an older entry containing only a requisition ID, choose **Add missing listing link** and save the employer’s HTTPS URL once.

## Other ways to add jobs

Use **Add jobs → Add one job** for an individual listing. For a regular chat, save your criteria under **Job sources → Job-search preferences**, then paste **Copy job-search prompt** into the assistant. Paste its JSON reply into **Add jobs** and click **Import jobs**. Matching requisitions retain their existing status and sync selection.

## Change settings without reinstalling

| To change | Open in the tracker |
| --- | --- |
| Résumé or saved form answers | **Autofill profile** → **Replace résumé PDF** or edit answers and click **Save profile**. Replacing the PDF opens search preferences for review. |
| Roles, skills, locations or compensation | **Job sources → Edit search preferences** → **Save search preferences**. Check any detected skill changes. For last-priority cities, enter both the cities and their minimum annual budget. |
| Assistant or feed | **Job sources → Manage connections** → choose a search method, follow its steps and click **Save connection settings**. Switching methods keeps existing connections. Select a previous method to disconnect its source explicitly. |
| Existing assistant schedule | After saving preferences, use **Copy update for existing task** or **Copy updated browser-chat search**. Paste into the existing task or conversation. Confirm the change there before marking it confirmed in the tracker. The copied update includes extracted résumé text when available. |
| CLI model, fallback order or times | **Job sources → Local CLI · Advanced** → edit and **Save local schedule**. This is independent of assistant schedules. |

Under **Job sources → Manage connections** you can also select **Signed-in browser chat (any assistant)** for on-demand prompts or manual JSON imports, **Browser employer boards** for local matching, or a desktop connector for the optional bridge. Changing a method does not pause an existing task. Connecting a different conversation replaces the single tracked conversation URL.

## What runs after setup?

- **Résumé search** runs after upload, then at **12:30 PM and 6:00 PM in your computer’s local time** while the browser is running. It matches English résumé terms against job titles at Cloudflare, Elastic, GitLab, MongoDB, Razorpay, and Stripe, adding up to twelve new listings per run. Saved location preferences set the order. Java backend searches also rank descriptions for JVM stack matches and filter unrelated titles. Include wording such as `target 4+ years` in the experience field to exclude higher stated minimums.
- **Assistant imports** check enabled sources about every three minutes while the browser is running. Select **Import only** before connecting if you want every listing to wait for manual review. Otherwise, a sync can open up to three application tabs. A desktop bridge must be running for desktop imports.
- **Pause searches and imports** in the popup or tracker stops local discovery and feed imports. **Resume searches and imports** uses the saved settings. To pause a scheduled task running in your assistant account, use that assistant’s task controls.

The prompt covers LinkedIn Jobs, Naukri, Workday and other boards. Openings that require sign-in can use `"applicationMethod":"manual"`. Choose **Apply manually**, sign in and use the toolbar to fill the form on request.

## Troubleshooting

<details>
<summary><strong>I can’t find Scheduled or create a Library file</strong></summary>

Check your account and workspace settings. See the [ChatGPT instructions](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) or [Claude instructions](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork). If scheduling is unavailable, use the other provider. If only Library updates are unavailable, use a ChatGPT scheduled conversation.

</details>

<details>
<summary><strong>Finish setup is unavailable</strong></summary>

The extension checks the résumé, connection and site access. Only you can verify an active schedule. A one-time reply, local search or CLI pairing alone cannot complete setup.

Follow the message above the button. Match the selected provider to the connected results page. A homepage or shared link will not work. Keep the page open in this browser profile and reconfirm the next run after changing sources.

Existing completed profiles keep their settings. Each new browser profile needs setup. Reuse the same active schedule before restoring a backup.

</details>

<details>
<summary><strong>No new matches appeared</strong></summary>

Under **Job sources → Browser account**, each connection shows the timestamp of its latest valid shortlist and the last successful check. An empty shortlist counts as a result. A repeat check of the same batch leaves the result time unchanged. Results older than 24 hours and checks overdue by 15 minutes trigger warnings. Under **Imports**, the last new import time changes only when a sync adds jobs.

For a scheduled conversation, optionally enable **Reopen a missing results tab in the background**. If unavailable, confirm the current conversation and next run under **Manage connections** first. Reopening is limited to once between the 12:30 PM and 6 PM local search times and once overnight. It stops when imports are paused and resets when you change the conversation. It cannot sign in for you or find a new conversation.

Click **Job sources → Sync now** and check the status. An empty shortlist or a batch of duplicates can give zero additions. Keep the exact connected conversation open. If each run creates a different conversation, connect the new results page or paste its formatted JSON under **Add jobs**.

</details>

## Optional integrations

Skip this section for a scheduled conversation. Only desktop connectors and local CLI scheduling need the bridge.

<details>
<summary><strong>Connect an existing ChatGPT scheduled search</strong></summary>

Use this if your ChatGPT task already writes job listings to a private JSON file in your Library. The extension reads that file while your browser is running.

1. Sign in to the ChatGPT account that owns the file in the browser where you installed the extension.
2. In the tracker, open **ChatGPT scheduled search** in the setup panel or under **Job sources → Manage connections**. Paste the file’s Library link or file ID, click **Connect scheduled feed**, and approve browser access when prompted.
3. On first install, confirm the next run and finish setup. Open **Job sources**, click **Sync now** and check the last-sync message. After that, the extension checks about every three minutes while imports are enabled.

If you are configuring the task yourself, have it update the same Library file each run. Start with this empty feed:

```json
{"format":"job-apply-assistant/v1","batches":[]}
```

Each batch needs a unique `id`, a current ISO 8601 `publishedAt` timestamp with a time zone, and a `jobs` array of up to six entries. Each job needs `company`, `title`, and a verified HTTPS `url`. Include `location` and `requisition` when known. For an explicit invitation to apply by email, use its public source URL and add `"applicationMethod":"email"`. Keep up to 40 batches from the last seven days.

</details>

<details>
<summary><strong>Set up the local bridge for a desktop assistant</strong></summary>

Use this if you want your desktop assistant to send jobs directly to the tracker. The **bridge** is a small program running on your computer. It requires Node.js 22 or later and uses your existing desktop assistant account.

1. Open a terminal in the extracted or cloned project folder containing `package.json`. Run `node --version` to check your version, then run `npm start`. Keep this terminal open.
2. After first setup, under **Job sources → Manage connections**, choose **Claude Desktop** or **Other desktop assistant with local MCP support**. Expand **Local bridge**. Paste the pairing token printed in the terminal, click **Connect local bridge**, and approve local access. Keep the token private.
3. Connect your assistant using **one** of the options below. Run its setup command in a second terminal in the same project folder.

| Desktop assistant | One-time setup |
| --- | --- |
| ChatGPT Desktop with local plugin support | With the Codex CLI installed, run `codex plugin marketplace add "$(pwd)"` on macOS or Linux, or `codex plugin marketplace add (Get-Location).Path` in PowerShell. Restart the desktop app. In **Plugins**, open **job-apply-assistant-local** and install **Job Apply Queue**. Start a new local chat. |
| Claude Desktop | Run `npm run --silent claude-config`. In Claude’s **Settings → Developer**, open `claude_desktop_config.json` and merge the printed `job-apply-queue` entry into `mcpServers`. Quit and reopen Claude. Check that the connector is available. |
| Other desktop assistants with local MCP support | Run `npm run --silent claude-config` and register the printed command and arguments in the client’s local MCP settings. Enable the `queue_jobs` tool. |

4. Paste the tracker’s **Copy setup prompt with résumé text** into the connected desktop chat. When it finds a match, allow the `queue_jobs` tool call if prompted. Click **Sync now** in the tracker and check the added count. A duplicate can legitimately produce zero additions.

If the desktop app cannot find Node, run `node -p "process.execPath"`. For the ChatGPT plugin, use that absolute path as the command in `plugins/job-apply-queue/mcp.json` and refresh the plugin. Claude’s generated config already uses an absolute path.

</details>

<details>
<summary><strong>Schedule a local CLI search with model fallback</strong></summary>

With Node.js 22 or later, run `npm start` from the repository root and keep it running. Open **Job sources → Local CLI · Advanced → Manage local bridge**. Paste the private terminal token, click **Connect local bridge**, then return to the model panel and refresh. Your selected assistant stays the same. Choose a signed-in Codex CLI or Claude Code, a model ID, effort and up to four fallback IDs in priority order. On macOS the bridge also checks for the Codex CLI bundled with ChatGPT if the command is missing. Browser login alone is insufficient.

Review the editable search brief and times before checking **Run daily** and saving. The initial brief uses saved search preferences when a role is present. Later preference edits do not change a saved schedule. The brief goes to the CLI in command arguments. Keep secrets out of it. The extension does not attach your PDF.

- The bridge checks every 30 seconds while awake. Default start windows begin at 12:30 and 18:00 IST and last 15 minutes. Each slot is claimed once, including across restarts. A successful search queues up to three jobs.
- Unsupported effort retries the same model at default effort. Model unavailability tries your backups, then Opus, Sonnet and Haiku for Claude, then the CLI default. Duplicate IDs are skipped. Selecting `auto` first starts with the CLI default. Authentication, quota and invalid results stop the run. Each attempt has a five-minute timeout. Refresh the panel to see the last result and requested model IDs.
- This schedule is off by default and can consume plan limits or paid credits. It runs independently of hosted tasks, browser discovery and import pause. Avoid overlapping schedules. To stop it, uncheck **Run daily** and save before disconnecting. Settings live in `daily-search.json` in the bridge data directory.

</details>

## Update or move the extension

Your profile, résumé, and tracker history live in the browser profile where you installed the extension. To update, replace the files in the **same extension folder**, then click **Reload** on its card on the browser’s extensions page.

To move to another computer or browser profile, use **Backup & export → Export encrypted backup**, then **Restore backup** on the new install with the same passphrase. Reconnect sources and grant permissions there. **Export tracker** is the lighter option for job history and attempts only.

## Development

From the project root, run `npm test` with Node.js 22 or later. The bridge integration test needs permission to open a local loopback socket. Project layout and contributor guidance are in [AGENTS.md](AGENTS.md).
