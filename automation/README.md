# Reconcile a launch in n8n

[13-node payroll workflow](cutover.json) · [21-node launch workflow](launch.json) · [Live rehearsal](https://giletto.github.io/cutover/launch/) · [Read the tests](cutover.test.cjs)

## Rehearse three approvals and return an incident to a reviewer

Start `npm start` from Cutover and import [launch.json](launch.json) into a trusted local n8n instance in the same network namespace. Keep the workflow unpublished. **Run example** simulates a lost reply. The final node should report one submission, one lookup, one stored record and `ACK-1`.

For the human handoff, put **Receive rehearsal** into test mode and use the test URL shown in your local editor. With the default local port, the request looks like this.

```sh
curl --fail-with-body -H 'Content-Type: application/json' \
  --data '{"scenario":"revision"}' http://127.0.0.1:5678/webhook-test/northline-rehearsal
```

The **Return for review** node stops after the meeting changes. Expect two checks, one retired packet and zero submissions. Save that node's **single output object** as JSON. In [Launch room](https://giletto.github.io/cutover/launch/), choose **Verify file → Load this run**. Review the withdrawal, scan the deadlines, stage a new packet and submit the notice. The action belongs to the fictional rehearsal and cannot change an operator approval. You can [use the same sample without n8n](../launch/return-for-review.json).

The trigger accepts only a scenario name. `access` and `revoked` also return for review. `mismatch` holds the notice for reconciliation. `outage` exercises one retry after an explicit negative lookup. `lost` and `clean` verify a single stored record. See [HTTP steps and evidence](../launch/README.md#http-handoff).

## Route payroll into the operator outbox

A client submits two exports. The workflow checks every election against payroll, holds discrepancies for the operations team, and prepares clean batches for human sign-off. The only delivery target is Cutover's local SQLite outbox. Nothing changes payroll or sends a notification.

```mermaid
flowchart LR
  A[Manual example] --> R[POST /api/runs]
  B[Local webhook] --> R
  R --> V{Consistent result?}
  V -->|No| X[Stop before queue]
  V -->|Yes| Q{Any issues?}
  Q -->|Yes| H[ops-review]
  Q -->|No| L[launch-desk]
  H --> O[POST /api/outbox]
  L --> O
  O --> C{Receipt matches?}
  C -->|Yes| F[Return receipt]
  C -->|No| S[Stop for replay]
```

### Try both payroll routes

1. Run `npm start` in the Cutover repository. The API listens on `127.0.0.1:4317`.
2. Use a trusted local n8n instance on the same host and network namespace. Import [cutover.json](cutover.json) from the workflow menu and leave the workflow unpublished. [n8n import guide](https://docs.n8n.io/workflows/export-import/)
3. Start from **Run example**. The fictional plus deduction is $59 instead of $95. **Return receipt** should show `ops-review`. Run again with the same inputs to see `replayed: true`.
4. Open **Receive launch** and start listening for a test event. From the repository root, post the clean fixture using the test URL shown in n8n. The following command assumes the usual local port and test path. [n8n Webhook guide](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/)

```sh
curl --fail-with-body -H 'Content-Type: application/json' \
  --data-binary @examples/ready.json http://127.0.0.1:5678/webhook-test/cutover-launch
node cli.cjs audit
```

Expect `launch-desk` and the run ID in the receipt. Repeat the listening step with `examples/ambiguous.json` to see how conflicting elections trigger review even when the net variance is unknown.

**Local demo only.** The trigger allows loopback clients. The bridge rejects browser-origin and non-JSON input. Local processes can still submit events without authentication. Use fictional data only. The workflow disables execution history, but the active editor can display inputs. Cloud and separate container instances cannot reach this host's loopback address. If a network policy blocks local requests, use `npm run demo` or the portable tests. Keep network protections intact.

### Check a corrected launch

In a fresh database, send the [scoped June event](../examples/signoff/review.json), followed by the [corrected payroll](../examples/signoff/ready.json), to the same test webhook. Start a test listener before each call. The first handoff goes to operations. The replacement goes to the launch desk. The receipt is not an approval. Run the two [independent decisions](../README.md#reproduce-an-independent-review) from the CLI and inspect the history. Replaying the corrected webhook should reuse its original receipt without adding any decision.

## Recovery

| Incident | What to do |
| --- | --- |
| Invalid files or an inconsistent API result | Check both CSV headers and the run response. The workflow stops before the outbox. |
| Event ID reused with changed data | Assign the correction a new event ID. The original run survives. |
| Run exists but the outbox is empty | Resubmit the unchanged input. Both POSTs run again, so a previous interruption can be repaired. |
| Missing or mismatched receipt | Inspect the audit and replay the unchanged event. The workflow checks the run, channel, message and replay flag. |

The two payroll HTTP nodes use a five-second timeout, disable redirects and permit one retry on node failure. JSON HTTP errors go through explicit checks. SQLite enforces one handoff per run. A single stored handoff says nothing about delivery guarantees for an external provider.

## Reproduce the checks

`node --test automation/cutover.test.cjs` runs fourteen dependency-free contract tests across both workflows. A small [graph walker](walk.cjs) evaluates the checked-in expressions and calls the real loopback API on a temporary port with in-memory SQLite. Treat the workflow JSON as trusted source code.

`node automation/traces.cjs` checks the [interactive replay](../replay/README.md) against all seven launch routes. Each trace includes the node names, decision branches and command counts. The browser can display the trace offline. The optional native n8n checks below use a separate engine adapter.

For the **optional native engine checks**, use Node 24 and run the following from the repository root in a POSIX shell. The packages are isolated from the app. The tar command selects only the original n8n nodes and shared utilities needed by this workflow. No n8n server, account, database or community nodes are required.

```sh
(
  set -eu
  stage=$(mktemp -d)
  mkdir "$stage/home" "$stage/tmp"
  (
    cd "$stage"
    export HOME="$stage/home" TMPDIR="$stage/tmp"
    npm install --ignore-scripts --omit=optional --no-audit --no-fund \
      n8n-core@2.50.20 @mozilla/readability@0.6.0 basic-auth@2.0.1 \
      cheerio@1.1.0 html-to-text@9.0.5 isbot@3.6.13 jsdom@23.0.1 \
      moment-timezone@0.6.6 tmp-promise@3.0.3
    npm pack n8n-nodes-base@2.50.19 --ignore-scripts --silent
    tar -xf n8n-nodes-base-2.50.19.tgz package/dist/utils \
      package/dist/nodes/ManualTrigger package/dist/nodes/Webhook \
      package/dist/nodes/If package/dist/nodes/Set \
      package/dist/nodes/HttpRequest package/dist/nodes/StopAndError
  )
  env -i HOME="$stage/home" PATH="$PATH" TMPDIR="$stage/tmp" \
    CUTOVER_ENGINE_DIR="$stage" node --test automation/cutover.test.cjs
  printf 'Temporary dependency directory: %s\n' "$stage"
)
```

The [engine adapter](engine.cjs) ran the same fourteen checks plus two fault tests on Node 24.24.0 with n8n-core 2.50.20, n8n-workflow 2.50.16 and n8n-nodes-base 2.50.19. All sixteen passed. The adapter uses the legacy expression evaluator and only the built-in node types used in the two exports. A simulated off-host request received 403 from the Webhook node. A deliberately dropped HTTP acknowledgement caused a retry after commit, leaving one outbox entry. Stop-node and socket errors are expected during these cases.

Webhook requests use a simulated request context. The actual engine executes the graph and HTTP requests against Cutover. The n8n editor, public webhook registration, hosted runners and external delivery were outside these checks.
