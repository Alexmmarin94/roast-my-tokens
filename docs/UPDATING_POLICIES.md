# Update models, rates, and rules

When connected, the Codex App Server supplies the current account’s model picker and supported effort levels. Availability expires independently of the bundled policies. New model identifiers are preserved and can appear in rankings before the catalog describes them.

## Edit and validate

1. Check the official [model documentation](https://developers.openai.com/api/docs/models), [Codex credit rates](https://learn.chatgpt.com/docs/pricing), and [API prices](https://developers.openai.com/api/docs/pricing). Record the source, scope, and verification date.
2. Update the relevant records in `config/models.json`, `config/rate-cards.json`, `config/api-rate-cards.json`, `config/quota-policies.json`, or `config/recommendation-rules.json`. English fallback copy and advice live in `config/roast-templates.json`. Measured headlines live in `config/roast-headlines.json`, keyed by template ID and version.
3. Bump the bundle version in `config/manifest.json`. Preserve historical records and actual effective dates. Rates without a confirmed start date keep `effective_from: null` and remain reference-only.
4. Run `npm run policies:check`, `npm test`, and `npm run build`.

The Zod schema checks references among sources, rules, templates, and models. It also checks rate eligibility and overlapping effective periods. Active rates specify effective dates, expiry, and their units. Subscription quota weights remain unknown until supported by evidence.

## Apply a catalog in the dashboard

```sh
node packages/policies/export.ts > roast-catalog.json
```

In Settings, select **Import catalog JSON**. The app validates the bundle before applying it and retains the previous version so you can revert in the same browser. **Restore bundled catalog** returns to the version shipped with the app.

Schema 2.1 adds `roast_headlines`. Each entry lists headlines from most specific to least specific. The app selects the first line for which it has every named fact. Task lines can use `{words}`, `{subject}`, `{language}`, `{from}`, `{to}`, `{model}`, `{effort}` and `{tokens}`. Usage patterns supply their measured token count, record count or linked agent count and share. An unmatched line falls back to the template’s plain English punchline. Older 2.0 catalogs keep their own wording on import. Exact official v0.5.1, v0.6.0 and v0.7.0 exports follow the bundled upgrade. Edited and custom catalogs stay selected.

A continuation template may specify `prior_kind` to match the earlier substantive task in the same conversation. Without that earlier evidence, the engine omits the continuation tip.

Schema 2 uses `roast_templates` for English copy. Schema 1 exports that use the bundled template IDs are migrated to the English templates on import. For a legacy custom template with its own ID, update the catalog to schema 2 and supply reviewed English copy before importing. Other model, rate, and rule metadata is preserved during migration.

The Astra and Sol credit rates were checked against OpenAI on December 4, 2026. They remain reference-only while their applicable effective dates and event billing context are unverified. The current dashboard compares configurations and leaves savings unmeasured. Thresholds, effort settings, and templates are data changes. A rule that depends on a new kind of evidence needs a detector and tests.
