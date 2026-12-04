# RoastMyTokens

A local-first dashboard for Codex usage, quota, and practical advice. Add a roast when you’re in the mood for one.

## Privacy first

**Capture is off by default.** The desktop app opens into local data. Reading Codex session metadata and checking your account quota are separate choices in **Settings → Data sources**. The browser demo starts with sample data. Only the demo offers the **Demo mode / Local data** selector.

| Mode | What it reads | Where the data goes |
| --- | --- | --- |
| Browser demo | Built-in sample sessions. If you choose a file or enter a quota reading, the browser processes it on your device. | Imported metadata and manual readings stay in that browser profile. The demo has no collector and does not ask you to sign in. |
| Local session collection | Session files under the configured Codex directory. The parser extracts timestamps, session identifiers, token counts, models, and settings. | The loopback collector writes metadata to local SQLite. The dashboard keeps a browser copy for offline use. |
| Local account lookup | Codex quota, reset times, and model availability obtained through your existing Codex sign-in. | The Codex CLI makes the provider requests. RoastMyTokens keeps returned quota readings under a local pseudonymous identifier. |

RoastMyTokens has no app telemetry. Normal collection extracts metadata and discards prompts, responses, tool output, and file paths. For task-level advice, you can explicitly select sessions or files in **Roast me → Analyze task prompts**. The app reads user messages on your device, keeps only task categories and session and turn IDs in memory, and sends no prompts to an AI service.

**You control the history.** Settings lets you hide display titles, export metadata, pause capture, and clear the app’s history. The collector prunes metadata older than 90 days at startup and when it collects data. Browser imports and readings remain until you clear them. Exports can contain usage timestamps, session IDs, and account labels you entered. Review them before sharing. [Privacy and storage details](docs/PRIVACY.md)

## See it in action

![RoastMyTokens dashboard in demo mode showing a weekly quota, token activity chart, usage rankings, and the roast button](docs/images/dashboard-demo.png)

<details>
<summary>See an example roast</summary>

![An English RoastMyTokens recommendation showing observed effort, an available alternative, and the evidence behind the suggestion](docs/images/roast-demo.png)

</details>

## Install the desktop app

**Mac (Apple silicon and Intel, macOS 13 or later)** — [Download the Mac disk image](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest/download/RoastMyTokens-mac-universal.dmg).

1. Open **RoastMyTokens-mac-universal.dmg**.
2. Drag **RoastMyTokens** onto **Applications** in the window. Eject the disk image.
3. Open **Applications → RoastMyTokens**.

The [release notes](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest) state whether Apple has notarized the download. For an ad-hoc build, macOS may say it cannot verify the developer. If you trust this release, choose **Done**, then **System Settings → Privacy & Security → Open Anyway** and confirm. If you see **“damaged”**, stop and check the download. [Mac installation help](docs/MACOS.md)

**Windows** — Download the x64 installer and open RoastMyTokens from the Start menu. The Windows installer is unsigned. [GitHub Releases](https://github.com/Alexmmarin94/roast-my-tokens/releases/latest)

Both desktop packages include their own runtime. The Codex CLI is needed only for live provider quota and verified model availability. Session files and manual readings work without the CLI.

## Run from the terminal

Use Node.js 24.12 or later. To check a live quota and see your account’s available models, install the Codex CLI and sign in through Codex.

```sh
npm ci
npm run build
npm start
```

Open the [local dashboard](http://127.0.0.1:4173) or [compact view](http://127.0.0.1:4173/compact). For a desktop window from source, run `npm run build:desktop` and then `npm run desktop`. Both versions open directly to local data.

In **Settings → Data sources**, choose one or both sources.

- **Read sessions from the configured Codex folder** reads `sessions/` and `archived_sessions/`. The rankings show activity observed in those files during the selected period.
- **Read quota and available models from Codex** queries the App Server using the active Codex account. Manual readings are available when the account or CLI version lacks quota support.

To change the sessions directory or port, use `npm start -- --sessions-home "/path/to/codex" --port 4174`. The sessions directory affects file collection. The App Server uses the selected CLI’s own sign-in and configuration. Use `--codex-bin` to select that executable and `--data-dir` to change the default SQLite directory, `.local-data/`.

The packaged app uses the platform’s application data folder. If the desktop app cannot find Codex, launch it with `ROAST_CODEX_BIN` pointing to the CLI executable. On Windows use the native `codex.exe`.

The browser can import Codex `.jsonl` files and RoastMyTokens metadata `.json` exports. Use the collector for `.jsonl.zst` archives and large session files. Compatible browsers can install the app from the local dashboard.

## Get a roast

Open **Roast me**, choose a period, and select the sessions you want analyzed. Day shows the top three distinct tips. Week, Month, and Cycle show the top five. If the app finds fewer supported tasks, it shows what it found.

Each card pairs a joke about the observed task with a specific model or effort suggestion and a prompt or workflow change. Open **How we got this tip** to see how the app linked the task, reasoning effort, and tokens. It is an experiment for next time. The app has not measured individual savings or tested the alternative’s quality.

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
| Pace | A conditional forecast based on continuous readings from a fixed cycle. Confirm the window semantics in Settings when you know them. |
| Roast | An experiment worth trying based on recorded effort and settings available in Codex. Individual savings and quality require separate evidence. |

The ranking prefers collector data when both the collector and imports are available, so overlapping sessions are counted once. ChatGPT and Work appear in quota readings if the provider includes them in the reported limit. Product and conversation breakdowns for those services need a separate source. [Data coverage and local verification](docs/data-feasibility.md)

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
