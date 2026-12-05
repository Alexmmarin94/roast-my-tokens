# Privacy and data retention

The desktop app and local collector start with collection off. **Connect Codex** enables local session usage, local conversation analysis, and account lookup together. Each setting is independent. Upgrading preserves existing choices and leaves the new conversation-analysis setting off until enabled. The browser demo reads only sample data and files you explicitly choose.

## What the app keeps

| Data | Retention and use |
| --- | --- |
| Usage and quota | Local SQLite stores session and turn IDs, timestamps, model settings, token counts, and quota observations for up to 90 days. The dashboard caches metadata in its own browser profile. Manual readings and imports stay in that profile until cleared. |
| Conversation labels | While local analysis is enabled, the collector checks the Codex session index and the read-only local thread database. The optional Codex thread history index supplies thread and turn IDs and the start time of turns with a user message. This lets the dashboard show active conversations whose token records are missing. Those turn listings stay in memory. A missing title can fall back to a short first-user-message preview. Names and previews are held in memory and excluded from SQLite, browser storage, and exports. **Hide conversation titles** masks them on screen. |
| Task evidence | The app reads user messages locally to classify supported requests. Viewing a finding or expanding a ranking can load the exact opening or matched-turn request from the local rollout into memory. For an opening whose rollout is missing, it can read the first user message saved in Codex’s local thread database. Hiding titles also hides request excerpts, project labels and agent names. It keeps task categories, session IDs, turn IDs, source or replacement word counts, recognized subjects such as dates or a timeout, target languages and file formats in memory. The headline can use those facts without copying request text into the catalog or usage history. The roast engine matches evidence to the same turn’s observed usage. A recognized continuation can refer to the earlier request in the same conversation. Both excerpts are read locally. Counts in the finding belong to the follow-up turn. |
| Folder preference | The desktop app saves an explicitly selected Codex folder in its application profile so it can find it after restart. Exports omit this path. |

Importing a JSONL file authorizes the same local analysis for that file. Reloading clears its temporary name and task evidence. Connected sessions are analyzed again from disk while the setting is enabled. Responses, tool output, and full conversation transcripts are excluded from the app’s database and exports. RoastMyTokens sends no prompts to an external model.

## Account and sign-in

Live lookup uses the official Codex App Server. Packaged Mac and Windows releases include the helper. Codex contacts OpenAI for account status, rate limits, and available models. The app reuses Codex’s sign-in where available. **Sign in with ChatGPT** opens the official login in your browser. Codex handles the authentication callback and credential storage. RoastMyTokens does not read authentication files or receive your password.

Live readings use a locally salted, pseudonymous account ID. Provider-reported quota snapshots recorded in local session logs carry their original timestamp. Their account is unknown. A saved reading can show the remaining daily or hourly budget as of its timestamp. Live account views use only the windows in the most recent valid provider response. A manual account name you enter is included in metadata exports.

## Controls

**Settings → Data sources** lets you pause account checks, stop folder scans, or disable conversation analysis. **Clear history** clears the app’s usage history and turns collection off. The originals in your Codex folder and your Codex sign-in remain available to Codex. If the collector is offline, clearing removes the browser copy. Reconnect and clear again to remove the collector’s SQLite history.

The local collector validates Host and Origin, uses a same-site session cookie, and serves the API with caching disabled. The service worker caches the dashboard shell and static assets. RoastMyTokens ships no app telemetry.
