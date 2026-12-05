# RoastMyTokens

A local-first dashboard for Codex usage, quota, and practical advice. Add a roast when you’re in the mood for one.

## Privacy first

**You choose when to connect.** Click **Connect Codex** to read local session activity and conversation names, analyze requests on your device for tips, and check the quota for your Codex sign-in. The app remembers this choice. You can turn each source off in **Settings → Data sources**. The browser demo starts with sample data.

| Source | What RoastMyTokens reads | Where it goes |
| --- | --- | --- |
| Codex on this device | Session metadata, model settings and recorded quota windows from active, archived and locally indexed session files. | Usage and quota metadata go to local SQLite and the dashboard’s offline cache. Session-log quota is timestamped and labeled with an unknown account. |
| Conversation names and automatic tips | Saved names or a first-request preview, dated user turns, and requests used to recognize tasks and follow-ups. | Display names, project labels, agent names, task categories, and the request shown in a finding stay in memory. They are excluded from the usage database, offline cache, and metadata exports. |
| Live account lookup | Account status, quota windows, and available models through the official Codex helper. | Codex contacts OpenAI. Sign-in opens in your browser and Codex manages its credentials. The app stores a salted account identifier with live readings. |
| Browser demo | Sample sessions or files you choose to import. | Imports are processed in the browser. The demo has no account connection or automatic access to local folders. |

RoastMyTokens has no app telemetry. Its roast rules run locally and send no prompts to an AI service.

**You control the history.** Settings lets you hide display titles, export metadata, pause capture, and clear the app’s history. The collector prunes metadata older than 90 days at startup and when it collects data. Browser imports and readings remain until you clear them. Exports can contain usage timestamps, session IDs, and account labels you entered. Review them before sharing. [Privacy and storage details](docs/PRIVACY.md)

## See it in action

The screenshots use a synthetic account and sessions in the local dashboard.

![Seven days of activity with a selected day at 7,400 tokens and 45.8% of the weekly total. The conversation ranking shows one excluded conversation and both percentage settings.](docs/images/dashboard-demo.png)

<details>
<summary>See an example roast</summary>

![A review of intent labels with the original request, the follow-up asking for another batch, and a suggested format for reporting mismatches](docs/images/roast-demo.png)

</details>

## Install the desktop app

**Mac (Apple silicon and Intel, macOS 13 or later)** — [Download the Mac disk image](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest/download/RoastMyTokens-mac-universal.dmg).

1. Open **RoastMyTokens-mac-universal.dmg**.
2. Drag **RoastMyTokens** onto **Applications** in the window. Eject the disk image.
3. Open **Applications → RoastMyTokens**.

The [release notes](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest) state whether Apple has notarized the download. For an ad-hoc build, macOS may say it cannot verify the developer. If you trust this release, choose **Done**, then **System Settings → Privacy & Security → Open Anyway** and confirm. If you see **“damaged”**, stop and check the download. [Mac installation help](docs/MACOS.md)

**Windows** — Download the x64 installer and open RoastMyTokens from the Start menu. The Windows installer is unsigned. [GitHub Releases](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest)

Both desktop packages include their runtime and the official OpenAI Codex helper.

## Connect your usage

1. Open **RoastMyTokens** and choose **Connect Codex** on the dashboard. The app looks in your Codex home, usually **~/.codex**, including archived sessions.
2. If Codex already has a ChatGPT sign-in, your live quota appears when the provider returns it. Otherwise choose **Sign in with ChatGPT**, finish in your browser, and return to the dashboard. A quota window recorded in a session can appear immediately with its original timestamp.
3. Choose **Top usage → By conversation** to see names from Codex. Open **Roast me → Week** for recommendations from those conversations. Your connection and analysis preferences carry over when you reopen the app.

If no files appear, **Settings → Data sources → Choose Codex folder** lets you select a different local Codex home or its sessions folder. Signing in provides Codex account metadata. Conversation-level rankings and tips cover the sessions on this computer. ChatGPT web conversations are outside that source.

## Explore your usage

- **Top usage → By conversation** puts **Exclude** on each row. Hiding a conversation also hides its linked agents. Open **Restore excluded (N)** and choose **Restore** beside the conversation to bring it back.
- **Full period** keeps the original percentages. If one chat used 400 of the week’s 1,000 observed tokens, it stays at 40% when you hide another chat. Choose **Included only** to divide by the tokens still visible. The ranking and chart use the same setting, and the app remembers your choice.
- **Usage over time** shows one column per day in the 7-day and 30-day views. Hover, tap, or focus a column to see its exact token count and share of the selected period. A hatched mark means the device has no record for that day. A measured day with all its conversations excluded shows zero included tokens.
- **Cycle** shows the quota window, start time and time zone used by the chart, ranking and roast. A recorded reset still counts after it passes while the next quota reading is pending. An estimated start or a seven-day fallback is labeled. Choose **Set cycle start** to enter a date from your account.
- **By conversation** lists chats with measured tokens inside those dates, even if an older chat was resumed or its records span several files. Each row gives the last counted activity. A separate list shows conversations with a dated local user turn but no measured tokens. **Which activity is included?** shows the last scan and its coverage.
- **Pace** gives a budget for the time left. With 50% of a weekly allowance left for four days, aim for about 12.5% of the full allowance each day. A saved reading is labeled with the time when that budget applied.

## Run from the terminal

Use Node.js 24.12 or later. For live quota and account-specific models from a source build, install the Codex CLI or use the Codex app installed in Applications on your Mac. **Connect Codex** will offer to sign you in when needed.

```sh
npm ci
npm run build
npm start
```

Open the [local dashboard](http://127.0.0.1:4173) or [compact view](http://127.0.0.1:4173/compact). For a desktop window from source, run `npm run build:desktop` and then `npm run desktop`. Both versions open directly to local data.

The source build also supports **Connect Codex**. Individual source controls are available under **Settings → Data sources**.

- **Read sessions from the configured Codex folder** reads `sessions/`, `archived_sessions/`, and session files indexed inside the selected Codex home. The rankings use activity dates recorded in those files.
- **Read quota and available models from Codex** queries the App Server using the active Codex account. Manual readings are available when the account or CLI version lacks quota support.

To change the sessions directory or port, use `npm start -- --sessions-home "/path/to/codex" --port 4174`. The sessions directory affects file collection. The App Server uses the selected CLI’s own sign-in and configuration. Use `--codex-bin` to select that executable and `--data-dir` to change the default SQLite directory, `.local-data/`.

The packaged app uses the platform’s application data folder. If the desktop app cannot find Codex, launch it with `ROAST_CODEX_BIN` pointing to the CLI executable. On Windows use the native `codex.exe`.

The browser can import Codex `.jsonl` files and RoastMyTokens metadata `.json` exports. Use the collector for `.jsonl.zst` archives and large session files. Compatible browsers can install the app from the local dashboard.

## Get a roast

Once connected, open **Roast me** and choose a period. The dashboard automatically rechecks the local sources while it is open. Day shows the top three distinct tips. Week, Month, and Cycle show the top five. If the app finds fewer supported tasks, it shows what it found.

Each finding names the conversation and links back to its usage breakdown. It shows what happened, why it matters, and what to try. For a recognized task, the example can display the actual request from that turn. For delegated work, the card identifies the parent conversation and the agent that supplied the example.

If you ask for “another batch” during an intent review, the app can show both your original request and the follow-up. One suggestion is to keep the same criteria and ask for the expected intent and reason for each mismatch. The displayed token count covers the follow-up turn. If the task is unclear, token volume alone cannot produce a tip. Open **How we got this tip** to inspect the evidence behind each suggestion. Individual savings and quality are unmeasured.

The roast uses the measured example. A translation can supply the number of source words, target language, model and effort. A delegation roast can quote the number of linked agents and their share of that conversation’s tokens.

## Browser demo build

The static demo can be served without the collector. It starts with sample data and still supports browser-only imports and manual readings.

```sh
npm run build:demo
npm run preview:demo
```

Open the [demo on port 4174](http://127.0.0.1:4174). For development, `npm run dev` starts Vite in standalone mode.

## Read the numbers

| Metric | What it measures |
| --- | --- |
| Quota | A provider or manual reading for one limit window. |
| Observed tokens | Input plus output in visible sessions. Cached input and reasoning are subsets when recorded. |
| Pace | Mean percentage points used per day and the difference from an even-use baseline. Short windows use hourly units. A separate recent-rate forecast requires continuous readings and a confirmed fixed cycle. |
| Roast | An experiment worth trying based on recorded effort and settings available in Codex. Individual savings and quality require separate evidence. |

A weekly allowance has an even-use reference of 14.3 percentage points per day. At the end of day three, 50% used is 7.1 points above that reference. The comparison uses the duration and reset supplied by the provider. A session-log reading is historical and its comparison is dated to that reading.

The conversation ranking counts linked agent usage once. Expand a conversation to see direct and delegated totals. An imported conversation appears alongside device data when the collector has no records for that thread. ChatGPT and Work appear in quota readings if the provider includes them in the reported limit. Product and conversation breakdowns for those services need a separate source. [Data coverage and local verification](docs/data-feasibility.md)

## Work on the project

- [Product specification](docs/PRODUCT_SPEC.md)
- [Data contract](docs/data-contract.md)
- [Update models, rates, and rules](docs/UPDATING_POLICIES.md)

```sh
npm run policies:check
npm run typecheck
npm test
npm run build
npm run build:demo
npm run build:desktop
npx playwright install chromium
npm run test:browser
```

The browser test starts its own collector and uses a synthetic Codex service. To use an installed Chromium, run `ROAST_CHROMIUM=/path/to/chromium npm run test:browser`.
