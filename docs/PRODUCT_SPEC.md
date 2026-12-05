# RoastMyTokens product specification

Version 1.1 · Original research December 4, 2026 · English is the product and repository language.

## 1. Goal

Build a dashboard that helps people understand ChatGPT, Work, and Codex usage, budget it until the next reset, and choose models and tools more efficiently. The optional **Roast me** view adds a short joke, an explanation, and a comparison when the evidence supports a change.

The dashboard should be useful at a glance on a secondary display and work in desktop and mobile browsers. Humor appears on request.

**Product name** RoastMyTokens. **Repository** `roast-my-tokens`.

Suggested GitHub description:

> A compact, local-first dashboard for ChatGPT, Work and Codex usage. Track quotas, forecast your pace to the next reset, and get evidence-based roasts with practical tips to use AI more efficiently.

The proposed name does not establish domain or trademark availability. The product should avoid branding that implies OpenAI affiliation. Deliver tested, usable increments, with metrics enabled as evidence becomes available.

## 2. Product decisions

| Area | Decision |
| --- | --- |
| Platform | Downloadable desktop app for macOS and Windows, local terminal workflow, and a standalone responsive browser demo. |
| Views | Compact dashboard, expanded dashboard, and roast. |
| Quota | Used and remaining percentage, reset time, and pace estimate for the selected window. |
| History | Today, last 7 days, last 30 days, and the active reset cycle. |
| Breakdown | Chat, Work, Codex, Agents, and Unattributed when necessary. Categories are mutually exclusive. |
| Rankings | By model and by conversation. Tasks and agents can appear in the conversation detail. |
| Roast | Day, week, month, or cycle. Punchline, evidence, suggestion, and comparison. |
| Recommendations | Explicit, sourced rules that identify observations and label inferences. |
| Updates | Versioned catalogs for models, rates, and rules, independent of UI components and roast copy. |
| Privacy | Metadata by default. Any content analysis is opt-in and limited to selected conversations. |
| Language | English throughout, including documentation, UI, examples, recommendations, humor, and tests. |

The initial scope excludes social features, public rankings, spending streaks, subscriptions, and a commercial backend.

## 3. Evidence and open questions

Section 20 lists the original research sources. Recheck each source when implementing its integration or policy.

| Documented finding | Product implication | Source |
| --- | --- | --- |
| OpenAI announced a transition to a shared ChatGPT and Codex allowance starting in December. Model and task affect usage. The policy describes Instant as outside that allowance. | Verify applicability by account and feature. | S1 |
| Limits can use five-hour and weekly windows, with no fixed message count. | Model windows independently and identify the limiting one. | S2 |
| Chat, Work, and Codex have distinct settings for reasoning and speed. | Record experience, model, effort, and speed separately. | S3 |
| Purchased resets can move the cycle forward, with the next request affecting the start. | Record actual reset changes rather than relying on calendar weeks. | S4 |
| Official model and conversation analytics exist for certain plans and workspaces, with possible coverage gaps. | Verify eligibility and support partial coverage. | S5 |
| Eligible accounts can export conversations. The export does not document full per-message quota accounting. | Use the export for content and history. Treat billing and reconstructed quota as separate evidence. | S6 |
| Codex App Server documents `account/rateLimits/read`. The current provider context determines the queried account. | Check the installed version, identity, and supported capabilities. | S7 |
| Codex rollout records include usage and limit events. Token events can repeat. | Version parsers and deduplicate before aggregation. | S8, S9 |
| OpenAI publishes credit and API prices that depend on billing context and speed. | Keep pricing ledgers separate. Subscription quota weights require their own source. | S10, S11 |
| Model choice depends on complexity, accuracy, and cost. Historical guidance uses older model families. | Apply general principles and verify any relationship between model families. | S12 |
| Reused context can benefit from caching, depending on model and billing surface. | A long conversation alone does not establish waste. | S13 |

The original research used public documentation and code. Check data capture, Work desktop coverage, and account eligibility using authorized real data before claiming support.

## 4. Dashboard

### 4.1 Layout

1. A small header with the product name, account or workspace, connection state, and settings.
2. Circular quota indicator with used percentage, remaining percentage, and time to reset.
3. Short pace suggestion for maintaining or changing the current rate.
4. Collapsible history with Today, 7 days, 30 days, and Cycle.
5. Rankings by model and by conversation.
6. **Roast me**.

In compact mode, start with the chart collapsed and show three ranking entries. Expanded details remain available. Favor shallow navigation and avoid a permanent sidebar.

### 4.2 Quota indicator

- Label the center value, such as `64% used`. Show the remaining percentage and reset date and time in the selected time zone.
- Prefer the weekly limit when available. Surface a more restrictive five-hour limit and let the user select it.
- Show a single window per indicator. Support monthly windows with the same component.
- Show `Quota unavailable` for an unverified quota and offer manual entry or import. Reserve 0% for an observed zero.
- Show the last observation. While the collector is active, mark readings older than five minutes as stale. Make the threshold configurable.
- Label manual readings explicitly.

### 4.3 Attribution

The used arc can show Chat, Work, Codex, Agents, and Unattributed when provider evidence supports each segment. The unused arc represents the remaining quota.

An agent appears in its own segment only when its usage is separately measured and removed from the parent’s category. Keep its original experience for drill-down. If a parent total includes agents and cannot be split, keep it under Work or Codex and label it `Includes agents`.

Quota segments use attributable percentage points from the same window. When only session tokens and an overall quota are known, keep the quota arc whole and show a separate `Observed token breakdown`. Use Unattributed for the part of known consumption that cannot be assigned. Activity attribution and content coverage are independent.

### 4.4 Dimensions and interaction

| Viewport | Expected behavior |
| --- | --- |
| 1024 × 600 | Secondary-screen baseline. Summary, short ranking, and roast visible with the chart collapsed. |
| 600 × 1024 | One column with expandable panels. |
| 480 × 600 | Legible small-window layout with vertical scrolling for details. |
| 390 × 844 | Mobile controls and charts without horizontal overflow. |
| 1440 × 900 | Expanded view with summary, history, ranking, and opportunities visible at a glance. |

Use a dark default, optional light theme, readable figures, and a single accent. Honor keyboard navigation, contrast, and reduced motion. Provide textual states alongside color. Persist compact mode, support a direct `/compact` route, and offer user-initiated full screen. Test Plash separately for PWA, local connectivity, and full-screen behavior.

## 5. History and time ranges

| Selector | Range and grouping |
| --- | --- |
| Today | Local midnight to now, grouped hourly. |
| 7 days | Today and the preceding six calendar days, grouped daily. |
| 30 days | Today and the preceding 29 calendar days, grouped daily. |
| Cycle | From the recorded or estimated start of the selected quota window to now, with an editable start and adaptive grouping. |

Store UTC and query half-open intervals `[start, end)`. Calculate boundaries in the chosen zone with daylight saving time. Default to Europe/Madrid and allow changes. The final bucket may be partial. In the roast, Day, Week, Month, and Cycle reuse these intervals. Label Month as `Last 30 days`.

- For Cycle, use a reported start, the stated rolling duration, or a start calculated from the recorded reset and duration. Label the source. If no dates can be established, show **Showing the last 7 days**. Offer **Set cycle start** in the chart and the roast. A custom start applies to that account, window and reset. Keep a recently passed reset as the next range boundary while waiting for a fresh quota reading. In conversation rankings, show the range, the latest measured usage per conversation and separate dated user activity that lacks token measurements.
- Plot observed tokens throughout Cycle. Show quota readings within the same interval when available. A recent-rate projection requires sufficient readings and confirmed fixed-window semantics.
- For Today, show measured hourly increments. Where readings are sparse, represent the known span without implying a uniform hourly split.
- For 7 and 30 days, size all columns against the same token scale. On hover, focus or tap, show the selected day's exact tokens and share. Include both figures in the data table.
- Split series when quota, plan, or policy changes. Use compatible tokens or credits when quota percentages cease to be comparable.
- Begin history where evidence begins. Show gaps as gaps. Distinguish observed, estimated, and projected values visually and provide an accessible data table.

## 6. Pace to reset

Lead with how much of the full allowance the user can spend per day or hour until reset. With 50% remaining and four days to go, the daily budget is about 12.5% of the full allowance. Label historical readings. A separate optional projection can compare the recent rate with a reserve when there is continuous coverage.

### 6.1 Calculation

For the optional reserve projection in a window with stable capacity, use these inputs.

- `u` is the latest percentage used, from 0 to 100.
- `r` is the percentage-point rise per hour from valid observations in one cycle.
- `h` is the number of hours to the reported reset.
- `b` is the configurable reserve in percentage points, 5 by default.
- `available = max(0, 100 - u - b)`.
- `safeRate = available / h` when `h > 0`.
- `projectedAtReset = u + r * h`. Preserve values above 100 to describe early exhaustion.
- `adjustment = safeRate / r - 1` when `r > 0`.
- `exhaustionHours = (100 - u) / r` when `r > 0`.

A negative adjustment means reducing the observed rate by `100 * abs(adjustment)` percent. A positive adjustment expresses headroom. It is a change in rate.

| Synthetic inputs | Expected result |
| --- | --- |
| `u=60, h=48, r=1, b=5` | `safeRate≈0.729`, around a 27% reduction. |
| `u=20, h=48, r=0.5, b=5` | `safeRate≈1.5625`, theoretical headroom of 212.5%. Lead with `Room to spare` and show the large figure in detail. |
| `u=64, h=48, r=0, b=5` | Show remaining headroom without dividing by zero. |
| One reading with a known reset | Show the remaining budget per day or hour. A recent-rate projection requires several readings. |
| Unknown reset | Explain that a reset time is needed to calculate the remaining budget. |

### 6.2 Rate and safeguards

Use valid deltas over the most recent 24 hours within one cycle, divided by observed continuous coverage. Covered idle time counts. Prolonged disconnections leave gaps. Require at least three readings spanning two hours, with low confidence below 12 hours. Keep those thresholds configurable.

Calculate with raw readings and round for display. Whole-percent changes are insufficient for per-turn attribution. Include the actual observation span in the forecast, such as `Over the last 24 hours, slow down by about 27% to keep a five-point buffer at reset.`

The first projection uses elapsed time. Future activity calendars may account for weekday concentration. Evaluate each active window. For windows measuring the same usage, the most restrictive rate governs and should be identified. Give separate suggestions for limits that measure different things.

Split the series or flag a correction on an unexpected reset change, capacity change, or percentage decrease. Preserve nonnegative usage. Distinguish first-request windows from rolling windows. A rolling forecast requires the history defined by its policy.

## 7. Top usage

The dashboard uses one time selector for charts and rankings. The roast starts with that period and can change it independently.

**Full period** is the default percentage basis. Divide visible usage by all observed tokens in the interval, including excluded conversations. **Included only** divides by the visible total. Remember the choice locally and apply it to ranking bars, row details, product shares and the activity chart. Count each linked agent once. Display missing records as gaps. An observed day with all its usage excluded has zero visible tokens.

### By model

Show name, relevant experience, usage, share of the comparable observed total, and a horizontal bar. Allow drill-down by reasoning and speed. Resolving a Chat alias to a technical model requires a verified, dated mapping.

### By conversation

Show a title or a private alias, experience, usage for the selected period, its share, and an **Exclude** button accessible from the collapsed row. Excluded conversations retain their original share in **Restore excluded** and can be restored individually. The expanded row can show the following details.

- Recorded models, effort, and speed.
- Usage in the selected period. Label lifetime totals separately.
- Child agents and linked tasks when available.
- Opportunities and supporting evidence.
- A link to the original conversation only when its identifier and URL format are verified.

Offer attributable quota, credits, tokens, or an API equivalent when the source supports the unit. Label coverage and rank comparable units together. An observed token share does not establish a weekly quota share.

## 8. Roast experience

**Roast me** uses one direct, good-humored voice. Day shows the three highest-impact supported task tips. Week, Month, and Cycle show five. Order distinct task types by comparable observed tokens and show fewer when evidence is thin. The desktop app opens into local data and the browser demo provides the optional sample-data switch.

A card includes:

1. A punchline about the measured pattern.
2. The relevant period and the conversation or task when attribution is available. Use an alias when screen privacy is active.
3. One or two sentences with the observation.
4. A concrete experiment the account can run.
5. A compact comparison when the scenario is defensible.
6. Confidence, sources, and the calculation or detection method in a disclosure.

Aim for 40–90 words of visible explanation, excluding labels. Write the punchline in natural English. Tease the choice the person made and give the advice straight. A joke should fit the observation even when evidence about task complexity or savings is absent.

Synthetic example for an observed effort pattern:

> **You put GPT-6.2 Astra on high effort to translate 6 words into French. Did each word need its own interpreter?**
>
> The sample request was “Translate to French: Your parcel is ready for collection.” Try an available lighter configuration for the next similar task, state the target locale and tone, and ask for the translation only.

Synthetic example for a future speed detector:

> **That job took the express lane all the way to the next exit.**
>
> You used a premium speed for a simple title change. Try Standard if timing is flexible and your account supports it. A tariff comparison assumes equal token volumes. Quality still needs a side-by-side test.

If the available evidence supports higher effort, recognize that. If the evidence is insufficient, say so and make the next relevant action clear.

## 9. Recommendations and evidence

Keep usage facts, candidate detection, scenario calculation, and roast writing separate. An optional LLM can help classify or write, using values and rate decisions already made by deterministic code.

| Claim | Evidence required |
| --- | --- |
| Observation | Verified metadata for the model or setting. |
| Documented guidance | An applicable source for the claimed capability or recommendation. |
| App inference | An observation and an explicit uncertainty or limitation. |
| Tariff scenario | Comparable rates and token assumptions. Quality and real token volume need separate evidence. |
| Evaluated comparison | Outcomes measured against a chosen rubric. Limit claims to the tested cases. |

General model documentation helps choose experiments. A claim that money was wasted or that quality would stay unchanged requires evidence for the specific comparison.

### 9.1 Rule candidates

| Rule | Signal | Experiment | Abstain when |
| --- | --- | --- | --- |
| R01 | A fully specified, low-risk transformation used a demanding model or effort setting. | Try an available lighter model or lower effort. | The task is ambiguous, sensitive, missing context, or has explicit precision needs. |
| R02 | Fast or Ultrafast had a higher applicable tariff and there was no known latency requirement. | Try Standard and show the speed and cost trade-off. | A promotion equalizes rates, urgency is explicit, or the rate is unknown. |
| R03 | Evidence shows large irrelevant context was repeated for a different task. | Try a fresh thread with a sufficient summary. | Context matters, cache or compaction behavior is unknown, or only length is known. |
| R04 | Repeated retries fix the same format omitted from the original request. | Provide a format, example, and success criteria up front. | The model or tool failed, the user changed goals, or similarity alone is the signal. |
| R05 | Agents demonstrably duplicated work and objectives. | Consolidate work or give agents distinct responsibilities. | The user requested independent reviews or the agents served different roles. |
| R06 | A mechanical request can be implemented by a deterministic local function. | Use the local transformation when it preserves requirements. | The task requires interpretation, external access, or specialist verification. |
| R07 | High effort accounts for a configured share of observed tokens across enough sessions and the same model offers a lower setting. | Test the lower setting on a future low-risk task. | Availability or comparable observations are missing. |

R01 joins opted-in task evidence to the same turn’s recorded high effort. R12 matches explicit tasks at other effort levels and common engineering requests. R08–R11 use measured token components for workflow suggestions. R07 is retained for historical catalogs. Keep unsupported candidates disabled. Conversation titles or token volume alone cannot justify a judgment. A short batch continuation needs a recognized earlier task from the same thread. Show both requests and count only the follow-up turn. Rule confidence follows the evidence and classifier coverage.

### 9.2 Evaluate alternatives

A future opt-in workflow can compare two user-selected configurations. Show estimated cost first and execute only after explicit action. Do not replay usage history automatically.

Define success criteria before seeing results. Use representative cases and deterministic checks when possible, such as tests, schema validation, preservation, or exact mechanical transformations. For writing and translation, use blind review or a rubric. A single LLM judge does not establish general equivalence.

Record version, prompt, settings, repetitions, cost, results, and limits. Isolate evaluation from user files. Savings matter only when the alternative meets the quality target. A cheaper model can cost more if it requires repeated attempts.

### 9.3 Tone

Aim the joke at a usage pattern or setting. Avoid insulting users or drawing conclusions about personal traits, diagnoses, grief, relationships, and private topics. A short query can be helpful for accessibility or effort, and high usage can be justified. Let users exclude conversations or mark a recommendation wrong.

## 10. Comparison and rates

| Ledger | Meaning | Use |
| --- | --- | --- |
| Quota | Percentage or points for one account limit. | Pace to reset and supported attribution. |
| Credits | Usage unit for a billing surface. | Compare applicable credit rates. |
| Billed currency | Charged amount or provider-reported spend. | Label recorded spend and any estimation. |
| API equivalent | Scenario priced at API rates for given volumes. | Illustrate the API scenario separately from subscription charges. |

Calculate using nonoverlapping components:

`cost = (uncachedInput * inputRate + cachedRead * cachedReadRate + cacheWrite30m * cacheWrite30mRate + cacheWrite12h * cacheWrite12hRate + output * outputRate) / 1_000_000 + separatelyBilledTools`

Document whether cached input is included in input and whether reasoning is included in output. Avoid double charging components. Rate components depend on the billing surface. A subscription does not imply API cache-write charges.

A fixed-volume comparison measures tariff differences. Output, reasoning, tool use, and cache volumes can change with the alternative. If estimating multiple volumes, show assumptions and scenario ranges. A statistical interval requires a validated model.

`potentialDifference = observedComparableCost - alternativeScenarioCost`. A negative result means the alternative uses more. Missing decisive components return `not_estimable`.

Use horizontal bars with a common baseline and unit for `Recorded usage` or `Estimated API equivalent`, `Alternative scenario`, and the potential difference. Distinguish the scenario visually and describe the method and quality evidence. When quantification is unsupported, show the configuration comparison with `Savings unmeasured`. Overlapping recommendations require a joint scenario or separate reporting without adding their estimated savings. Roast costs are tracked independently.

## 11. Data adapters

A browser can display imported data and cannot access device files on its own. Separate data capture from the dashboard.

| Adapter | Data | Scope and fallback |
| --- | --- | --- |
| Demo | Consistent synthetic sessions and quota readings. | Mark sample data and keep it separate from real account data. |
| Manual | User-entered percentage, observation time, reset, and window. | History starts with user readings. Pace depends on coverage. |
| ChatGPT import | Eligible conversation JSON exports validated against real formats. | Per-message quota, cost, and effective model can be absent. |
| Local Codex | App Server limits and session events with tokens and models. | Depends on version and provider. Account totals do not establish thread-level attribution. |
| Browser extension | Observed ChatGPT web activity and available readings from an authorized session. | Coverage is limited to the supported web surfaces and observation period. Internal structures make it experimental. |
| Future official connector | Documented API or export for quota and usage if introduced. | Verify endpoints and account capabilities before implementation. |

### 11.1 Initial verification

Record in [data coverage](data-feasibility.md):

1. Installed Codex version, operating system, and available access method.
2. App Server readings, account or workspace and provider context, and returned windows.
3. Actual session fields and how token records relate to turns.
4. Coverage of Chat, Work desktop, local Codex, and cloud tasks.
5. Inclusion of agents, images, tools, or background activity.
6. Fields that distinguish models, conversations, and cycles, plus gaps.
7. Import, manual entry, or unavailable states for unsupported sources.

If development is cloud-only, use synthetic fixtures and describe how to verify on-device. Account verification uses existing data and read-only metadata requests. Paid prompts, reset purchases, account changes, and quota-consuming trials require user authorization.

### 11.2 Local collector and browser

The local service serves the same dashboard and stores snapshots and events in SQLite. Bind to loopback. Portable exports can move between devices. The browser-only build supports demo, imports, and manually entered readings in IndexedDB. A separate device needs its own collector or import. Any future remote access requires an authenticated design, independent of the local collector.

Read only the configured folders. Use the existing Codex authentication flow and keep authentication material out of the frontend. The collector does not provide a generic authenticated proxy.

Validate Host and Origin. Protect collector operations with a local session and limit cross-origin access. Browser extension permissions and collector integration must be explicit and tested in each intended browser.

### 11.3 Frequency and cost

Target 60–120 seconds between active quota snapshots, respecting source limits. Read events incrementally where practical. Suppress duplicate concurrent requests, back off on errors and rate limits, and pause or slow polling while inactive. Refreshing never sends a model prompt.

Metadata collection and the initial rule-and-template roast run without an LLM. Any optional LLM roast runs on demand, caches by period, evidence fingerprint, and rule versions, and records its own observable cost separately.

## 12. Data and reconciliation

| Entity | Main fields |
| --- | --- |
| `AccountContext` | Local ID, provider, workspace, plan if known, device, and billing context. |
| `QuotaSnapshot` | Limit ID, account, observed time, used percentage, reset, duration, semantics, source, and freshness. |
| `QuotaCycle` | Account and limit, known or unknown start, reset, change reason, policy, and capacity if known. |
| `UsageEvent` | Source ID, observation and ingestion times, conversation, task, agent or parent, experience, model, effort, speed, tokens, credits, and attributable quota if available. |
| `Conversation` | Local and source IDs, optional title or alias, account, coverage, and content references. |
| `Evidence` | Fact, provenance, method, coverage, precision, sources, and applicable conditions. |
| `Recommendation` | Rule and version, affected events, evidence, alternative, confidence, evaluation, and dismissal. |
| `RoastReport` | Absolute period and zone, chosen recommendations, copy, versions, and input fingerprint. |
| `PolicyBundle` | Schemas, models, aliases, rates, quotas, rules, sources, and effective dates. |

Keep `observed_at` separate from `ingested_at`. A conversation can use multiple models and experiences. An agent can have multiple steps. Billing units require evidence.

Attach a unit, source, coverage, and provenance to each metric. Provenance can be `provider_reported`, `locally_observed`, `user_entered`, `estimated`, `scenario`, or `synthetic`. Provider reporting does not establish exactness.

- Use stable IDs for idempotent imports.
- Distinguish counters from increments. Prefer deltas from a single sequence and detect resets and compaction. Avoid adding repeated copies of `last_token_usage`.
- Merge across sources only with a reliable common ID. Otherwise choose one source per aggregate and expose the conflict.
- Mark whether a parent total includes descendants. Use disjoint events in totals.
- Account snapshots may include other devices and concurrent activity. Timing alone does not establish attribution.
- Keep an Unattributed remainder when necessary. If attribution exceeds the comparable total, mark the conflict without rescaling.
- Associate historical observations with accounts only when identity is reliable. A directory can contain several accounts.
- Unknown models or fields should remain importable with their original identifier. Abstain from rate calculations when rates are unavailable.
- Keep raw source JSON out of persistent storage by default. Local diagnostic mode requires explicit action and sanitized data.

## 13. Catalog and policy updates

Store changing knowledge in versioned, validated configuration.

| File | Purpose |
| --- | --- |
| `config/models.json` | Identifiers, names, dated aliases, supported features, and experiences. |
| `config/rate-cards.json` and `config/api-rate-cards.json` | Credit and API pricing by applicable scope and effective date. |
| `config/quota-policies.json` | Windows, pools, and published rules with explicit unknowns. |
| `config/recommendation-rules.json` | Evidence requirements, exclusions, experiments, and sources. |
| `config/roast-templates.json` | Fallback punchlines, advice and explanations. |
| `config/roast-headlines.json` | English headlines keyed to a template version. Placeholders draw on the matched turn or usage pattern. |
| `config/sources.json` | Official URLs, verification dates, scope, and fingerprints when available. |
| `packages/policies/catalog.ts` | Validation and compatibility rules. |

Each entry includes `id`, `version`, `source_ids`, `verified_at`, `effective_from`, `effective_to`, `scope`, and `status`. Use `null` for unknowns and `requires_verification` where applicable. Verification date and effective date are distinct.

Resolve applicable rates deterministically by plan or workspace, billing surface, model, speed, and promotion or context. Reject overlapping contradictions. Apply promotions only within their verified scope. Subscription quota weights require direct evidence. Experimental estimates from logs must carry the method and provenance.

Review official changes, update the data and bundle version, validate identifiers, units and applicability, rerun calculation and detector fixtures, and publish the catalog with or alongside an app release. Preserve the last valid bundle for rollback.

Apply historical policies by event date when known. Clearly label comparisons made at current prices. Reports should carry the versions used. The bundled catalog works offline. A future remote update checker should surface changes for review and verify source, schema, and version. Expired rates block new calculations while historical reports remain reproducible.

The original policy seed contains dated references and two observed credit rates. Both rates need verified applicability before use in live comparisons.

## 14. Technology and repository

Package the local collector and dashboard inside an Electron window for macOS and Windows. Desktop installers open local data directly. Keep the HTML demo a separate build, without a collector or Codex account access.

Use TypeScript, React and Vite, accessible SVG or small chart components, a compatible Node LTS collector, local SQLite, IndexedDB, and Zod. Pin dependencies with a lockfile. Justified alternatives are allowed. Keep analytics and policy code usable without React or a specific collector. Add directories as they are needed.

```text
apps/web/
apps/collector/
packages/domain/
packages/policies/
packages/adapters/
config/
fixtures/synthetic/
docs/
AGENTS.md
README.md
LICENSE
.github/workflows/ci.yml
```

The proposed license for project code is MIT. Preserve dependency licenses and attribution. Link to reference documentation and summarize it.

The demo roast uses templates. Any future LLM accepts a structured evidence object, treats conversation text as untrusted data, and receives no secrets or executable instructions. Validate the output against a schema, reject invented figures, and render conversation data as text.

## 15. Privacy, display, and portability

- Store metadata by default. Any content analysis requires conversation selection and a description of what is processed and where.
- External LLM use requires separate authorization and a preview or sanitized summary of the payload.
- Screen privacy hides titles, snippets, and links while keeping figures and aliases.
- Provide deletion, source disconnection, and metadata exports in Settings.
- Use an initial 90-day collector retention window. Keep content out of the default history. Save reports only when the user chooses.
- Version portable data and configuration. Exclude credentials and reconnect the collector on a new device.
- Keep third-party analytics and conversation telemetry outside initial scope. Exclude databases, exports, credentials, private logs, and personal configuration from Git. Public fixtures are synthetic.
- The PWA shows dated saved data when offline and labels cached quota as stale. Service workers cache static assets rather than authenticated API responses.

## 16. Delivery sequence

### 0. Verifiable foundation

Add this specification and repository instructions. Record data feasibility and environment limits. Define data, units, cycles, provenance, and a validated catalog. Build synthetic fixtures for normal usage, near exhaustion, sparse readings, early resets, multiple accounts, included agents, gaps, and unknown models. Deliver runnable foundations with documented limits.

### 1. Dashboard, demo, and imports

Build the summary, quota ring, pace, collapsible history, and rankings across all four periods. Add compact and expanded views, account selection, empty states, persistent manual readings, and the first supported import. Document the installation, run commands, and units. Make source and demo mode obvious.

### 2. First real data source

Build a provider-read-only collector that persists observations and events. Start with a verifiable source such as local Codex. Reconcile and deduplicate, keep incremental history, and show connection state. Document server-reported versus device-observed coverage. If only a cloud workspace is available, validate against fixtures and document pending local verification.

### 3. Evidence-based roast

Implement the rules and abstention paths. Show period, evidence, suggestions, and any defensible comparisons on demand. Use English templates, exclusions, and optional user feedback. Trace each finding to its evidence, rule, and source.

### 4. Coverage and evaluation

Investigate an appropriately scoped ChatGPT web extension. Add optional configuration evaluations, improve pacing with activity patterns, and support catalog diff and rollback. Validate PWA and secondary-screen use on target browsers and devices. Remote sync and app store distribution are later work.

## 17. Acceptance criteria

| ID | Observable requirement |
| --- | --- |
| A01 | The compact summary, short ranking, and Roast me fit 1024 × 600 with the chart collapsed and no horizontal scrolling. |
| A02 | Numbers, controls, and labels remain distinct on small and mobile viewports. |
| A03 | Used and remaining percentages match the selected source and retain the observation date. |
| A04 | Reset and period boundaries follow Europe/Madrid and DST. An early reset creates a new segment. |
| A05 | All four ranges update charts and rankings and explain incomplete intervals. |
| A06 | Pace matches the calculation examples and abstains with insufficient evidence. |
| A07 | The more restrictive five-hour window appears even when weekly quota remains. |
| A08 | Quota windows are independent and token shares are visually separate. |
| A09 | Parent and agent usage is counted once. Remainders and attribution conflicts are visible. |
| A10 | Reimporting data or receiving repeated token events leaves totals unchanged. |
| A11 | Conversation and chart shares keep the original period total after exclusion. Switching to **Included only** recalculates both. |
| A12 | Each roast contains a punchline, context, suggestion, and evidence, or explains why a finding could not be made. |
| A13 | Conversation titles alone never justify a task judgment. |
| A14 | API equivalents are clearly separate from paid subscription charges. |
| A15 | Alternative charts show units, assumptions, and whether quality is untested. |
| A16 | A validated model or rate update changes applicable scenarios without editing React. |
| A17 | Historical rates remain available. Expired rates do not produce new claims. |
| A18 | Dashboard, demo, and template roasts run without an API key. |
| A19 | Users can hide titles, exclude conversations, and clear their history. |
| A20 | Public repository data is synthetic and configuration is public. |
| A21 | The browser demo runs without a collector or Codex account and handles optional imports in the browser. |
| A22 | App copy, roast styles, example data, screenshots, and repository documentation are in English. |

## 18. Validation

Test pace calculations, zero divisors, buffers, rounded observations, resets, time zones, DST, and half-open intervals. Cover repeated cumulative events, multiple rollout versions, account isolation, overlapping sources, and agent attribution.

Test nonoverlapping token components, promotions, historical prices, unknown effective dates, missing evidence, and measurable versus unmeasurable scenarios. Test that overlapping savings are counted once. Include positive recommendation cases and abstentions for difficult tasks, missing context, or unverified assumptions.

Exercise import, aggregation, chart, and roast end to end. Test the target viewports, keyboard controls, empty states, stale data, and offline behavior. Verify that serving the browser demo generates no collector requests. CI validates schemas, types, unit and browser tests, and builds using synthetic data and no paid calls. Maintain small adapter fixtures that detect protocol changes without a live private API.

Aim for fluid aggregation over 100,000 synthetic events. Measure before optimizing and use a worker or streaming when necessary. Compact mode does not poll an AI service or run looping animations.

## 19. Working brief

Use this specification and the initial policy seed as references. Inspect the repository and preserve existing work. Record source feasibility, then build and test independently usable slices. Keep adapters separate from UI and test supported paths with synthetic evidence when real devices or accounts are inaccessible.

Keep quota, credits, billed currency, and API equivalents separate. Attribute only supported usage. Use catalog data for models, policies, rates, and rule versions. Keep unknown data unknown, distinguish inference from observation, and verify sources before making quantitative claims. Write everything in English and craft humor that fits the evidence. Deliver a runnable command, tests, documentation, and clear coverage limits for each slice.

## 20. Research references

These sources were consulted on December 4, 2026. Recheck them when implementing the relevant integration or policy.

| ID | Official source | Use |
| --- | --- | --- |
| S1 | [Understanding ChatGPT and Codex usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits) | Transition to shared allowance and usage factors. |
| S2 | [Managing usage with GPT-6 Astra in Work and Codex](https://help.openai.com/en/articles/20001516-managing-usage-with-gpt-6-astra-in-work-and-codex) | Usage windows, reset behavior, and the absence of a fixed message allowance. |
| S3 | [ChatGPT Work and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex) | Experiences, settings, access, and speed. |
| S4 | [Paid weekly Work and Codex rate limit resets](https://help.openai.com/en/articles/20001507-paid-weekly-work-and-codex-rate-limit-resets) | Cycle changes after a purchased reset. |
| S5 | [Reviewing Work and Codex usage and using Personal Analytics](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop) | Analytics eligibility and coverage limits. |
| S6 | [Exporting your ChatGPT history and data](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) | Export availability and limitations. |
| S7 | [openai/codex — app-server README](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md) | Rate-limit queries and provider context. Pin the version when implementing. |
| S8 | [openai/codex — rollout tests](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/tests.rs) | Rollout event formats. Pin the version when implementing. |
| S9 | [openai/codex — issue 14489](https://github.com/openai/codex/issues/14489) | Repeated usage events and affected versions. |
| S10 | [Codex pricing / ChatGPT Learn pricing](https://learn.chatgpt.com/docs/pricing) | Credit pricing and eligibility. Weekly quota is a separate measure. |
| S11 | [OpenAI API pricing](https://developers.openai.com/api/docs/pricing) | Separate API prices. |
| S12 | [Reasoning best practices](https://developers.openai.com/api/docs/guides/reasoning-best-practices) | Model choice principles with historical examples. |
| S13 | [Prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching) | Context reuse and cache pricing. |
| S14 | [GPT-6 and other models in ChatGPT](https://help.openai.com/en/articles/20001354-gpt-6-and-other-models-in-chatgpt) | Aliases, reasoning controls, and availability by experience. |

## 21. Repository instructions

[AGENTS.md](../AGENTS.md) preserves the working rules for future implementations.
