# Job Apply Assistant

Schedule a recurring job search with ChatGPT or Claude, review matches in Chrome or Brave, and track applications locally.

## First install in Chrome or Brave

**Required:** a résumé PDF and a ChatGPT or Claude account with recurring tasks enabled. Check for **Scheduled** in your account before starting. Browser matching supplements the assistant. The local CLI, Node.js, desktop bridge and API keys are optional.

1. Clone this repository or choose **Code → Download ZIP** on GitHub. Extract the ZIP into a permanent folder.
2. Open `chrome://extensions` or `brave://extensions`. Enable **Developer mode**, click **Load unpacked** and select the [extension](extension/) folder containing `manifest.json`.
3. The tracker opens automatically. Reopen it from the extension icon → **Finish setup** if needed. Upload a **selectable-text PDF up to 3 MB**. Expand **Customize your search (optional)** to set roles, experience, skills, locations and pay before copying the prompt.
4. Choose one method below. Click **Copy setup prompt with résumé text**, open the provider and review the text before sending it. Your PDF stays in the browser. Pasting the prompt shares the extracted text. If you already have an active search, reuse it and its results destination to avoid duplicates.
5. Approve the recurring task in the provider account. The prompt requests **12:30 PM and 6 PM daily** in the displayed time zone. If only one daily time is supported, create a separate daily run for each time. Check the next run in **Scheduled**.
6. Return to the tracker. Select **Import only** before connecting if you want to review matches before tabs open. Connect the results as shown below and approve the requested site access. Keep the connected conversation open in the same browser profile.
7. Check **I checked Scheduled…** and click **Finish setup**. The extension checks your saved résumé, source and site access. You verify the active schedule yourself. A one-time reply, local search or CLI pairing alone cannot complete setup.

| Search method | Create or reuse the task | Connect results |
| --- | --- | --- |
| ChatGPT · scheduled conversation | Paste the prompt in a dedicated [ChatGPT](https://chatgpt.com/) chat. Approve the schedule. You can also use **Scheduled → New task**. [ChatGPT instructions](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) | Open the results conversation, copy its full `chatgpt.com/c/…` address and click **Connect conversation** in the tracker. |
| Claude · scheduled task | Open [Claude Scheduled](https://claude.ai/scheduled-task) → **New task → Create with Claude** or use a new conversation. Paste the prompt, review and click **Schedule**. [Claude instructions](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork) | Open the results conversation or individual task and connect that full Claude URL. The general Scheduled list cannot receive imports. |
| ChatGPT · scheduled Library feed | Choose this if your task can maintain a private Library JSON file. Paste the feed prompt into ChatGPT and confirm both the task and file were created. | Paste the private Library link or file ID, then click **Connect scheduled feed**. The tracker checks the file before saving. No conversation tab needs to stay open. |

### If you get stuck

- **No Scheduled option:** check the provider instructions above, account and workspace settings, or use the other provider. If only Library file updates are unavailable, use ChatGPT scheduled conversation.
- **Finish setup unavailable:** follow the message above the button. Connect the provider you selected, check the next run and confirm again after changing sources. Use the actual results page in the same browser profile. A homepage or shared link will not work.
- **No matches yet:** under **Job sources**, click **Sync now** and check the status. An empty shortlist can be valid. For conversation imports, keep the exact connected tab open. If each run creates a different conversation, connect the new results page or paste its formatted JSON under **Add jobs**.
- **Already set up:** existing completed profiles keep their saved settings. A new browser profile needs its own setup. Reuse the same active schedule before restoring a backup.

## Change settings without reinstalling

| To change | Open in the tracker |
| --- | --- |
| Résumé or saved form answers | **Autofill profile** → **Replace résumé PDF** or edit answers and click **Save profile**. Replacing the PDF opens search preferences for review. |
| Roles, skills, locations or compensation | **Job sources → Edit search preferences** → **Save search preferences**. Check any detected skill changes. For last-priority cities, enter both the cities and their minimum annual budget. |
| Assistant or feed | **Job sources → Manage connections** → choose a search method, follow its steps and click **Save connection settings**. Switching methods keeps existing connections. Select a previous method to disconnect its source explicitly. |
| Existing assistant schedule | After saving preferences, use **Copy update for existing task** or **Copy updated browser-chat search**. Paste into the existing task or conversation. Confirm the change there before marking it confirmed in the tracker. The copied update includes extracted résumé text when available. |
| CLI model, fallback order or times | **Job sources → Advanced · Daily search model** → edit and **Save local schedule**. This is independent of assistant schedules. |

## Additional sources after setup

Under **Job sources → Manage connections** you can also select **Signed-in browser chat (any assistant)** for on-demand prompts or manual JSON imports, **Browser employer boards** for local matching, or a desktop connector for the optional bridge. These choices remain available after first setup. Changing a method does not pause an existing task. Connecting a different conversation replaces the single tracked conversation URL.

### Daily search model (optional local bridge)

Only this optional CLI schedule and the desktop connector require the bridge. With Node.js 22 or later, run `npm start` from the repository root and keep it running. Open **Job sources → Advanced · Daily search model → Manage local bridge**. Paste the private terminal token, click **Connect local bridge**, then return to the model panel and refresh. Your selected assistant stays the same. Choose a signed-in Codex CLI or Claude Code, a model ID, effort and up to four fallback IDs in priority order. On macOS the bridge also checks for the Codex CLI bundled with ChatGPT if the command is missing. Browser login alone is insufficient.

Review the editable search brief and times before checking **Run daily** and saving. The initial brief uses saved search preferences when a role is present. Later preference edits do not change a saved schedule. The brief goes to the CLI in command arguments. Keep secrets out of it. The extension does not attach your PDF.

- The bridge checks every 30 seconds while awake. Default start windows begin at 12:30 and 18:00 IST and last 15 minutes. Each slot is claimed once, including across restarts. A successful search queues up to three jobs.
- Unsupported effort retries the same model at default effort. Model unavailability tries your backups, then Opus, Sonnet and Haiku for Claude, then the CLI default. Duplicate IDs are skipped. Selecting `auto` first starts with the CLI default. Authentication, quota and invalid results stop the run. Each attempt has a five-minute timeout. Refresh the panel to see the last result and requested model IDs.
- This schedule is off by default and can consume plan limits or paid credits. It runs independently of hosted tasks, browser discovery and import pause. Avoid overlapping schedules. To stop it, uncheck **Run daily** and save before disconnecting. Settings live in `daily-search.json` in the bridge data directory.

## What runs after setup?

- **Résumé search** runs after upload, then at **12:30 PM and 6:00 PM in your computer’s local time** while the browser is running. It matches English résumé terms against job titles at Cloudflare, Elastic, GitLab, MongoDB, Razorpay, and Stripe, adding up to twelve new listings per run. Saved location preferences set the order. Java backend searches also rank descriptions for JVM stack matches and filter unrelated titles. Include wording such as `target 4+ years` in the experience field to exclude higher stated minimums.
- **Assistant imports** check enabled sources about every three minutes while the browser is running. Select **Import only** before connecting if you want every listing to wait for manual review. Otherwise, a sync can open up to three application tabs. A desktop bridge must be running for desktop imports.
- **Pause searches and imports** in the popup or tracker stops local discovery and feed imports. **Resume searches and imports** uses the saved settings. To pause a scheduled task running in your assistant account, use that assistant’s task controls.

The prompt asks the assistant to check LinkedIn Jobs, Naukri, Workday and other job boards. A verified opening with a sign-in step can be queued with `"applicationMethod":"manual"`. Choose **Apply manually**, sign in and open the actual form. The toolbar can fill these listings on request. Scheduled imports never start applications for manual listings. Use **Job sources → Job-search preferences** to copy an update for the assistant that owns your schedule.

## Reopen a closed tab

Click **Visit listing** beside the job or in its expanded **Application activity** entry. It opens the saved URL in a new tab. If the job has left **Queue**, look under **Needs review** or **All**. For an older entry containing only a requisition ID, choose **Add missing listing link** and save the employer’s HTTPS URL once.

## Other ways to add jobs

Use **Add jobs → Add one job** for an individual listing. For a regular chat, save your criteria under **Job sources → Job-search preferences**, then paste **Copy job-search prompt** into the assistant. Paste its JSON reply into **Add jobs** and click **Import jobs**. Matching requisitions retain their existing status.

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

## Tracker navigation

Use **Applications** to open a role or update its status, **Activity** for attempt history and **Add jobs** for single listings or pasted batches. **Autofill profile** holds the saved résumé and answers. **Job sources** manages connections and search preferences. Use **Permissions** for automation controls and **Backup & export** to move your data.

## Review an application

- **Fill a form.** Save your details under **Autofill profile** and add or replace your résumé PDF there after setup. Optional answers include current and expected annual CTC in LPA, notice period in days, total work experience in years, preferred work location, and a portfolio URL. On a queued application page, open the extension and choose **Fill saved answers** or **Fill and attach saved PDF**. For email applications, choose **View invitation** in the tracker to find the recipient.
- **Continue through several steps.** On a tracked application, choose **Fill, continue & submit…** and confirm the employer and role. Check the PDF option if you want to upload it. This approval is for one application. The extension looks for a single Next, Continue or Review button and verifies answers again before clicking. It handles up to ten steps, including the final Submit. Earlier steps may save information with the employer.
- **When it pauses.** The extension checks the job URL, profile and PDF throughout the run. It pauses for changed or repeated steps, unsupported controls, unanswered questions, agreements and verification. Final submission requires a verified name and email, plus the saved PDF if requested. For custom widgets, embedded forms or redirects that cannot be matched to a job, finish manually. Check **Activity** before retrying.
- **Choose what happens automatically.** Queued autofill, résumé attachment, and data-processing consent each have their own control. **Review submission approval** lets you authorize a submission and optionally remember that employer on that site. Use **Clear employer approvals** to revoke saved approvals.
- **Check the outcome.** Open **Activity** to see what happened. Complete login, CAPTCHA, or unanswered screening questions on the employer’s site. A recognized employer receipt marks a job **Applied**. You can also record the outcome manually.

### Improve a failed application step

In **Activity → Review application runs**, select the latest run, an earlier run, or all runs. Each scheduled sync groups the applications it opened. Manual attempts and older attempts appear individually. The report updates as confirmations arrive and counts how many attempts encountered each stop reason.

Choose **Copy diagnostic report** and paste it into your coding assistant with this request: “Identify the repeated technical failure, add a synthetic regression test, and fix it while preserving employer approvals and manual screening decisions.” Reload the extension after a fix and compare the next run. For an uncertain submission, check the employer receipt before retrying.

## Update or move the extension

Your profile, résumé, and tracker history live in the browser profile where you installed the extension. To update, replace the files in the **same extension folder**, then click **Reload** on its card on the browser’s extensions page.

To move to another computer or browser profile, use **Backup & export → Export encrypted backup**, then **Restore backup** on the new install with the same passphrase. Reconnect sources and grant permissions there. **Export tracker** is the lighter option for job history and attempts only.

## Development

From the project root, run `npm test` with Node.js 22 or later. The bridge integration test needs permission to open a local loopback socket. Project layout and contributor guidance are in [AGENTS.md](AGENTS.md).
