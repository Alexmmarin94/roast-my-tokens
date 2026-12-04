# Data coverage and verification

On December 4, 2026, the initial implementation ran on Linux with Node.js 24.22.3 and Codex CLI 0.172.0-alpha.2. The CLI’s generated App Server schema was checked against the public protocol documentation. User accounts, session files, and workspaces still need to be verified on the device that owns them.

| Source | Available or documented data | Integration and coverage |
| --- | --- | --- |
| Codex App Server `account/read` and `account/rateLimits/read` | Provider identity when returned, buckets with usage percentages, duration, and reset time. The bucket map takes precedence over the legacy single bucket. | Implemented over stdio and tested against a synthetic contract. The local identifier is salted and derived from available identity, workspace, and plan information. Window semantics and cycle starts are unknown by default. |
| Codex App Server `model/list` | Visible models and supported reasoning effort for the active provider. | Implemented with pagination and expiry. The versioned policy catalog separately stores names and analytical criteria. |
| Local Codex rollouts | Session ID, model and effort context, speed in some versions, and token counters. Newer formats include owned response records. | JSONL and Zstandard are supported by the collector. Counts describe activity observed on the device. Replicas, cumulative events, and inherited prefixes are reconciled conservatively. Rotation, compaction, older versions, and partial files can leave gaps. |
| ChatGPT, Work, and Codex cloud | OpenAI documents a gradual shared-quota rollout for eligible plans and Desktop analytics for certain Enterprise and Edu workspaces. The App Server also describes an aggregate token-activity summary with optional daily grouping. | The dashboard displays quota as reported. Attribution to products, threads, agents, or devices needs more evidence. The aggregate summary is kept out of local session totals to avoid counting the same activity twice. |
| ChatGPT export | Conversation history for eligible accounts. The regular export does not document exact quota per turn or a complete record of effective model IDs. | Outside initial collection. Personal quota can be entered manually. |
| OpenAI organization API | Usage and billing for an API organization with suitable permissions. | A separate ledger from subscription quota and credits. |

## References

- The ccusage Codex adapter documents cumulative deltas, active and archived rollouts, Zstandard, and per-turn model context. [ccusage Codex guide](https://github.com/ccusage/ccusage/blob/b3a135bdd32461b2f18d51c84825776efeaf44c9/docs/guide/codex/index.md)
- CodexBar describes inherited prefixes, owned responses, and duplication across modern and legacy records. RoastMyTokens uses a conservative reconciliation when ownership or boundaries are ambiguous. [CodexBar Codex internals](https://github.com/steipete/CodexBar/blob/a26ca57b518667a659d69524c473af2735069612/docs/codex.md)
- The protocol and rollout sources informed the synthetic adapter contract. [OpenAI App Server](https://learn.chatgpt.com/docs/app-server) · [Protocol types](https://github.com/openai/codex/blob/6cc7213bfe77e9f5082eb0293992b523285c6512/codex-rs/protocol/src/protocol.rs) · [Upstream rollout fixtures](https://github.com/openai/codex/blob/6cc7213bfe77e9f5082eb0293992b523285c6512/codex-rs/rollout/src/tests.rs)
- OpenAI describes availability and coverage for these separate sources. [ChatGPT and Codex usage limits](https://help.openai.com/en/articles/20001625-understanding-chatgpt-and-codex-usage-limits) · [Desktop analytics](https://help.openai.com/en/articles/20001478-reviewing-work-and-codex-usage-and-using-personal-analytics-in-chatgpt-desktop) · [History export](https://help.openai.com/en/articles/7260999-exporting-your-chatgpt-history-and-data) · [Organization costs](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs)

## Verify a local account

1. Run `codex --version` and start the dashboard using the README.
2. In Settings, enable **Read sessions from the configured Codex folder**. Compare an existing session’s tokens across the same time range with its local records or another tool’s report. Check the coverage note in Settings.
3. Enable **Read quota and available models from Codex**. Compare the percentage, window, and reset time with **Usage** for the same Codex or ChatGPT account. API-key sessions, signed-out accounts, and incompatible CLI versions may return no quota windows.
4. For a verified fixed window of known duration, select the window and confirm it in Settings. Readings accumulate after collection starts. Forecasts require at least two hours of continuous coverage.
5. Compare available models with the Codex picker. The local roast requires comparable observations and verified model availability before it suggests a change.

Verification uses existing sessions and metadata requests. Automated tests use synthetic accounts, rollouts, and limits.

Task recommendations require a join between an observed usage record and an explicit `user_message` in the same Codex turn. The local rule set recognizes narrow English requests for short translation, copy edits, UI label changes, small format conversions, short summaries, and explicit field extraction. It abstains on ambiguous turns, attachments, inherited context, and unlinked usage. Model availability comes from Codex when connected. Otherwise the advice qualifies any reasoning-effort suggestion.
