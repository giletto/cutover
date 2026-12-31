# Cutover

**[Play the $60 payroll case](https://giletto.github.io/cutover/replay/)** · [Watch in 75 seconds](https://giletto.github.io/cutover/replay/watch.html) · [Try payroll preflight](https://giletto.github.io/cutover/) · [Import both n8n workflows](automation/README.md) · [One-page portfolio](https://giletto.github.io/cutover/docs/portfolio.pdf)

Twenty deductions still use last month’s rate. Fixing the $60 gap gets payroll through review. A meeting needs an owner, two policies disagree, and the receiver loses the final reply. Is it safe to submit again?

[![Workflow replay shows the twenty deductions that are $3 short and four matching records](docs/replay.png)](https://giletto.github.io/cutover/replay/)

Choose **Play walkthrough** to follow one launch across Cutover, [Afterword](https://github.com/giletto/afterword) and [Briefbase](https://github.com/giletto/briefbase). The workflow checks the receiver and finds the record. It finishes with **one submission, one lookup and one stored notice**. All data and approvals are fictional. No account is required.

[Compare seven outcomes](https://giletto.github.io/cutover/replay/?view=compare) · [Inspect the n8n route](https://giletto.github.io/cutover/replay/?view=trace#lost/result) · [Take the controls in Launch room](https://giletto.github.io/cutover/launch/) · [How replay works](replay/README.md)

| What to try | What the automation must do |
| --- | --- |
| [A meeting changes after review](https://giletto.github.io/cutover/launch/#revision) | Retire the packet, pause reminders and require confirmation before dropping a commitment. |
| [Handbook access disappears](https://giletto.github.io/cutover/launch/#access) | Withdraw the citation and block the handoff until the source is available again. |
| [The receiver returns a different batch](https://giletto.github.io/cutover/launch/#mismatch) | Quarantine the delivery. A second submission could make the problem worse. |

The [21-node n8n workflow](automation/launch.json) returns a resumable JSON file for human review. The [13-node workflow](automation/cutover.json) routes payroll checks into a persistent SQLite outbox. [Replay a receipt](launch/README.md) · [Launch room](docs/launch.png) · [Mobile view](docs/launch-mobile.png) · [Automated runs](https://github.com/giletto/cutover/actions/workflows/ci.yml)

## Payroll preflight

In a separate June batch, **$148 over and $78 short** give a net difference of **$70**. The four errors add up to **$226**. [Trace the totals](https://giletto.github.io/cutover/?explore=variance) and tick **Duplicate deduction**. Removing the extra $95 flips the estimate to $25 short with $131 in unresolved differences. The original report stays intact. [View the calculation](docs/variance.png)

Cutover reconciles the two files by employee ID, records the source lines and routes one report per event. Operators can correct the inputs, replay a failed handoff and check the audit history. A clean run still requires human sign-off.

![Cutover showing the four source discrepancies, variance totals and the simulated operations handoff](docs/preview.png)

[Review the corrected batch, its original event and its independent reviewer](docs/review.png) · [Mobile view](docs/mobile.png)

## Try the failure case

1. Open **Isa Santos** in [the workspace](https://giletto.github.io/cutover/). Payroll lines 4 and 25 each charge $95 against one $95 election.
2. Choose **Replay event**, then **Outbox**. The original message is still the only handoff.
3. Return to **Reconciliation**. Select **Exceptions open → Run corrected payroll**. All 24 records now match. The June correction links to the original and still needs approval.
4. In the operations check, try the submitter, Iris Lee. The decision is blocked. Confirm with Noa Cruz and then Alex Lim. Inspect the review history or download the receipt.
5. Once signed off, try the **Delivery rehearsal**. Submit the notice with a lost reply and choose **Look up receipt**. [See the recovery screen](docs/delivery.png).
6. Choose **July rate change** to see the same corrected payroll checked against a new rate card. Twenty deductions are now short by $3 each. **Conflicting elections** shows why an ambiguous roster blocks both totals.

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
npm run matrix
npm run recovery
node cli.cjs inbox examples
node cli.cjs inbox examples
node cli.cjs audit
```

The two inbox runs leave three reports and three handoffs in a fresh database. To run the webhook bridge use `npm start` and follow the [n8n import and recovery guide](automation/README.md). The [operator guide](docs/operations.md) covers the input format, API and retry rules.

### Reproduce an independent review

Use a fresh local database and run the commands in order. The two reviewers can also return a batch with a reason. A replacement starts its own checks.

```sh
node cli.cjs run examples/signoff/review.json
node cli.cjs run examples/signoff/ready.json
node cli.cjs decide examples/signoff/verify.json
node cli.cjs decide examples/signoff/approve.json
node cli.cjs audit
```

The [review rules](src/review.js) check client, pay period, roster, rate version, reviewer duty and the expected decision step. [Sign-off tests](tests/signoff.test.cjs) also cover stale decisions, competing reviewers and replay after a rules change. Reviewer identities are fictional selections. Production use requires a trusted identity service.

### Evidence

| [Fictional event](examples/) | IDs | Flagged | Net | Gross | Route |
| --- | ---: | ---: | ---: | ---: | --- |
| Original payroll | 24 | 4 | +$70 | $226 | ops-review |
| Corrected payroll | 24 | 0 | $0 | $0 | launch-desk |
| Conflicting elections | 25 | 2 | Pending | Pending | ops-review |
| July renewal with June prices | 24 | 20 | −$60 | $60 | ops-review |

- [Rule tests](tests/core.test.cjs) cover offsetting errors, conflicting elections, waivers, CSV quoting, row order and malformed amounts.
- [Service tests](tests/service.test.cjs) submit ten concurrent retries and exercise recovery across process restarts.
- [Delivery tests](tests/delivery.test.cjs) exercise a real loopback receiver with a separate SQLite ledger, a connection dropped after commit, restart recovery and competing requests.
- [Launch tests](tests/launch.test.cjs) replay every checkpoint across 48 combinations of owners, amounts and incidents. The tests also reject changed totals and invalid handoffs.
- [Replay tests](tests/replay.test.cjs) compare the walkthrough to all seven HTTP routes. [Variance tests](tests/variance.test.cjs) check all 16 combinations of June corrections.
- [Workflow tests](automation/cutover.test.cjs) cover both routes and invalid receipts. The optional native n8n test drops an HTTP acknowledgement after commit. The retry returns the original handoff. See [reproduction details](automation/README.md#reproduce-the-checks).

### Browser verification

The [browser scenarios](browser/scenarios.cjs) use Playwright Core with installed Chrome and axe-core. They cover corrections, return for review, approval, replay, malformed inputs, exports, accessibility rules and responsive layouts. The [launch walkthrough](browser/launch.cjs) also tests pause, restart, incident selection, alternate decisions and a paused n8n review restored from a file.

CI runs the offline workflow. The live check targets the public Pages URL. Run either check locally after installing the test packages.

```sh
npm ci --prefix browser --ignore-scripts
npm --prefix browser run check
npm --prefix browser run check:live
```

All people, rates and client data are fictional. The outbox simulates an internal queue. Nothing posts to a provider, changes a deduction or authorizes payroll.
