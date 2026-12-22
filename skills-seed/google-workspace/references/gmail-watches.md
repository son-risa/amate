# Watch an inbox

`GET /v1/watchers` lists your watches here. `gmail.configured` indicates Google push. `gmail.webhook` indicates app push. Confirm which feed covers the inbox. Don't create a Loop or polling job.

- Private chat: use the exact direct account (`default` or `personal`) or active app ID from `GET /v1/composio/connections` (follow `nextCursor`). Run `gmail.py profile` with only that credential, or `gmail.py --account ca_… profile`. Use `{kind:"gmail",email,accountId}`. Omit feed options to reuse existing Google push. To enable a new feed, use `webhook:true` only for an app ID when `gmail.webhook` is true, or `topic` (exact `gmail.topic` from GET) for direct OAuth. Never substitute a connection. Explain that Google registration can replace another feed. App webhooks may deliver full emails to the server even after a local pause. Each wake covers a batch. Process every `messages` entry on the specified connection.
- Group chat: a room cannot watch an inbox, because mail stays with its owner. Offer to set up the watch in a private chat with the person whose inbox it is.

`POST /v1/watchers` with `{source,instruction,runtime?}`. Preserve other requests in the instruction. Omit runtime to keep it, pass `{modelId,effortLevel?,fastMode?}` to pin an available model or `null` to reset. A 202 means wait for sign-off. Use the same source and `instruction:null` to pause. Resume with the full instruction. Check `lastError` and `lastReceivedAt` before claiming push works. `lastCheckedAt` includes scheduled checks.
