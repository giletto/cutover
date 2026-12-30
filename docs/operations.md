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

The [engine](../src/engine.js) uses integer cents and a fixed fictional rate card of $42 for basic, $95 for plus and $0 for waive. A waived election can omit its deduction. Missing paid rows, plan mismatches, repeated IDs and payroll-only IDs require review even when the dollars cancel out. A payroll-only ID has no authorized election so its expected amount is zero for this comparison. A duplicate election has no unambiguous expected amount. Both aggregates become null.

**Net** sums actual minus expected across the union of IDs. **Gross** sums the absolute differences per ID. Neither number overrides an exception. A report counts one exception per affected ID and retains every applicable reason. Source lines include the header as line 1.

## Run a batch

Use a dedicated working directory. The CLI creates `cutover.sqlite` there unless `CUTOVER_DB` points to another dedicated file. Use `node cli.cjs run examples/review.json` to process one event. Each `node cli.cjs inbox examples` call scans top-level JSON files in sorted order. It neither monitors the folder nor moves the originals. Write complete files before starting the batch. Invalid items return a one-based position and a safe error while later files continue. The process exits nonzero if any item failed.

Run `node cli.cjs audit` to inspect previously committed results. An empty channel means reconciliation completed before the handoff was queued. Replay the identical input to finish that step. Reusing an event ID with changed CSV strings, even just reordered lines, is a conflict. Assign a new ID for a correction. Different event IDs are independent, even for identical files.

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

The last two endpoints support n8n's separate routing decision. The service verifies both channel and text against the stored report. The [store](../src/store.cjs) serializes each mutation with an immediate transaction. A unique event ID and a unique outbox key per run prevent duplicate committed rows. A digest of the two CSV strings detects conflicting retries. There is no delivery guarantee to a third-party provider.

| Status | Recovery |
| --- | --- |
| 400, 413 or 415 | Check fields, UTF-8, size, CSV syntax and JSON content type. |
| 403, 404 or 405 | Check host, origin, endpoint and method. Keep the service local. |
| 409 | Compare event ID and files or use the original suggested handoff. |
| 500 or lost response | Inspect storage and audit, then replay the unchanged event. |

## Deployment limits

Use fictional data only. The public site is independent of the local service. Its in-memory state lasts until reload. The database stores IDs for events and runs, hashes, monetary summaries, exception line numbers, timestamps and handoff text. The original CSVs stay with the caller. SQLite has no application-level encryption here. Loopback clients have no authentication. Do not expose the service to a network.

A real rollout would require tenant-level access checks, protected storage, retention rules, approved pay-period rate versions, currency handling and a provider-specific delivery contract. The fixture rules make no claims about payroll law or employee entitlements.
