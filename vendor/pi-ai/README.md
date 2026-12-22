# Vendored pi-ai 0.82.0 (qm.7-amate.1)

qm installs `@earendil-works/pi-ai` from the GitHub release
[`vendored-pi-ai-0.82.0-qm.7`](https://github.com/yc-software/qm/releases/tag/vendored-pi-ai-0.82.0-qm.7),
built from stock npm 0.82.0 plus `provider-error.patch`, `served-tier.patch`, `fetch-option.patch`, `input-transformations.patch` and `openrouter-cost.patch` (dist only;
version unchanged; not sent upstream). This fork installs `deploy/layers/amate/vendor/earendil-works-pi-ai-0.82.0-qm.7-amate.1.tgz`,
which is qm.7 plus `anthropic-cc2280.patch`, committed in the layer and named by `package.json` as a `file:`
dependency.

Why: stock pi-ai folds a provider HTTP failure into the display string `errorMessage`, so qm had to
parse text to tell a budget cap from a rate limit. The patch keeps the structured data next to it:

- `AssistantMessage.providerError?: { status?, type?, code?, body? }`, from the SDK error, in the
  error path of openai-completions, openai-responses, azure-openai-responses, openai-codex-responses,
  anthropic-messages, google-generative-ai, google-vertex, mistral-conversations and
  bedrock-converse-stream (`extractProviderError` in `dist/utils/error-body.js`).
- `AssistantMessage.rawStopReason?: string` when a stop/finish reason maps to `stopReason: "error"`
  (anthropic-messages, openai-completions, bedrock-converse-stream), e.g. Anthropic `refusal`.

`errorMessage` is byte-for-byte what stock 0.82.0 produces.

`served-tier.patch`: OpenAI bills a call at the tier it served and reports that tier in the response's
`service_tier`, which can be lower than the tier requested. Stock pi-ai prices openai-responses calls with it, then
drops it, and prices a reported `fast` at the standard rate. The patch keeps the tier as
`AssistantMessage.serviceTier?: string` (openai-responses and azure-openai-responses), prices `fast` like `priority`
as pi-ai does from 0.99.0, and exports `getServiceTierCostMultiplier` from `api/openai-responses` so qm prices an
Ultrafast call served at another tier with pi-ai's own rates. openai-codex-responses is left out: its backend reports
`default` for priority and flex requests, which pi-ai corrects from the requested tier that qm doesn't pass it.
For anthropic-messages the same field keeps the response's `usage.speed` (`fast` or `standard`), which stock pi-ai drops,
so qm prices a Claude call at the speed it was served rather than the speed requested.

`fetch-option.patch`: stock 0.82.0 builds its OpenAI and Anthropic SDK clients with the global fetch, so qm can't
send a custom model provider's calls through its private-network guard. The patch backports the `fetch` stream option
pi-ai added upstream (`StreamOptions.fetch`, same name and type) for openai-completions, openai-responses and
anthropic-messages, the three protocols a custom provider can use, and passes it through `streamSimple`. Unset, the SDKs
keep the global fetch as before.

`input-transformations.patch`: with the `thinking-binding-controls` beta, Anthropic lists the input blocks it dropped or
flagged in `input_transformations` beside `usage` (on `message_start`'s `message`, and on a later `message_delta` after a
mid-stream fallback). Stock pi-ai drops it; the patch keeps the latest as `AssistantMessage.inputTransformations` for
anthropic-messages so qm can log what the API dropped.

`openrouter-cost.patch`: stock pi-ai prices every openai-completions call from its catalog rates and drops the
`usage.cost` OpenRouter reports. OpenRouter publishes -1 per token for variable-priced routers such as
`openrouter/auto`, so those calls priced negative. For a model whose provider is `openrouter`, the patch takes the
reported `usage.cost`, which is what OpenRouter charged, as `usage.cost.total`. Other providers on openai-completions
keep catalog pricing.

`anthropic-cc2280.patch`: Anthropic refuses a Claude subscription call to Claude Opus 5.5 from a client that names
Claude Code older than 2.1.280, and 0.82.0 names 2.1.75. The patch moves the request side of pi-ai 1.x's
`dist/api/anthropic-messages.js` (taken from 1.0.2) into 0.82.0, so the name and the request agree: the OAuth user agent is `claude-cli/2.1.280`, the call goes through
`client.beta.messages.create` (`/v1/messages?beta=true`) with the betas in `params.betas`, and the betas come from
`getBetaFeatures`: a configured `anthropic-beta` header wins as is; otherwise the subscription betas, fine-grained tool
streaming when tools need it, and interleaved thinking only when thinking is on for a non-adaptive model. A payload
hook's result is streamed with `stream: true` forced. The response side, `providerError`, `rawStopReason` (still
only for an error stop) and `inputTransformations` are qm.7's. Left out because no model or call this fork configures reaches them, or because they need pi-ai
files 0.82.0 does not have: managed mid-conversation effort, server-side fallbacks, native tool changes and the
transcript context, input-transformation diagnostics, workload identity federation and the pi user agent.

The vendored pi-coding-agent (`vendored-pi-coding-agent-0.82.0-security.6`) is security.5 with only its
`npm-shrinkwrap.json` pi-ai entry repointed at the qm.1 tarball; the root `overrides` entry resolves it to this one,
so there is one pi-ai in the tree.

Rebuild (both are byte-reproducible and verify their inputs' SHA-256). `build.sh` writes the tarball where
`package.json` points, so a rebuild that changes it shows in `git status` and its sha512 must then match the
`integrity` of `node_modules/@earendil-works/pi-ai` in `package-lock.json`:

    vendor/pi-ai/build.sh                 # deploy/layers/amate/vendor/earendil-works-pi-ai-0.82.0-qm.7-amate.1.tgz
    vendor/pi-ai/repack-coding-agent.sh   # earendil-works-pi-coding-agent-0.82.0-qm-security.6.tgz

Drop this directory when qm upgrades past 0.82.0 to a pi-ai that exposes equivalent fields.
