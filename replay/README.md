# Workflow replay

**[Play the case](https://giletto.github.io/cutover/replay/)** · [Watch the 75-second recording](https://giletto.github.io/cutover/replay/watch.html) · [Compare seven outcomes](https://giletto.github.io/cutover/replay/?view=compare)

A July benefits launch starts with twenty short deductions. Two reviewers check a corrected payroll file. A meeting owner accepts the briefing. A second policy reviewer resolves a disputed allowance. The release then depends on three specific versions staying valid.

[![The opening payroll check with 20 short deductions out of 24 elections](../docs/replay.png)](https://giletto.github.io/cutover/replay/)

## Make the decision yourself

1. [Pause at the timeout](https://giletto.github.io/cutover/replay/#lost/timeout). The receiver has accepted a request, but its reply never arrived. The count of stored notices is unknown to the sender. **Next** performs the lookup and confirms one matching record.
2. [Change to an outage](https://giletto.github.io/cutover/replay/#outage/retry). This lookup found nothing. Step forward to see the only route that permits a retry.
3. [Open a revised meeting](https://giletto.github.io/cutover/replay/#revision/review). **Resume review** opens the [Launch room](../launch/README.md) with the earlier packet retired. Confirm the cancelled task, check reminders, stage a replacement and submit the fictional notice.
4. **Save review** exports a portable JSON handoff. In Launch room, choose **Verify file** and select the download. The engine reconstructs the state from the command history before allowing a continuation. An ordinary checkpoint or receipt can also be checked.

Play and pause with the main control. Use the arrow buttons, the chapter bar or the left and right keys while focused on the player. The link button copies the public URL for the current scene. Each new tab starts its own rehearsal.

## Where automation stops

These counts come from the unattended path. One HTTP submission may fail before a record is committed.

| Incident | Submissions | Lookups | Stored | Decision |
| --- | ---: | ---: | ---: | --- |
| [Normal handoff](https://giletto.github.io/cutover/replay/#clean/result) | 1 | 0 | 1 | Verify the matching receipt |
| [Lost receipt](https://giletto.github.io/cutover/replay/#lost/result) | 1 | 1 | 1 | Verify the existing record |
| [Receiver offline](https://giletto.github.io/cutover/replay/#outage/result) | 2 | 1 | 1 | Retry after confirmed absence |
| [Wrong receipt](https://giletto.github.io/cutover/replay/#mismatch/result) | 1 | 0 | 1 | Quarantine the mismatch |
| [Revised meeting](https://giletto.github.io/cutover/replay/#revision/review) | 0 | 0 | 0 | Confirm a withdrawal |
| [Policy withdrawn](https://giletto.github.io/cutover/replay/#revoked/review) | 0 | 0 | 0 | Require a new proposal and decision |
| [Access removed](https://giletto.github.io/cutover/replay/#access/review) | 0 | 0 | 0 | Recheck source visibility |

## Explore each tool

| In the recording | Interactive experiment | Inspect the implementation |
| --- | --- | --- |
| [0:39 · Cutover](https://giletto.github.io/cutover/replay/watch.html?chapter=cutover) | [Why does the net hide $226 in errors?](https://giletto.github.io/cutover/?explore=variance) | [Redacted exception analysis](../src/variance.js) |
| [0:47 · Afterword](https://giletto.github.io/cutover/replay/watch.html?chapter=afterword) | [Which promises does the local model miss?](https://giletto.github.io/afterword/?explore=model) | [Development set and evaluation](https://github.com/giletto/afterword/blob/main/examples/evaluate.js) |
| [0:55 · Briefbase](https://giletto.github.io/cutover/replay/watch.html?chapter=briefbase) | [Which drafts would lose their evidence?](https://giletto.github.io/briefbase/?explore=impact) | [Source impact calculation](https://github.com/giletto/briefbase/blob/main/src/impact.js) |

## Reproduce the evidence

Open `replay/index.html` in a browser or run these commands from the repository root with Node 22.13+ or 24.

```sh
node automation/traces.cjs
node --test tests/replay.test.cjs tests/variance.test.cjs
npm run matrix
```

The first command checks the unattended stopping points shown above. The last command continues through the fictional reviewers’ decisions. That is why the three held cases finish with a verified receipt in the full matrix.

[Story](story.js) rebuilds each scene from a prefix of the [launch history](../launch/engine.js). [Panels](panels.js) renders the resulting totals, evidence and receipt state. The [route recorder](../automation/traces.cjs) walks the checked-in [21-node n8n export](../automation/launch.json) against the loopback HTTP service with temporary in-memory SQLite. It retains node names, branches and command counts. **n8n trace** shows the recorded path up to the current scene. A single HTTP node can cover several decisions.

The tests compare all seven regenerated routes to [routes.js](routes.js) and reconstruct every downloadable checkpoint. After an intentional change to the graph or its command boundaries, run `node automation/traces.cjs --write`, inspect the diff and run the tests again. [Native n8n instructions](../automation/README.md#reproduce-the-checks) are separate.

The browser runs the rules locally with fictional data, simulated identities, a fixed clock and an in-memory receiver. The video is a silent screen recording of the apps with networking disabled. GitHub Pages hosts static files. No company accounts, payroll changes or messages are involved.
