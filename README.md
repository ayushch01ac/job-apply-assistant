# Job Apply Assistant

Keep a queue of jobs in Chrome or Brave, fill application forms with saved answers, and track which employers have received your application. To get started, all you need is a desktop browser and a job link. ChatGPT, Claude, and the local bridge are optional.

## Install and add your first job

1. On this GitHub page, choose **Code → Download ZIP**. Extract the ZIP into a folder you plan to keep. If you already cloned the repository, use that copy.
2. Open a new tab. Enter `chrome://extensions` in Chrome or `brave://extensions` in Brave.
3. Turn on **Developer mode**, click **Load unpacked**, and select the [extension](extension/) folder inside the extracted project. You can identify the right folder by the `manifest.json` file directly inside it.
4. Click the browser’s **Extensions** toolbar button, choose **Job Apply Assistant**, then **Open application tracker**.
5. In **Add a batch → Add one job**, enter a company, role, and HTTPS application link. Click **Add job**.

**Check your setup:** The role should appear under **Queue**. Click **Open** beside it to visit the listing. You can keep using the tracker this way without installing Node.js or connecting an account.

## Get jobs from an assistant

The simplest option works in a regular chat. In the tracker, save your criteria under **Job sources → Job-search preferences**, then click **Copy job-search prompt**. Paste it into your assistant and ask for JSON. Copy the returned JSON into **Add a batch** and click **Import jobs**. Importing the same requisition again preserves its existing status.

For automatic imports, choose a connection below. First select **Import only** under **Job sources** if you want jobs to wait in the queue until you open them. Otherwise, sync can open up to three queued application tabs at a time.

<details>
<summary><strong>Connect an existing ChatGPT scheduled search</strong></summary>

Use this if your ChatGPT task already writes job listings to a private JSON file in your Library. The extension reads that file while your browser is running.

1. Sign in to the ChatGPT account that owns the file in the browser where you installed the extension.
2. In the tracker, open **Job sources → ChatGPT scheduled search**. Paste the file’s Library link or file ID, click **Connect scheduled feed**, and approve browser access when prompted.
3. Click **Sync now** and check the last-sync message. After that, the extension checks about every three minutes while imports are enabled.

If you are configuring the task yourself, have it update the same Library file each run. Start with this empty feed:

```json
{"format":"job-apply-assistant/v1","batches":[]}
```

Each batch needs a unique `id`, a current ISO 8601 `publishedAt` timestamp with a time zone, and a `jobs` array of up to six entries. Each job needs `company`, `title`, and a verified HTTPS `url`. Include `location` and `requisition` when known. For an explicit invitation to apply by email, use its public source URL and add `"applicationMethod":"email"`. Keep up to 40 batches from the last seven days.

</details>

<details>
<summary><strong>Connect ChatGPT Desktop or Claude Desktop</strong></summary>

Use this if you want your desktop assistant to send jobs directly to the tracker. The **bridge** is a small program running on your computer. It requires Node.js 22 or later and uses your existing desktop assistant account.

1. Open a terminal in the extracted or cloned project folder containing `package.json`. Run `node --version` to check your version, then run `npm start`. Keep this terminal open.
2. In the tracker, expand **Job sources → ChatGPT Desktop or Claude Desktop**. Paste the pairing token printed in the terminal, click **Connect local bridge**, and approve local access. Keep the token private.
3. Connect your assistant using **one** of the options below. Run its setup command in a second terminal in the same project folder.

| Desktop assistant | One-time setup |
| --- | --- |
| ChatGPT Desktop with local plugin support | With the Codex CLI installed, run `codex plugin marketplace add "$(pwd)"` on macOS or Linux, or `codex plugin marketplace add (Get-Location).Path` in PowerShell. Restart the desktop app. In **Plugins**, open **job-apply-assistant-local** and install **Job Apply Queue**. Start a new local chat. |
| Claude Desktop | Run `npm run --silent claude-config`. In Claude’s **Settings → Developer**, open `claude_desktop_config.json` and merge the printed `job-apply-queue` entry into `mcpServers`. Quit and reopen Claude. Check that the connector is available. |

4. Paste the tracker’s **Copy job-search prompt** into the connected desktop chat. When it finds a match, allow the `queue_jobs` tool call if prompted. Click **Sync now** in the tracker and check the added count. A duplicate can legitimately produce zero additions.

If the desktop app cannot find Node, run `node -p "process.execPath"`. For the ChatGPT plugin, use that absolute path as the command in `plugins/job-apply-queue/mcp.json` and refresh the plugin. Claude’s generated config already uses an absolute path.

</details>

## Review an application

- **Fill a form.** Save your details under **Autofill profile** and optionally add a résumé PDF. On a queued application page, open the extension and choose **Fill saved answers** or **Fill and attach saved PDF**. For email applications, choose **View invitation** in the tracker to find the recipient.
- **Choose what happens automatically.** Queued autofill, résumé attachment, and data-processing consent each have their own control. **Review submission approval** lets you authorize a submission and optionally remember that employer on that site. Use **Clear employer approvals** to revoke saved approvals.
- **Check the outcome.** Expand **Application activity** to see what happened. Complete login, CAPTCHA, or unanswered screening questions on the employer’s site. A recognized employer receipt marks a job **Applied**. You can also record the outcome manually.

### Improve a failed application step

In **Application activity → Review application runs**, select the latest run, an earlier run, or all runs. Each scheduled sync groups the applications it opened. Manual attempts and older attempts appear individually. The report updates as confirmations arrive and counts how many attempts encountered each stop reason.

Choose **Copy diagnostic report** and paste it into your coding assistant with this request: “Identify the repeated technical failure, add a synthetic regression test, and fix it while preserving employer approvals and manual screening decisions.” Reload the extension after a fix and compare the next run. For an uncertain submission, check the employer receipt before retrying.

## Update or move the extension

Your profile, résumé, and tracker history live in the browser profile where you installed the extension. To update, replace the files in the **same extension folder**, then click **Reload** on its card on the browser’s extensions page.

To move to another computer or browser profile, use **Back up or move to another install → Export encrypted backup**, then **Restore backup** on the new install with the same passphrase. Reconnect sources and grant permissions there. **Export tracker** is the lighter option for job history and attempts only.

## Development

From the project root, run `npm test` with Node.js 22 or later. The bridge integration test needs permission to open a local loopback socket. Project layout and contributor guidance are in [AGENTS.md](AGENTS.md).
