# Privacy and data retention

The desktop app and local collector open directly into local data with collection off. The browser demo opens with synthetic data. You can enable local session collection and Codex account lookup independently in **Settings → Data sources**.

## What stays on the device

- The collector reads session files in the configured Codex directory and writes normalized usage and quota metadata to local SQLite. It listens on loopback and prunes collector data older than 90 days at startup and during collection.
- The parser extracts timestamps, identifiers, usage counts, and model settings. It discards prompts, response text, tool output, and source paths. Browser imports use the same local parsing rules and keep extracted metadata in IndexedDB.
- The browser stores manual readings, import metadata, and the last collector result for offline viewing. Old collector readings are marked as stale. Browser imports and manual readings remain until cleared. Browser preferences and catalog overrides are stored in that browser profile.
- The browser demo serves static assets. It starts with sample data and does not contact a collector or Codex. Imports, manual readings, and roast calculations stay in the browser.

## Optional task analysis

In **Roast me**, select specific sessions or choose local JSONL files before running task analysis. The app classifies narrowly recognizable user requests on the device and joins them only to usage recorded in the same turn. It keeps task categories and session and turn IDs in memory without saving, returning, or exporting the prompt text. Clear task evidence in the roast view or reload to remove it. The app sends no task prompts to Codex or a third-party service.

## Account requests

When you enable quota and model lookup, the locally installed Codex CLI queries the provider through its App Server and uses its existing sign-in. RoastMyTokens does not retrieve authentication files or send prompts for these checks. It stores quota readings under a locally salted, pseudonymous account identifier. Provider account names, authentication tokens, and credentials are excluded from exports. A label you type into a manual account is part of the manual metadata and can appear in an export.

## Viewing, exporting, and clearing

You can hide conversation titles on screen, exclude conversations from analysis, pause collection, and clear the app’s history. Hiding or excluding entries leaves the metadata intact. Metadata exports can reveal session identifiers, timestamps, model choices, usage volumes, and custom labels. Review them before sharing.

If the collector is connected, **Clear history** clears the app’s browser and collector history and pauses collection. If disconnected, the browser clears its own copy. Reconnect and use **Clear history** again to clear SQLite. Original Codex logs and export files are outside the app’s history and remain on disk.

The local server validates Host and Origin, uses a same-site session cookie for collector access, and disables HTTP caching for API responses. The service worker caches the application shell and static assets. RoastMyTokens ships no app telemetry, and the rules and roast templates run locally.
