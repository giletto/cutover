# Cutover

**[Try payroll preflight](https://giletto.github.io/cutover/)** · [Import the n8n workflow](automation/cutover.json) · [Run it locally](automation/README.md) · [Inspect an automated run](https://github.com/giletto/cutover/actions/workflows/ci.yml)

A new client sends a benefits roster and a payroll export. The totals differ by **$70**, but the discrepancies add up to **$226**. One deduction is missing and another appears twice. Looking at the total alone hides who needs help.

Cutover reconciles the two files by employee ID, records the source lines and routes one report per event. Operators can correct the inputs, replay a failed handoff and check the audit history. A clean run still requires human sign-off.

![Cutover showing the four source discrepancies, variance totals and the simulated operations handoff](docs/preview.png)

## Try the failure case

1. Open **Isa Santos** in [the workspace](https://giletto.github.io/cutover/). Payroll lines 5 and 25 each charge $95 against one $95 election.
2. Choose **Replay event**, then **Outbox**. The original message is still the only handoff.
3. Open **Reconciliation → Run next batch → Corrected payroll**. All 24 records match. The clean handoff goes to the launch desk.
4. Choose **Conflicting elections**. An employee now has two different elections. Cutover withholds both totals until the ambiguity is resolved.

The browser uses the same comparison rules as the server and an in-memory queue. Reload to reset. The 13-node n8n workflow runs locally against the HTTP service.

## Automate the handoff

```mermaid
flowchart LR
  W[Local webhook or manual trigger] --> R[Validate and reconcile CSVs]
  R --> D[(SQLite run)]
  D --> G{Any exceptions?}
  G -->|Yes| H[Hold for operations]
  G -->|No| S[Request sign-off]
  H --> O[(One outbox row per run)]
  S --> O
  O --> V{Receipt verified?}
  V -->|No| P[Replay original event]
  P --> R
  V -->|Yes| F[Return receipt]
```

| Path | Trigger | Result |
| --- | --- | --- |
| [n8n](automation/README.md) | Manual trigger or local webhook | Branches by reconciliation result, submits the allowed handoff, checks the receipt and handles a lost response. |
| [Node CLI](cli.cjs) | A JSON event or directory of events | Validates each input independently. Stores the report and outbox row in one SQLite transaction. |
| [GitHub Actions](.github/workflows/ci.yml) | Push or **Run workflow** | Processes a selected fictional batch twice, asserts a single stored handoff and writes totals to the run summary. |

### Run without installing packages

Use Node.js 22.13+ with built-in SQLite. Some versions print an experimental SQLite warning.

```sh
npm test
npm run demo
node cli.cjs inbox examples
node cli.cjs inbox examples
node cli.cjs audit
```

The two inbox runs leave three reports and three handoffs in a fresh database. To run the webhook bridge use `npm start` and follow the [n8n import and recovery guide](automation/README.md). The [operator guide](docs/operations.md) covers the input format, API and retry rules.

### Evidence

| [Fictional event](examples/) | IDs | Flagged | Net | Gross | Route |
| --- | ---: | ---: | ---: | ---: | --- |
| Original payroll | 24 | 4 | +$70 | $226 | ops-review |
| Corrected payroll | 24 | 0 | $0 | $0 | launch-desk |
| Conflicting elections | 25 | 2 | Pending | Pending | ops-review |

- [Rule tests](tests/core.test.cjs) cover offsetting errors, conflicting elections, waivers, CSV quoting, row order and malformed amounts.
- [Service tests](tests/service.test.cjs) submit ten concurrent retries and exercise recovery across process restarts.
- [Workflow tests](automation/cutover.test.cjs) cover both routes and invalid receipts. The optional native n8n test drops an HTTP acknowledgement after commit. The retry returns the original handoff. See [reproduction details](automation/README.md#reproduce-the-checks).

All people, rates and client data are fictional. The outbox simulates an internal queue. Nothing posts to a provider, changes a deduction or authorizes payroll.
