# Job Apply Assistant · 1.9.0

Schedule a job search with ChatGPT or Claude, review matches in Chrome or Brave, and track applications locally.

**You need** a résumé PDF with selectable text (up to 3 MB) and **Scheduled** in your ChatGPT or Claude account. You can skip the terminal, Node.js, desktop app and API keys.

[First install](#first-install) · [Improvement report](#improvement-report) · [Daily search options](#daily-search-options) · [Why is a job queued?](#why-is-a-job-queued) · [Change settings](#change-settings-without-reinstalling) · [Troubleshooting](#troubleshooting) · [Optional integrations](#optional-integrations)

## First install

### 1. Load the extension

1. Clone this repository or use **Code → Download ZIP** and extract it to a permanent folder.
2. Open `chrome://extensions` or `brave://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the [extension](extension/) folder containing `manifest.json`.

### 2. Set up your search

1. Upload your PDF in the tracker that opens. To reopen it, click the extension icon → **Finish setup**.
2. Optionally expand **Customize your search** to set roles, experience, skills, locations and pay. Type any title or choose **Explore role and skill suggestions**. Review the draft before copying the setup prompt.
3. Select one search method and click **Copy setup prompt with résumé text**. Review the extracted text before sharing it. The PDF stays in your browser.

**Already have a recurring search?** Reuse the existing task and results destination to avoid duplicates.

**ChatGPT conversation** (default) — Paste the prompt into a dedicated [ChatGPT chat](https://chatgpt.com/) and approve the schedule, or use **Scheduled → New task**. Copy the full `chatgpt.com/c/…` address of the results chat.

**ChatGPT Go** supports [scheduled tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) with up to three active tasks. Sign in to ChatGPT in the same browser profile and use the conversation option. Keep the default task model or choose an eligible one if offered. The extension cannot select it. If all slots are occupied, reuse your search or pause an unused task. If ChatGPT cannot schedule both times together, select one daily time and copy the prompt again. This only changes the setup prompt. Local employer-board times stay the same.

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

1. In **Scheduled**, verify the next run. Check the requested times and time zone (default **12:30 PM and 6 PM daily**). Keep the results in one conversation because the tracker follows one chat at a time.
2. Return to the tracker. **Import only** is on by default for new installs. Leave it checked to review jobs before tabs open.
3. Paste the results URL → **Connect conversation**. Keep that tab open in the same browser profile. For Library, use the link or file ID → **Connect scheduled feed**.
4. Grant site access, check **I checked Scheduled…** and click **Finish setup**.

Use **Job sources → Overview → Sync now** to see how many jobs were added and tabs opened.

## Daily search options

Open **Job sources** to manage these independently. Local matching, reminders, form handling, analytics and PDF selection make no model calls. Optional CLI scheduling can consume separate credits.

| Option | Where it runs | Model choice |
| --- | --- | --- |
| **Browser account** (recommended) | ChatGPT or Claude runs your recurring task. The extension checks its results in your signed-in browser profile. | Check the task in **Scheduled**. Choose an eligible model there if available. Claude also offers **New task → Set up manually → Model**. |
| **Browser employer boards** | The extension matches your résumé against the employer boards you select while your browser is running. Pause or resume it separately. | Uses local keyword matching without AI. |
| **Local CLI · Advanced** | Optional scheduling on your computer through the paired bridge. | Preferred model, reasoning effort and fallback order apply only to CLI runs. |

**Prepare one-time search** prepares a one-time prompt from your saved preferences. Copy it into a chat with your résumé or skills summary, choose a model there and send it. The prompt does not include the PDF or extracted résumé text. **Sync now** checks existing results. For an unconnected chat, paste the JSON into **Add jobs**.

**Avoid duplicate searches.** A browser login does not start a task or sign in a CLI. The extension cannot inspect or enforce the hosted model or verify the schedule. Check the provider before enabling a second schedule. Disconnecting an import source does not stop either schedule.

## Job sources

Under **Job sources → Overview → Choose sites**, select LinkedIn or Naukri and grant access. Enable **Open fresh searches automatically** and save to include temporary search tabs. Otherwise, leave your results tabs open. **Search local sources now** runs the local scan. **Sync now** checks assistant results. Both work without new AI calls.

The hosted prompt asks for up to 20 verified jobs per search. It checks employer sites and portals including Hirist, Foundit, Shine and Weekday. It prioritizes the last 72 hours, then seven days, then unseen strong matches through 14 days. Only verified jobs belong in the feed. Chat replies use blocks of at most 12 and Library feeds use batches of at most six.

### Finding your way around Job sources

| Section | What to check |
| --- | --- |
| **Overview** | Run a local search or sync assistant results. The four totals open the latest report, Applications, Review or source issues. Site status reflects the last scan. |
| **Review** | Inspect leads across recent scans. The badge counts leads still waiting for you, so it can differ from the latest scan. |
| **Reports** | Select a run to see posting dates and rejection counts. Filter the breakdown to signed-in sites, issues or sources with matches. |
| **Search settings** | Edit your criteria, choose boards and signed-in sites, or pause local matching. |
| **Connections** | Manage assistant feeds, the one-time prompt, import settings and the optional local CLI. |

### Reading the local report

Local matches come from public employer boards. The extension checks a maximum of six boards at a time. When an employer supplies a publication date, roles over 14 days old are excluded. Undated roles remain eligible. An update timestamp alone does not establish a posting date. A local search adds up to 20 ranked matches to the tracker without automatically opening them.

**Job sites** checks up to five already open results tabs per selected site. With automatic searches enabled, each manual or scheduled local scan also opens up to two temporary background tabs per site in sequence, with both sites running in parallel. Keep the browser running and sign in where needed. The extension leaves existing tabs alone and keeps temporary tabs you activate or pin.

Local job site searches are limited to LinkedIn and Naukri. Both use role and location searches. Save simple comma-separated titles and places under Search settings. The first search uses the primary choices. The second rotates alternate titles and places when available. LinkedIn can use a second results page for a single query. Without a saved role the extension tries known role categories from résumé terms, then falls back to the site's jobs page. Search labels are visible to the site and may appear in browser history. The extension does not save search URLs or send résumé text or contact fields.

Each temporary tab waits briefly for rendered links and scrolls up to twice, reading at most 100 recognized listings. Sign-in redirects, unsupported layouts, slow loads or discarded tabs can limit results. Use **Open jobs** when a site reports an issue, then retry. Turn off automatic searches to scan only the results you open. Deselect a site to stop scanning it. Site permissions can be managed separately in the browser.

**Review only** keeps up to 20 additional leads per scan, including recognized portal cards and relevant relocation roles where undisclosed pay is allowed but the budget is unverified. Check each link and compensation. **Track for manual review** creates a manual record in **Needs review**. Review sorts by first discovery, then posting date, then scan rank. Repeat sightings refresh the seven-day retention window without moving a lead to the top. **Mark applied today** records a manual application without submitting anything. Tracked listings disappear from Review. **Dismiss** remembers the listing locally across scans and search changes, including when a board later verifies it. Separate assistant imports are unaffected. Review leads are local, limited to 100 and retained for up to seven days across scans. Replacing the résumé or changing search preferences clears the review list. Deselecting a site removes only leads from that site.

**Local search report** groups loaded rows by their first outcome, including duplicates, eligibility filters and overflow. Source failures appear separately. A match may already have arrived through another import by the time the scan completes. The report shows how many were actually added. History covers up to 28 scans over seven days. These counts describe what the extension could read. They cannot measure all vacancies posted across a city.

## Searching across professions

The browser uses the active résumé and your own preferences. **Job sources → Search settings** accepts comma-separated titles for any profession. With no title set, the browser matches résumé terms. To focus on a career change, enter the target title explicitly.

- **Explore role and skill suggestions** offers product management, HR management, HR business partnering, talent acquisition, data analysis, product design, digital marketing and customer success. Select a role and add it to the draft. Edit or remove skills that do not apply before saving. Suggestions never count as evidence of a skill.
- Recognized titles include alternatives such as HRBP and Human Resources Business Partner. Local board matching uses title variants for these groups. A search exclusively targeting these groups skips titles outside them. A free-text search keeps broader keyword matching. Backend searches retain their specialist filters.
- **Use saved expected CTC and joining date** appears when both are in the saved profile. It changes only the search draft. The separate relocation minimum stays in place. Save, then update the existing hosted task if needed.
- **Autofill profile → Screening answers → Add a screening question** offers examples and accepts your own exact label. Add the verified answer, review the list and save the profile. Interactive fills can use text and explicitly labelled numeric years of experience. Ambiguous requests need your review. Expand **Java and Spring Boot** for the original dedicated fields. They open automatically for relevant profiles.

## Use the Applications tracker

- **Queue** shows newly discovered jobs first. **Needs review** shows the latest attempts first. **Applied** sorts by application time and includes later hiring stages. Records without an application timestamp use the confirmation time or saved application date when available.
- **All** shows the latest activity. Find **Closed** and **Skipped** under **More**. The tracker remembers your tab, each tab’s sort order and the **Compact** setting. Display sorting leaves automatic match ranking unchanged.
- Click a title to visit the listing. **Open** or **Review** opens the tracked workflow. Use the status badge to change stage, the star to save a role and **⋮** for other actions. Select rows to reveal bulk actions. **Undo** is available for 12 seconds after skipping or archiving unchanged roles.

## Why is a job queued?

In **Applications**, expand a queued role by clicking its fit score or details. The expanded row shows **No attempt recorded** or a clickable attempt count. Click the count to see exactly where the run stopped in **Activity**.

| What you see | What to do |
| --- | --- |
| Outside automatic sync | Local résumé matches and ordinary pasted jobs wait for review. Choose **⋮ → Automate on sync** for a role you want. **Keep in queue** cancels it before it opens. |
| Waiting for a successful sync | Use **Job sources → Overview → Sync now**. Each successful sync opens up to your configured limit of eligible roles in match order. Check **Needs review** and **Activity** afterwards. |
| A source reported a sync error | Check the last sync message in **Job sources**. Reopen the connected conversation or reconnect the source, then use **Sync now**. |
| Imports off, paused or Import only | Resume searches, enable imports or clear **Import only** in **Job sources** as appropriate. This affects all eligible jobs. |
| Already opened or restored | Use **Open** to continue from the toolbar. Using **Open** takes it out of automatic sync. **Visit listing** just opens the saved URL. |
| Apply manually or View invitation | Open the form yourself and sign in if needed, or follow the email invitation. These jobs never start automatically. |

## Find the best matches

- **Job sources → Search settings → Job-search preferences** supports preferred and excluded companies, current-employer exclusion, a cooldown after a recorded rejection, and location priorities. Enter experience as `3 years` or `2–4 years` and target pay as `20+ LPA`. A range uses its upper experience bound or lower salary target. A disclosed salary range must reach the target. Unlisted pay is optional. Relocation requires a qualifying range or a dated, linked estimate when unlisted pay is allowed. Verify the source yourself before relying on an estimate.
- **Applications → Filters → Within filters** hides roles outside your criteria. Board discovery skips them, while imported roles stay available for review and cannot open automatically. Known closing dates block expired matches. Missing dates do not prove a listing is open.
- Expand the fit score to see its breakdown. The weights default to 35 for résumé skills, 20 for title, 15 each for experience and pay, 10 for location and 5 for freshness. Change them in preferences, keeping the total at 100. Scores use available data only. A 100 with limited data may reflect a title alone. Location tier and preferred employer take priority over score.
- **Job sources → Search settings → Choose employer boards** accepts one line per employer. Use a provider, public board ID and label separated by spaces. The default list contains 120 Greenhouse boards. You can save up to 160 boards. Add `lever`, `ashby` or `smartrecruiters` with the board ID from the employer’s careers page. Save and grant the selected API origins. Only public listings are read. The extension omits browser credentials and sends no résumé, skills or profile. SmartRecruiters reads the first 100 results. Inaccessible boards count as unavailable.
- **Applications** supports search, sort, saved roles and bulk actions. Archive moves eligible roles to Closed. Bulk skip and archive leave completed, active and uncertain applications alone. Open next cycles through filtered queue and review results.
- **Autofill profile → Saved résumé versions** lets you save up to four named copies in addition to the active PDF. Save your current version before replacing it. A job can suggest a better skill match. Switching is always your choice and changes the profile used for future approvals. The tracker shows the last attached filename when available.
- **Screening answers** accepts entries such as `What motivates you? = Your own answer`. Custom free text and switching reasons require a user-started fill and exact question labels. They cannot authorize an automated submission. Review them on the form.
- **Permissions** controls 1–3 tabs per sync, optional local hours including overnight windows, a daily cap on automatic attempts, and optional desktop alerts. The cap counts scheduled openings even if an application stops before submission. A zero cap means unlimited. Manual actions remain available. Notifications cover failed runs, due reminders and matches scoring at least 80 on at least 50 available points.
- **Overview** shows current activity and reminders. Save a local date, time and private notes in a job’s details. Use the status menu for recruiter contact, assessments, interviews, offers, acceptance and rejection. **Analytics** uses applied dates and recorded milestones. Mark Applied when you submit manually.
- **Optional writing help** prepares interview, recruiter, screening, résumé and cover letter prompts. The button only copies text. It excludes saved answers, notes and PDFs.

## Improvement report

Use **Analytics → Download improvement report** once to preview and download `improvement-report.txt`. It combines 20 days of local diagnostics with aggregate tracker outcomes for roles discovered during the window. Share this single file with your coding assistant. Generate it before the earliest events expire if you want the full first window.

- **Search and review** counts local matches, exclusions, unavailable sources, imports and filter use. After you skip one or more jobs, choose an optional reason beside **Undo**. It applies to all jobs skipped in that action. Undo removes the reason for restored jobs.
- **Forms** counts initially blank fields by category and control type during an extension fill. The first trusted change on a watched field counts as an edit or manual entry. An edit can be intentional. Other controls, including newly rendered fields, count first changes under **changed** and further changes under **revised**. Invalid field events can come from browser validation checks.
- **User actions** includes recognized Apply, Next, Back, Review, Upload, Submit, Save, Edit, Add, Remove and Cancel clicks, other form buttons, file drops and résumé or other file selections. A selection does not prove upload success. A Submit click may also appear in the attempt history. These counts never confirm submission.
- **Application tracking access** in Analytics shows browser permissions. **Tracker** covers Apply manually, Open and Review. **Daily run** covers automatically opened tabs. **Job site** covers direct visits to supported job pages on LinkedIn, Naukri, Workday, Keka, Greenhouse, Lever, Ashby and SmartRecruiters. **Fill** covers explicit fills without an existing observer.
- Grant site access when opening a role or use **Allow supported job sites** for direct visits. For unattended access to other employers, **Allow HTTPS redirects and new tabs** grants broad HTTPS access and optional navigation access for links that hide the opening tab. This does not turn on autofill, uploads or submission. Pause suspends action counting. Revoke permissions through browser extension settings.
- Tracking follows same-tab redirects and browser-linked new tabs, including multiple hops. Actions on unfamiliar redirected sites require a recognized application form. The report groups these by starting site category, entry method, same tab or new tab, and destination category. Temporary tab associations expire after 30 minutes of inactivity or tab closure. They never transfer approval, autofill, tracker status or submission authority. Embedded forms, unlinked tabs, custom widgets and pages without permission may be missed. Sites without a recognized portal are grouped under **Other**.
- **Applications** groups attempts, stops and recognized confirmations by site and extension version. The report ranks recurring issues by event count. Compare sample sizes before drawing conclusions. Repeated scans or attempts can count the same job more than once.

Diagnostics start when you load this version. They store timestamps, versions, fixed categories and counts locally in IndexedDB. They exclude typed answers, labels, queries, listing URLs, job titles, employer names, résumés and page text. They never change ranking or submit applications. No data is sent to an AI service by this feature.

The rolling cutoff applies to both counts and events. Cleanup runs on startup, during periodic application checks and when generating a report. **Clear diagnostics** resets this data immediately. Tracker history, the separate seven-day local search reports and downloaded files stay independent. Diagnostics are excluded from tracker backups.

## Review an application

Save your résumé and answers under **Autofill profile**. Optional answers include current and expected annual CTC in LPA, notice period in days, experience in years, preferred location and portfolio URL.

| Goal | What to choose |
| --- | --- |
| Fill a form yourself | Click **Open** on the role, then the extension icon → **Fill saved answers** or **Fill and attach saved PDF**. |
| Prepare forms automatically | Allow autofill for a queued listing’s site in its details, or use the optional global switch under **Permissions**. Automatic PDF attachment and data-processing consent have separate controls. Some sites upload files immediately. |
| Authorize a supported submission | In the extension popup, choose **Review submission approval**. Check the role before clicking **Authorize and run**. You can remember the employer for that exact site, profile and résumé. Changes require new approval. Revoke with **Clear employer approvals**. |
| Continue through several steps | Choose **Fill, continue & submit…** and confirm the employer, role and optional PDF. Each role needs its own approval. |

**Check Activity before retrying.** A tab opened by automatic sync counts as an attempt, even if it stops at employer approval. Only a recognized receipt automatically marks a job **Applied**. You can record the outcome manually.

<details>
<summary><strong>Where automation stops and how to diagnose a failure</strong></summary>

The extension checks the URL, profile and PDF throughout each run. It verifies answers before clicking a single Next, Continue or Review button and handles up to ten steps including Submit. Employers may save earlier steps. Submission requires verified name and email, plus the PDF if requested.

Handle logins, CAPTCHA, screening questions and agreements yourself. Changed or repeated steps, unsupported controls, embedded forms and unrecognized redirects may require manual completion.

In **Activity → Review application runs**, select the latest run, an earlier run or all runs. Each scheduled sync groups the jobs it opened. Attempts without a batch ID appear individually. The report updates as confirmations arrive and counts each reason for stopping.

Keep the detailed run history local. Share the combined file from **Analytics → Download improvement report** with your coding assistant. Ask it to identify recurring failures, add a synthetic regression test and preserve employer approvals and manual screening decisions. Reload the extension after a fix and compare the next run. If submission is uncertain, check the employer receipt before retrying.

</details>

## Reopen a closed tab

Click **Visit listing** beside the job or in its expanded **Application activity** entry. It opens the saved URL in a new tab. If the job has left **Queue**, look under **Needs review** or **All**. For an entry containing only a requisition ID, choose **Add missing listing link** and save the employer’s HTTPS URL once.

## Other ways to add jobs

Use **Add jobs → Add one job** for an individual listing. For a regular chat, save your criteria under **Job sources → Search settings → Job-search preferences**, then paste **Copy job-search prompt** into the assistant. Paste its JSON reply into **Add jobs** and click **Import jobs**. Matching requisitions retain their existing status and sync selection.

## Change settings without reinstalling

| To change | Open in the tracker |
| --- | --- |
| Résumé or saved form answers | **Autofill profile** → **Replace résumé PDF** or edit answers and click **Save profile**. Replacing the PDF opens search preferences for review. |
| Roles, skills, locations or compensation | **Job sources → Search settings** → **Save search preferences**. Check any detected skill changes. For last-priority cities, enter both the cities and their minimum annual budget. |
| Assistant or feed | **Job sources → Connections → Manage connections** → choose a search method, follow its steps and click **Save connection settings**. Switching methods keeps existing connections. Select a previous method to disconnect its source explicitly. |
| Existing assistant schedule | After saving preferences, use **Copy update for existing task** or **Copy updated browser-chat search**. Paste into the existing task or conversation. Confirm the change there before marking it confirmed in the tracker. The copied update includes extracted résumé text when available. |
| CLI model, fallback order or times | **Job sources → Connections → Local CLI · Advanced** → edit and **Save local schedule**. This is independent of assistant schedules. |

Under **Job sources → Connections → Manage connections** you can also select **Signed-in browser chat (any assistant)** for on-demand prompts or manual JSON imports, **Browser employer boards** for local matching, or a desktop connector for the optional bridge. Changing a method does not pause an existing task. Connecting a different conversation replaces the single tracked conversation URL.

## What runs after setup?

- **Résumé search** runs after setup, after replacing the PDF and at **12:30 PM and 6 PM** local time while the browser runs. It adds up to 20 new matches per run for manual review. You can pause it separately.
- **Assistant imports** check enabled sources every 3–12 minutes while the browser is running. The shorter interval applies near local search slots and when the bridge is paired. Repeated batches still update source health without merging unchanged results. Select **Import only** before connecting if you want every listing to wait for manual review. Otherwise, a sync can open up to three application tabs. A desktop bridge must be running for desktop imports.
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

Under **Job sources → Overview → Assistant imports**, each connection shows the timestamp of its latest valid shortlist and the last successful check. An empty shortlist counts as a result. A repeat check of the same batch leaves the result time unchanged. Results older than 24 hours and checks overdue by 15 minutes trigger warnings. Under **Imports**, the last new import time changes only when a sync adds jobs.

For a scheduled conversation, optionally enable **Reopen a missing results tab in the background**. If unavailable, confirm the current conversation and next run under **Manage connections** first. Reopening is limited to once between the 12:30 PM and 6 PM local search times and once overnight. It stops when imports are paused and resets when you change the conversation. It cannot sign in for you or find a new conversation.

Click **Job sources → Overview → Sync now** and check the status. An empty shortlist or a batch of duplicates can give zero additions. Keep the exact connected conversation open. If each run creates a different conversation, connect the new results page or paste its formatted JSON under **Add jobs**.

</details>

## Optional integrations

Skip this section for a scheduled conversation. Only desktop connectors and local CLI scheduling need the bridge.

<details>
<summary><strong>Connect an existing ChatGPT scheduled search</strong></summary>

Use this if your ChatGPT task already writes job listings to a private JSON file in your Library. The extension reads that file while your browser is running.

1. Sign in to the ChatGPT account that owns the file in the browser where you installed the extension.
2. In the tracker, open **ChatGPT scheduled search** in the setup panel or under **Job sources → Connections → Manage connections**. Paste the file’s Library link or file ID, click **Connect scheduled feed**, and approve browser access when prompted.
3. On first install, confirm the next run and finish setup. Open **Job sources**, click **Sync now** and check the last-sync message. After that, the extension checks every 3–12 minutes while imports are enabled.

If you are configuring the task yourself, have it update the same Library file each run. Start with this empty feed:

```json
{"format":"job-apply-assistant/v1","batches":[]}
```

Optional public metadata includes numeric `experienceMin` and `experienceMax` in years, `salaryMinLpa` and `salaryMaxLpa` in annual INR lakhs, `salaryType` (disclosed, unlisted or inferred), `budgetUrl` and `budgetDate` for estimates, `requiredSkills` and `preferredSkills` as arrays, `workMode`, `postedDate` and `expiresOn`. Use YYYY-MM-DD dates. Never put applicant information in a feed.

Each batch needs a unique `id`, a current ISO 8601 `publishedAt` timestamp with a time zone, and a `jobs` array of up to six entries. Each job needs `company`, `title`, and a verified HTTPS `url`. Include `location` and `requisition` when known. For an explicit invitation to apply by email, use its public source URL and add `"applicationMethod":"email"`. Keep up to 40 batches from the last seven days.

</details>

<details>
<summary><strong>Set up the local bridge for a desktop assistant</strong></summary>

Use this if you want your desktop assistant to send jobs directly to the tracker. The **bridge** is a small program running on your computer. It requires Node.js 22 or later and uses your existing desktop assistant account.

1. Open a terminal in the extracted or cloned project folder containing `package.json`. Run `node --version` to check your version, then run `npm start`. Keep this terminal open.
2. After first setup, under **Job sources → Connections → Manage connections**, choose **Claude Desktop** or **Other desktop assistant with local MCP support**. Expand **Local bridge**. Paste the pairing token printed in the terminal, click **Connect local bridge**, and approve local access. Keep the token private.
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

With Node.js 22 or later, run `npm start` from the repository root and keep it running. Open **Job sources → Connections → Local CLI · Advanced → Manage local bridge**. Paste the private terminal token, click **Connect local bridge**, then return to the model panel and refresh. Your selected assistant stays the same. Choose a signed-in Codex CLI or Claude Code, a model ID, effort and up to four fallback IDs in priority order. On macOS the bridge also checks for the Codex CLI bundled with ChatGPT if the command is missing. Browser login alone is insufficient.

Review the editable search brief and times before checking **Run daily** and saving. The initial brief uses saved search preferences when a role is present. Later preference edits do not change a saved schedule. The brief goes to the CLI in command arguments. Keep secrets out of it. The extension does not attach your PDF.

- The bridge checks every 30 seconds while awake. Default windows begin at 12:30 and 18:00 in the configured zone and last 15 minutes. New settings start with browser time. Existing schedules without a zone retain Asia/Kolkata. Each slot is claimed once, including across restarts. A successful search can queue up to 20 jobs from one response in groups of at most three. Restart the bridge if already running to pick up code changes.
- Unsupported effort retries the same model at default effort. Model unavailability tries your backups, then Opus, Sonnet and Haiku for Claude, then the CLI default. Duplicate IDs are skipped. Selecting `auto` first starts with the CLI default. Authentication, quota and invalid results stop the run. Each attempt has a five-minute timeout. Refresh the panel to see the last result and requested model IDs.
- This schedule is off by default and can consume plan limits or paid credits. It runs independently of hosted tasks, browser discovery and import pause. Avoid overlapping schedules. To stop it, uncheck **Run daily** and save before disconnecting. Settings live in `daily-search.json` in the bridge data directory.

</details>

## Update or move the extension

Your profile, résumé, and tracker history live in the browser profile where you installed the extension. To update, replace the files in the **same extension folder**, then click **Reload** on its card on the browser’s extensions page.

To move to another computer or browser profile, use **Backup & export → Export encrypted backup**, then **Restore backup** on the new install with the same passphrase. Reconnect sources and grant permissions there. Encrypted backups include profile answers, versions, search preferences, private notes and job history. Existing saved preferences win on restore. Pairing, site permissions, employer approvals and active schedules stay out of backups. **Export tracker** is a plaintext history export that omits private notes, attached filenames, profile and PDFs.

## Development

From the project root, run `npm test` with Node.js 22 or later. The bridge integration test needs permission to open a local loopback socket. Project layout and contributor guidance are in [AGENTS.md](AGENTS.md).

CI also runs a disposable Chromium check in [bridge/browser-smoke.mjs](bridge/browser-smoke.mjs). Playwright is installed only for that CI job. No browser-test dependencies are required for regular use or the Node suite.
