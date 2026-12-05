# Data contract

Portable exports use `Dataset` version 1, validated in `packages/domain/data.ts`. A usage record contains a stable ID, UTC timestamp in milliseconds, session, source experience, model, observed effort and speed, a parent reference when available, token components, and provenance. A quota observation contains account context, window, observation time, used percentage, duration, reset, cycle start, and window semantics.

- **Units and provenance.** Quota readings are `provider_reported`, `user_entered`, or `synthetic`. Token records are `locally_observed` or `synthetic`. Missing values remain `null`.
- **Windows and periods.** Queries use half-open ranges `[start, end)` in the selected time zone. A counter drop, duration change, or reset change splits a quota series. A user-confirmed fixed cycle supports forecasts when readings are continuous.
- **Tokens.** Input plus output makes up the total. Cached input is a subset of input and reasoning is a subset of output. Ambiguous drops in legacy counters establish a new baseline.
- **Reconciliation.** For mixed rollouts, use records with confirmed ownership and any distinguishable legacy prefix. A descendant session with unclear boundaries contributes no ambiguous legacy deltas. Use one rollout per session and one source per ranking. Agents receive a separate category when their own activity is identifiable.
- **Coverage.** Gaps stay empty in the chart. Totals for observed days include the available records. Quota series preserve observation points and leave disconnects unconnected.
- **Catalog and reports.** The engine assembles evidence before applying a template. Rules and sources have versions and scopes. Current reports run on demand and show the applicable catalog version. Rate scenarios use compatible units and require verified records and effective conditions.

Opt-in roast evidence contains only a task category, session ID, and turn ID. It lives in memory and joins to the same turn’s observed usage. Raw prompts are not persisted or sent to external services. Older events may lack a turn ID and then cannot support a task-level recommendation. Observed token components can still support a workflow suggestion. Display names and optional first-request previews are separate from the portable dataset. A provider quota from a rollout carries `source: session_log` and the `session:unattributed` account.

The conversation view groups owned records by verified parent links, including Codex spawn edges and nested agents. Grouping changes the display key only. Original thread IDs, turn IDs, amounts and origins stay on each usage event. Names, project labels, opening requests and matched-turn excerpts are temporary display data.
