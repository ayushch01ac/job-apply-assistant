# Job Apply Assistant

Find jobs from your résumé, keep the original listings in one queue, and track your applications in Chrome or Brave. The extension can search public employer boards on your computer and import shortlists from your existing assistant account.

## One-time setup

1. Clone this repository, or choose **Code → Download ZIP** on GitHub and extract it into a folder you plan to keep.
2. Open `chrome://extensions` or `brave://extensions`, enable **Developer mode**, and click **Load unpacked**. Select the [extension](extension/) folder containing `manifest.json`.
3. The tracker opens on first install. Under **Set up your job search**, choose your assistant and upload a **selectable-text PDF up to 3 MB**. The PDF stays in this browser profile.
4. Follow the row for your search method below, then click **Finish setup**. On later visits the tracker opens directly to your applications. Update your PDF under **Autofill profile** or change your assistant under **Job sources → Manage connections**.

| Search method | What to do once |
| --- | --- |
| Signed-in browser chat (ChatGPT, Claude or another assistant) | Open a dedicated job-search chat in the same browser profile. Paste **Copy setup prompt with résumé text** into the chat. Copy the conversation address back into the tracker and click **Connect conversation** to import its formatted replies. |
| ChatGPT scheduled search with Library feed | Choose **Copy setup prompt with résumé text** and paste it into your signed-in ChatGPT account with tasks and Library access. Confirm the recurring task, paste the private feed link it returns into the tracker, and click **Connect scheduled feed**. |
| Claude Desktop or another desktop assistant with local MCP support | Start and pair the local bridge, then register the queue tool using the desktop instructions below. Paste **Copy setup prompt with résumé text** into the connected assistant. Recurring runs depend on the client’s scheduling support. |
| Browser search only | Uploading the résumé starts local matching. Choose **Finish setup** to save this choice. This path needs only the browser. |

**Check your setup.** The local search status shows the new match count and any unavailable boards. For a connected feed or bridge, click **Sync now** and check the last-sync message. Matches appear under **Queue** or **Needs review**.

### Using a signed-in browser without a desktop app

For automatic imports, keep the connected conversation open. The extension checks that exact page about every three minutes for JSON job shortlists produced with its prompt. Choose **Sync now** to check immediately. Enable **Import only** before connecting if you want to review every job in the queue first.

The assistant runs the search when you send the prompt. If the account supports recurring searches, the prompt asks it to schedule two daily runs. Check the assistant’s confirmation. If a run delivers its result to a different conversation, connect that conversation or paste the JSON under **Add jobs**. For an on-demand account, ask for the next shortlist in the same conversation. The extension’s scheduled employer-board search also runs while the browser is running.

You can finish browser-chat setup with just the résumé and paste replies manually. To change the connected tab later, use **Job sources → Manage connections**. Use **Disconnect conversation** to stop reading it.

## What runs after setup?

- **Résumé search** runs after upload, then at **12:30 PM and 6:00 PM in your computer’s local time** while the browser is running. It matches English résumé terms against job titles at Cloudflare, Elastic, GitLab, MongoDB, Razorpay, and Stripe, adding up to twelve new listings per run. Saved location preferences set the order. Java backend searches also rank descriptions for JVM stack matches and filter unrelated titles. Include wording such as `target 4+ years` in the experience field to exclude higher stated minimums.
- **Assistant imports** check enabled sources about every three minutes while the browser is running. Select **Import only** before connecting if you want every listing to wait for manual review. Otherwise, a sync can open up to three application tabs. A desktop bridge must be running for desktop imports.
- **Pause searches and imports** in the popup or tracker stops local discovery and feed imports. **Resume searches and imports** uses the saved settings. To pause a scheduled task running in your assistant account, use that assistant’s task controls.

Assistant searches include LinkedIn Jobs, Naukri, Workday and other job boards. A verified opening with a sign-in step can be queued with `"applicationMethod":"manual"`. Choose **Apply manually**, sign in and open the actual form. The toolbar can fill these listings on request. Scheduled imports never start applications for manual listings. Use **Job sources → Job-search preferences** to copy an update for the assistant that owns your schedule.

## Reopen a closed tab

Click **Visit listing** beside the job or in its expanded **Application activity** entry. It opens the saved URL in a new tab. If the job has left **Queue**, look under **Needs review** or **All**. For an older entry containing only a requisition ID, choose **Add missing listing link** and save the employer’s HTTPS URL once.

## Other ways to add jobs

Use **Add jobs → Add one job** for an individual listing. For a regular chat, save your criteria under **Job sources → Job-search preferences**, then paste **Copy job-search prompt** into the assistant. Paste its JSON reply into **Add jobs** and click **Import jobs**. Matching requisitions retain their existing status.

<details>
<summary><strong>Connect an existing ChatGPT scheduled search</strong></summary>

Use this if your ChatGPT task already writes job listings to a private JSON file in your Library. The extension reads that file while your browser is running.

1. Sign in to the ChatGPT account that owns the file in the browser where you installed the extension.
2. In the tracker, open **ChatGPT scheduled search** in the setup panel or under **Job sources → Manage connections**. Paste the file’s Library link or file ID, click **Connect scheduled feed**, and approve browser access when prompted.
3. Click **Sync now** and check the last-sync message. After that, the extension checks about every three minutes while imports are enabled.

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
2. In the tracker, expand **ChatGPT Desktop or Claude Desktop** in the setup panel or under **Job sources → Manage connections**. Paste the pairing token printed in the terminal, click **Connect local bridge**, and approve local access. Keep the token private.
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

After setup, replace the PDF under **Autofill profile** or choose **Review and update job search** to edit preferences directly. Review detected skill changes, preferred roles and skills, joining availability, ordered locations, and optional last-priority cities with a minimum annual budget. Save the profile for browser discovery. For a hosted search, copy the update into the existing assistant task and mark it confirmed after the assistant verifies the edit. Copying shares the locally extracted résumé text when available.

Browser discovery ranks title matches within each location tier. Separate places with commas. It recognizes city aliases, Delhi NCR and Remote India. It admits budget-dependent relocation matches only with recognizable annual pay in the public board description. The hosted search can also research comparable employer pay and cite evidence for unlisted roles.
