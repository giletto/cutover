# Operating Cutover

[Overview](../README.md) · [n8n walkthrough](../automation/README.md) · [Example event](../examples/review.json)

## Input contract

One event represents one client's single pay period. Give every revision a unique, opaque event ID. Keep personal details out of IDs. The two CSV strings travel in a UTF-8 JSON object.

```json
{
  "eventId": "demo-017",
  "roster": "employee_id,name,plan\nE01,Sam Bell,basic\nE02,Lee Fox,plus",
  "deductions": "employee_id,plan,amount\nE02,plus,95.00\nE01,basic,42.00"
}
```

Use the exact headers shown. A file can have up to 2,000 rows and 250,000 JavaScript string units. Single-line fields support CSV quoting and doubled quotes. The parser allows a leading BOM, LF and CRLF. Control characters, extra fields, embedded newlines and unknown plans fail validation. IDs are case-sensitive. Employee IDs start with an uppercase ASCII letter followed by 1–23 uppercase letters, digits or hyphens. Names are labels only. Each amount has two decimal places and at most six integer digits.

The [engine](../src/engine.js) uses integer cents and a default fictional rate card of $42 for basic, $95 for plus and $0 for waive. A waived election can omit its deduction. Missing paid rows, plan mismatches, repeated IDs and payroll-only IDs require review even when the dollars cancel out. A payroll-only ID has no authorized election so its expected amount is zero for this comparison. A duplicate election has no unambiguous expected amount. Both aggregates become null.

**Net** sums actual minus expected across the union of IDs. **Gross** sums the absolute differences per ID. Neither number overrides an exception. A report counts one exception per affected ID and retains every applicable reason. Source lines include the header as line 1.

## Run a batch

Use a dedicated working directory. The CLI creates `cutover.sqlite` there unless `CUTOVER_DB` points to another dedicated file. Use `node cli.cjs run examples/review.json` to process one event. Each `node cli.cjs inbox examples` call scans top-level JSON files in sorted order. It neither monitors the folder nor moves the originals. Write complete files before starting the batch. Invalid items return a one-based position and a safe error while later files continue. The process exits nonzero if any item failed.

Run `node cli.cjs audit` to inspect previously committed results. An empty channel means reconciliation completed before the handoff was queued. Replay the identical input to finish that step. Reusing an event ID with changed CSV strings, even just reordered lines, is a conflict. Assign a new ID for a correction. Standalone events use independent IDs. A scoped correction must link to the latest eligible event.

## Versioned batches and human decisions

The original three fields still support standalone comparisons. To use the review workflow, also supply the following `batch` object. See the [first delivery](../examples/signoff/review.json) and its [replacement](../examples/signoff/ready.json). Do not feed the decision files to `inbox`. Use `decide` for those.

```json
{"client":"northline","period":"2026-06","rateCard":"NL-26A","replaces":null}
```

| Client | Card | Inclusive months in 2026 | Basic | Plus |
| --- | --- | --- | ---: | ---: |
| northline | NL-26A | January–June | $42 | $95 |
| northline | NL-26B | July–December | $45 | $98 |
| orchid | OR-26 | January–December | $39 | $90 |

Waivers cost zero. The client, month and card must agree. First submissions use `replaces: null`. A correction uses the previous event ID and a new event ID of its own. It must preserve the client, month, rate card and set of roster IDs. Resolve a roster change outside this exercise.

1. An intake operator submits a batch. Exceptions block sign-off. A balanced batch reaches operations only after a handoff has been recorded.
2. Run `node cli.cjs decide examples/signoff/verify.json` on the balanced replacement. The reviewer must have verification duties and differ from the submitter.
3. Run `node cli.cjs decide examples/signoff/approve.json`. A controller with approval duties must be different from both earlier actors. Both decisions require an exact `expectedStep` from the current history length.
4. To stop a pending review, use the current reviewer and step with `"action":"return"` and a reason of `source`, `period` or `consent`. Only a blocked or returned batch can be replaced. Its audit links to its successor, which starts a fresh review.

An approval never releases funds. Retrying an event returns its stored comparison and original routing. It cannot reopen a superseded case or insert a second receipt. Existing standalone reports stay readable with the additive review tables. They cannot be approved retroactively.

## Recover a lost acknowledgment

The outbox is the internal handoff. Delivery is a separate, optional exercise after a scoped batch receives independent approval. `npm run recovery` runs an isolated in-memory example. To demonstrate recovery **across processes**, run the following in a fresh directory with the project files and no previous demo databases.

```sh
node cli.cjs run examples/signoff/review.json
node cli.cjs run examples/signoff/ready.json
node cli.cjs decide examples/signoff/verify.json
node cli.cjs decide examples/signoff/approve.json
node delivery.cjs nl-june-v2 lost
node delivery.cjs nl-june-v2
node delivery.cjs nl-june-v2
```

The first delivery saves the intent, posts the notice to a temporary loopback HTTP receiver and loses the response after the receiver commits it. The local job is now `checking`. A new process looks up the existing record instead of submitting another one. The final run returns the terminal result unchanged. Expect one write, one check and one received record in this fresh example.

The default operator file is `cutover.sqlite`. The separate receiver file is `cutover.sqlite.receipts.sqlite`. A dedicated `CUTOVER_DB` value changes this pair together. Keep both files for the lifetime of the rehearsal. The operator saves intent before I/O, rejects a stale worker's result and verifies that the notice still matches the approval. A unique client and month at the receiver prevents a second stored notice for that period.

| Simulated fault | Action on the next invocation |
| --- | --- |
| `none` | Confirm a matching receipt or return the existing terminal state. |
| `lost` | Look up the original notice after the receiver committed it. |
| `unavailable` | Check the receiver. Only an explicit matching absence permits another submission. |
| `mismatch` | Stop. Compare ledgers manually and keep the batch on hold. |

Use a new database pair for each fault. The CLI performs one step per invocation unless `--demo` is used. It caps submissions at three and lookups at five. A mismatched receipt or exhausted attempts return exit code 2. Invalid input, unsigned batches or local storage errors return 1. The receiver accepts only a client-period reference, event ID, rate card and employee count. There are no bank instructions, employee details or provider calls. The local receiver is a controlled test fixture. Its uniqueness rule must be negotiated and tested independently for any future provider.

## Local HTTP interface

Start with `npm start`. Requests must use `127.0.0.1:4317`, POST and JSON. The service rejects browser origins and caps the request body at 1,000,000 bytes.

```sh
curl --fail-with-body -H 'Content-Type: application/json' \
  --data-binary @examples/review.json http://127.0.0.1:4317/api/dispatch
```

| Endpoint | Input | Successful response |
| --- | --- | --- |
| `/api/dispatch` | Event | Report and handoff stored together, with separate replay flags. |
| `/api/runs` | Event | Run ID, event ID, route, unique IDs counted as employees, issue count, variance in cents, replay flag and suggested message. |
| `/api/outbox` | Run ID, channel and exact suggested message | Handoff receipt, including whether it already existed. |

The [rehearsal endpoints](../launch/README.md#http-handoff) separately exercise fixed fictional decisions without writing to the operator tables.

The CLI server accepts scoped batches only for `northline` and also allows the original standalone examples. HTTP cannot approve an operator batch. The runs and outbox endpoints support n8n's separate routing decision. The service verifies both channel and text against the stored report. The [store](../src/store.cjs) serializes each mutation with an immediate transaction. A unique event ID and a unique outbox key per run prevent duplicate committed rows. A digest of both CSV strings and any batch metadata detects conflicting retries. There is no delivery guarantee to a third-party provider.

| Status | Recovery |
| --- | --- |
| 400, 413 or 415 | Check fields, UTF-8, size, CSV syntax and JSON content type. |
| 403, 404 or 405 | Check host, origin, endpoint and method. Keep the service local. |
| 409 | Compare event ID and files or use the original suggested handoff. |
| 500 or lost response | Inspect storage and audit, then replay the unchanged event. |

## Deployment limits

Use fictional data only. The public site is independent of the local service. Its in-memory state lasts until reload. The database stores IDs for events and runs, hashes, monetary summaries, exception line numbers, timestamps, handoff text, scoped metadata, roster fingerprints reviewer decisions and the delivery state. The original CSVs stay with the caller. SQLite has no application-level encryption here. Loopback clients have no authentication. Do not expose the service to a network.

A real rollout would require tenant-level access checks, protected storage, retention rules, approved pay-period rate versions, currency handling and a provider-specific delivery contract. The fixture rules make no claims about payroll law or employee entitlements.
