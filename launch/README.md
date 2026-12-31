# Launch room

**[Run the benefits launch](https://giletto.github.io/cutover/launch/)** · [Try the n8n workflow](../automation/README.md) · [Download a paused review](return-for-review.json) · [Inspect the tests](../tests/launch.test.cjs)

Northline Studio is preparing a fictional benefits rollout for 1 July 2026. Three teams must agree before a handoff. Payroll is $60 short across 20 deductions. A briefing has no owner. Two current policies disagree about the monthly commuter allowance.

Select **Run scenario** to play the sample decisions, or use the action below the diagram to make each decision yourself. The clock advances one simulated minute per step. Pause, inspect a node and compare the evidence with the run history. Switching scenarios starts over. Export a receipt first to keep your place.

[![Launch room with its three decision paths and receipt checks](../docs/launch.png)](https://giletto.github.io/cutover/launch/)

## What must be true

| Check | Required evidence | Standalone exercise |
| --- | --- | --- |
| Payroll | The July replacement preserves the 24 roster IDs, resolves every discrepancy, passes Operations and receives independent controller sign-off. | [Cutover](https://giletto.github.io/cutover/?case=launch) |
| Follow-ups | A reviewer has resolved the briefing owner, checked the masked line and approved the latest notes. A deadline scan for the launch date finds no overdue work. | [Afterword](https://giletto.github.io/afterword/?case=launch) |
| Policy | An effective replacement settles the allowance dispute. The employee audience can still see both the commuter policy and the enrollment citation. | [Briefbase](https://giletto.github.io/briefbase/?case=launch#policy) |

Staging binds the payroll event, meeting revision, current policy and enrollment citation, policy revision and source sequence. Each subsequent step checks the binding again. A change retires the old packet. The receiver is scoped to the client and period. It receives a payroll close notice with a reference, event ID, rate card and headcount. It has no access to the transcript, handbook or roster.

Each standalone link opens the corresponding July exercise in a **fresh session**. This page runs a reviewed copy of the three rule sets in one tab. There is no shared account, cloud database or cross-tab synchronization.

## Seven incident paths

| Scenario | What changes | Correct outcome |
| --- | --- | --- |
| [Lost receipt](https://giletto.github.io/cutover/launch/#lost) | The receiver commits before its response is lost. | Look up the existing receipt. One submission. |
| [Revised meeting](https://giletto.github.io/cutover/launch/#revision) | The guide moves to Wednesday and the briefing is cancelled. | Pause reminders, confirm the withdrawal, rescan and stage again. |
| [Policy withdrawn](https://giletto.github.io/cutover/launch/#revoked) | The approved allowance is revoked. | Require a new proposal and review. Do not revive an older quote. |
| [Access removed](https://giletto.github.io/cutover/launch/#access) | The handbook and its summaries are restricted. | Withhold the packet, restore access and recheck the citation. |
| [Receiver offline](https://giletto.github.io/cutover/launch/#outage) | The initial submission never reaches storage. | Check for absence before one retry. Two attempts leave one record. |
| [Wrong receipt](https://giletto.github.io/cutover/launch/#mismatch) | The reply names another correction. | Stop and quarantine. One stored notice is insufficient evidence of success. |
| [Normal handoff](https://giletto.github.io/cutover/launch/#clean) | All evidence stays current. | Verify one submission with no lookup. |

The interactive player can rehearse recovery for each late change. The unattended n8n path stops at the first new decision and hands the run to a reviewer. Six browser cases can finish verified. A mismatched receipt always stops.

## Resume a review

1. Save the [sample review object](return-for-review.json) as a JSON file or export one from the n8n **Return for review** node.
2. Select **Verify file** and choose the file. Check that the replay reaches step 9 with two approvals still valid. Verification keeps the current run intact.
3. Select **Load this run** to replace the current rehearsal. Review the changed deadline and confirm the withdrawal. Scan the deadlines, stage the packet and submit the notice.
4. Export the result. Replaying it in another tab or in the CLI must reproduce the same outcome. Change the totals in a disposable copy and try verification again. The changed record will be refused.

[Inspect the paused case before confirming the withdrawal](../docs/review-hold.png)

Files are limited to 64 KiB. Receipts contain a fixture ID, ordered decision codes, option indexes, revision references and calculated results. The [replay engine](engine.js) reconstructs every step using the bundled rules and compares the entire output. Altered summaries, reordered actions, unknown fields, invalid choices or a mismatched review envelope are rejected. Anyone can generate a consistent file. This is a reproducibility check, with no proof of authorship, time or identity.

## Reproduce from the repository root

Use Node 22.13+ or 24. Runtime code uses built-in modules.

```sh
npm test
npm run matrix
node launch/replay.cjs lost | node launch/replay.cjs --verify
node launch/replay.cjs --handoff revision | node launch/replay.cjs --verify
node launch/replay.cjs --verify < launch/return-for-review.json
npm run recovery
```

The matrix reproduces the default decisions and the terminal receipt for each scenario. Tests also branch across three owner choices, two initial allowance amounts and the additional choice after revocation. That makes 48 paths, with replay checked at every checkpoint. The browser tests exercise an actual file round trip. `npm run recovery` separately runs a loopback HTTP receiver backed by SQLite. [Try a restart between attempts](../docs/operations.md#recover-a-lost-acknowledgment).

## HTTP handoff

The [rehearsal bridge](bridge.cjs) exposes the following local POST endpoints under `http://127.0.0.1:4317/api/rehearsal/`. Start it with `npm start`. Only `payroll` accepts a new case, for example `{"scenario":"lost"}`. Every following request must supply the previous receipt exactly. Caller-supplied reviewers, message bodies and customer files are outside this interface.

| Endpoint | Effect |
| --- | --- |
| `payroll` | Reconcile the July export and play the fixed fictional reviews. |
| `meeting` | Resolve, approve and scan the fictional meeting. |
| `policy` | Propose and approve the replacement. |
| `stage` | Bind the evidence, apply the selected incident and check eligibility again. |
| `submit` | Submit only a current, fully approved first attempt. |
| `lookup` | Resolve an uncertain receipt. |
| `retry` | Permit a second attempt only after a confirmed absence. |

The [21-node n8n workflow](../automation/launch.json) checks the responses and selects the next endpoint. The rehearsal reconstructs its in-memory receiver from the receipt and does not write to operator tables. The [13-node payroll workflow](../automation/cutover.json) uses the separate persistent runs and outbox endpoints.

## Update the shared rules

Keep checkouts named `cutover`, `afterword` and `briefbase` next to each other. Run `node launch/snapshot.cjs` in Cutover to check all eight sibling modules against [the manifest](sources.json). After a reviewed change, regenerate with `node launch/snapshot.cjs --write` and rerun the tests. Inspect any receipt changes before updating the sample. A standalone checkout uses the committed [adapter](partners.js) with no sibling directories required.

The public exercise uses fictional people, source records, approvals and failures. A pilot would need server-side identities, authorization at every step, a retention policy and independent verification of the receiver's delivery contract. There are no live employee accounts, payroll writes or messages.
