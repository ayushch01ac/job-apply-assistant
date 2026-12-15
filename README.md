# Job Apply Assistant

Use one Chromium extension and tracker for both a scheduled ChatGPT shortlist and jobs sent from ChatGPT Desktop or Claude Desktop. Jobs from both sources are deduplicated in the same queue. The extension uses the profile and résumé PDF saved in your browser.

## Quick start

1. In Brave, open `brave://extensions`, turn on **Developer mode**, and choose **Load unpacked**. Select the repository's `extension` folder. In Chrome, use `chrome://extensions`. When upgrading an existing unpacked install, copy the contents of `extension/` into its existing folder and reload it to keep the same tracker.
2. Open **Job Apply Assistant → Open application tracker**. Save your profile and PDF résumé, then choose either or both job sources below. **Sync now** imports immediately. The extension checks enabled sources every three minutes while the browser is running.
3. To enable background form filling, choose **Enable queued autofill** and approve site access once. Choose **Enable automatic résumé attachment** to allow your saved PDF to be attached to queued applications with a verified résumé field. Employer submission approval is separate.

Under **Job sources**, enable **Import only** to collect jobs without opening tabs. Use **Open next application** when ready. Turning import-only off resumes automatic opening for queued jobs you have not already opened. Existing installs keep their previous opening behavior until you enable this option.

Save your role, experience, locations and compensation under **Job-search preferences** to reuse them with **Copy job-search prompt**. These settings live in the browser. A scheduled ChatGPT task has its own saved instructions. The copied prompt searches for up to twelve verified openings, delivering desktop results in batches of three. Each scheduled feed batch accepts up to six jobs. Both paths can deliver multiple batches. Verified posts inviting applications by email appear as **Apply by email** in the tracker. Choose **View invitation** for the published recipient and instructions. Sync reports identify invalid listings while importing the valid ones.

### Use an existing scheduled search

Under **Job sources → ChatGPT scheduled search**, connect the private JSON file that your ChatGPT task already updates in Library. Use the account that owns that file in Brave and allow the extension to access ChatGPT when prompted. The file must use the `job-apply-assistant/v1` feed format, with timestamped `batches` containing `jobs`. Keep your existing ChatGPT schedule. This source can run without the local bridge.

### Use the desktop assistant bridge

Install Node.js 22 or later and run `npm start` from this repository. Under **Job sources → ChatGPT Desktop or Claude Desktop**, enter the local pairing token and allow loopback access. Connect an assistant below, share the résumé or skills summary you want it to use, and paste **Copy job-search prompt** from the tracker. Approve the **Job Apply Queue** tool call in the assistant if prompted. The extension reads the local queue while the bridge is running.

## Connect ChatGPT Desktop

Use a locally running thread in a ChatGPT desktop client that supports repo marketplace plugins and local MCP. Sign in with your own eligible ChatGPT account.

1. From the cloned folder, run `codex plugin marketplace add "$(pwd)"` in a shell with the Codex CLI installed. On PowerShell, use `codex plugin marketplace add (Get-Location).Path`. The repo declares **Job Apply Queue** in its local marketplace.
2. Restart ChatGPT Desktop. In **Plugins**, select the **job-apply-assistant-local** marketplace and install **Job Apply Queue**. In a new local thread, select the plugin or ask for the `queue_jobs` tool.
3. If the desktop host cannot find Node, use the absolute path from `node -p "process.execPath"` as the command in `plugins/job-apply-queue/mcp.json`, then refresh the plugin.

[OpenAI desktop plugin setup](https://developers.openai.com/plugins/build/plugins)

## Connect Claude Desktop

1. Run `npm run --silent claude-config` from the cloned repository. It prints the local MCP configuration with absolute paths.
2. In Claude Desktop settings, use the Developer or local MCP settings to open `claude_desktop_config.json`. Merge the `job-apply-queue` entry into `mcpServers`, preserving any existing entries.
3. Quit and reopen Claude Desktop. In a desktop chat, open **Connectors** and check that **Job Apply Queue** is listed.

[Claude Desktop local MCP setup](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)

### Browser chat or an unavailable desktop connector

Use the same search prompt in ChatGPT or Claude. Copy its returned JSON into **Add a batch** in the tracker and choose **Import jobs**. Open the imported applications from the queue. The expected format is:

```json
{"jobs":[{"company":"Example Labs","title":"Backend Engineer","location":"Remote","requisition":"ENG-25","url":"https://careers.example.org/jobs/eng-25"}]}
```

## Review and apply

Choose **Enable queued autofill** in the tracker and approve HTTPS site access once. The extension fills supported fields on exact queued job pages across domains and checks previously imported forms that are already open. The permission applies to page access. Uploading a résumé or submitting still requires separate approval.

- New jobs from the connected assistant appear in your tracker and open in the browser. On an exact queued application, open the extension to fill saved answers or attach the saved PDF. When available, choose **Review submission approval** for a one-off submission or allow future jobs from that employer on the same site.
- Use **Application activity** to see one row per job, expand its attempts, and inspect where it stopped. Finish consent, login, CAPTCHA, and unsupported screening steps on the employer’s site. When the extension recognizes a receipt, it records **Applied**. You can also record a confirmed outcome manually.
- **Clear employer approvals** stops future automatic submissions. **Pause imports** stops new tabs while keeping the bridge paired. If the assistant or browser is closed, queued job URLs remain on your computer and import after restarting the bridge and browser within seven days.

## Data and limits

The bridge listens only on `127.0.0.1:43117` and requires a locally generated pairing token. It writes public job metadata and the token under `~/.job-apply-assistant`. The extension keeps the saved résumé, profile, approvals, job history, and attempt log in this browser profile. Keep the pairing token private. The desktop tool adds public job listings and has no browser submit command. Always review the employer and URL before granting approval.

The bridge works with both desktop assistants through local MCP and uses each user’s existing desktop account. It needs no provider API key, hosted server, or shared subscription. A cloud chat session cannot call your local queue. Job discovery runs in the assistant when requested. Form coverage varies by employer and browser.

**Export tracker** saves job history and attempts so you can import them into a new browser profile. Keep a separate copy of your PDF and re-enter your profile after a reinstall. Local browser and bridge storage add no application-level encryption.

## Test a second install with your data

Keep your recurring-search extension in its existing folder and upgrade it in place. In that extension's tracker, expand **Back up or move to another install**, set a passphrase, and choose **Export encrypted backup**.

Load the GitHub repository's `extension/` folder separately using **Load unpacked** in Brave. Open its tracker, select the encrypted backup under **Back up or move to another install**, enter the same passphrase, and choose **Restore backup**. The two copies have separate browser storage. The backup moves profile values, the PDF résumé, application status and attempt history. Existing destination statuses, profile answers and any saved résumé take precedence if you restore into a tracker that already has data.

The backup carries no browser permissions, employer approvals, pairing credentials, or active import settings. Keep the personal edition running for your recurring search. Use the GitHub edition with the local bridge disconnected when testing existing data without pulling fresh jobs.

## Consent and site access

**Enable queued autofill** asks for HTTPS site access once per extension install and browser profile. If access is revoked or the extension is reinstalled, enable it again. Approval to upload a résumé and submit on behalf of the user is still managed per employer.

Use **Application consent → Allow application data-processing consent** to check a plainly worded checkbox for processing your personal data or résumé for a tracked application. Leave marketing, background checks, terms, certifications, and ambiguous or bundled consent for review.

## Development

Run `npm test` from the repository root. The tests cover the local MCP handoff, token checks, feed validation, deduplication, form handling, and application tracking with fixtures.
