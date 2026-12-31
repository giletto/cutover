'use strict';
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomUUID } = require('node:crypto');
const { envelope, reconcile, report, handoff, fields, check, population } = require('./engine');
const { submit, decide, ReviewError } = require('./review');
const Delivery = require('./delivery');

class Conflict extends Error {}
const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const now = () => new Date().toISOString();

// Additive schema: old three-field events remain replayable and cannot be signed off.
function openStore(filename, { clock = now, compare = reconcile } = {}) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY, event_id TEXT UNIQUE NOT NULL, digest TEXT NOT NULL,
      report TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS outbox (
      run_id TEXT PRIMARY KEY REFERENCES runs(run_id), channel TEXT NOT NULL,
      message TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS batches (
      run_id TEXT PRIMARY KEY REFERENCES runs(run_id),
      client TEXT NOT NULL, period TEXT NOT NULL, population TEXT NOT NULL,
      prior_run TEXT UNIQUE REFERENCES batches(run_id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS batch_period ON batches(client,period);
    CREATE TABLE IF NOT EXISTS deliveries (
      run_id TEXT PRIMARY KEY REFERENCES batches(run_id), job TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS decisions (
      run_id TEXT NOT NULL REFERENCES batches(run_id), step INTEGER NOT NULL,
      entry TEXT NOT NULL, PRIMARY KEY(run_id,step)
    ) STRICT;
  `);
  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      if (error instanceof ReviewError) throw new Conflict(error.message);
      throw error;
    }
  }
  function history(id) {
    return db
      .prepare('SELECT entry FROM decisions WHERE run_id=? ORDER BY step')
      .all(id)
      .map((row) => JSON.parse(row.entry));
  }
  function append(id, step, entry) {
    db.prepare('INSERT INTO decisions(run_id,step,entry) VALUES(?,?,?)').run(
      id,
      step,
      JSON.stringify(entry),
    );
  }
  function register(runId, snapshot, result) {
    const { client, period } = snapshot.batch;
    const last = db
      .prepare(
        `SELECT b.run_id, b.population, r.report FROM batches b JOIN runs r USING(run_id)
      WHERE b.client=? AND b.period=?
        AND NOT EXISTS (SELECT 1 FROM batches successor WHERE successor.prior_run=b.run_id)`,
      )
      .get(client, period);
    const prior = last ? history(last.run_id) : [];
    const previous = last ? { ...JSON.parse(last.report), status: prior.at(-1).status } : null;
    const group = hash(population(result));
    const { first, replaced } = submit(snapshot, previous, group === last?.population, clock());
    db.prepare('INSERT INTO batches(run_id,client,period,population,prior_run) VALUES(?,?,?,?,?)').run(
      runId,
      client,
      period,
      group,
      last?.run_id ?? null,
    );
    if (replaced) append(last.run_id, prior.length + 1, replaced);
    append(runId, 1, first);
  }
  function unpack(raw, priorMessage) {
    const { routing, ...snapshot } = JSON.parse(raw);
    // Older databases stored just the report. Use a prior receipt if available.
    return {
      snapshot,
      routing:
        routing ??
        (priorMessage?.channel
          ? {
              channel: priorMessage.channel,
              message: priorMessage.message,
            }
          : handoff(snapshot)),
    };
  }
  function restrict(batch, client) {
    if (client && batch && batch.client !== client)
      throw new Conflict('Batch unavailable to this service.');
  }
  function record(input, client) {
    const data = envelope(input);
    restrict(data.batch, client);
    const digest = hash(
      data.batch ? [data.roster, data.deductions, data.batch] : [data.roster, data.deductions],
    );
    const existing = db
      .prepare(
        `SELECT r.run_id, r.digest, r.report, o.channel, o.message
      FROM runs r LEFT JOIN outbox o USING(run_id) WHERE event_id=?`,
      )
      .get(data.eventId);
    if (existing) {
      if (existing.digest !== digest)
        throw new Conflict('Event ID already used with different files or context.');
      return { runId: existing.run_id, ...unpack(existing.report, existing), replayed: true };
    }
    const result = compare(data);
    const snapshot = report(result);
    const routing = handoff(snapshot);
    const runId = 'run-' + randomUUID();
    db.prepare('INSERT INTO runs(run_id,event_id,digest,report) VALUES(?,?,?,?)').run(
      runId,
      data.eventId,
      digest,
      JSON.stringify({ ...snapshot, routing }),
    );
    if (snapshot.batch) register(runId, snapshot, result);
    return { runId, snapshot, routing, replayed: false };
  }
  function queue(item, client) {
    fields(item, ['runId', 'channel', 'message']);
    const { runId, channel, message } = item;
    check(typeof runId === 'string' && /^run-[a-f0-9-]{36}$/.test(runId), 'Invalid run ID.');
    check(
      typeof message === 'string' &&
        message.trim() &&
        message.length <= 500 &&
        !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(message),
      'Expected a message up to 500 characters.',
    );
    const row = db
      .prepare(
        `SELECT r.report, o.channel, o.message FROM runs r
      LEFT JOIN outbox o USING(run_id) WHERE r.run_id=?`,
      )
      .get(runId);
    check(row, 'Unknown run.');
    const { snapshot, routing } = unpack(row.report, row);
    restrict(snapshot.batch, client);
    if (channel !== routing.channel)
      throw new Conflict('Channel does not match the reconciliation result.');
    if (message !== routing.message) throw new Conflict('Use the suggested message for this run.');
    if (!row.channel) {
      if (snapshot.batch && history(runId).at(-1).status === 'superseded')
        throw new Conflict('Batch superseded before handoff.');
      db.prepare('INSERT INTO outbox(run_id,channel,message) VALUES(?,?,?)').run(
        runId,
        channel,
        message,
      );
    }
    return { runId, channel, message, replayed: Boolean(row.channel) };
  }
  function decision(request) {
    check(typeof request?.eventId === 'string', 'Specify an event ID.');
    const row = db
      .prepare(
        `SELECT r.run_id,r.report,o.channel FROM runs r
      LEFT JOIN outbox o USING(run_id) WHERE r.event_id=?`,
      )
      .get(request.eventId);
    check(row, 'Unknown event.');
    if (!row.channel) throw new Conflict('Complete the handoff before review.');
    const report = JSON.parse(row.report);
    const log = history(row.run_id);
    const entry = decide(report, log, request, clock());
    append(row.run_id, log.length + 1, entry);
    return { eventId: report.eventId, step: log.length + 1, ...entry };
  }
  function delivery(eventId, action, revision, result) {
    const row = db.prepare(`SELECT r.run_id, r.report, d.job FROM runs r
      JOIN outbox o USING(run_id) LEFT JOIN deliveries d USING(run_id) WHERE r.event_id=?`).get(eventId);
    if (!row) throw new Conflict('An approved handoff is required.');
    const ticket = Delivery.notice(JSON.parse(row.report), history(row.run_id));
    const job = row.job ? JSON.parse(row.job) : Delivery.start(ticket);
    if (!Delivery.same(ticket, job.ticket)) throw new Conflict('Stored delivery differs from the approval.');
    if (action === 'read') return job;
    if (job.log.length !== revision) throw new Conflict('Another worker advanced this delivery. Read it again.');
    const next = action === 'claim' ? Delivery.claim(job) : Delivery.settle(job, result);
    db.prepare(`INSERT INTO deliveries(run_id, job) VALUES(?,?)
      ON CONFLICT(run_id) DO UPDATE SET job=excluded.job`).run(row.run_id, JSON.stringify(next));
    return next;
  }
  return {
    delivery: (id) => transaction(() => delivery(id,'read')),
    claim: (id, revision) => transaction(() => delivery(id,'claim',revision)),
    settle: (id, revision, result) => transaction(() => delivery(id,'settle',revision,result)),
    run(input, client) {
      return transaction(() => {
        const { runId, snapshot, routing, replayed } = record(input, client);
        const { eventId, route, employees, issues, varianceCents } = snapshot;
        return {
          runId,
          eventId,
          route,
          employees,
          issues,
          varianceCents,
          replayed,
          suggestedMessage: routing.message,
        };
      });
    },
    outbox: (item, client) => transaction(() => queue(item, client)),
    dispatch(input, client) {
      return transaction(() => {
        const { runId, snapshot, routing, replayed } = record(input, client);
        const queued = queue({ runId, ...routing }, client);
        return { ...snapshot, runId, replayed, handoff: queued };
      });
    },
    decide: (request) => transaction(() => decision(request)),
    audit() {
      return db
        .prepare(
          `SELECT r.run_id as runId, r.report, r.created_at as createdAt, o.channel, o.message,
            (SELECT json_group_array(json(entry) ORDER BY step)
             FROM decisions WHERE run_id=r.run_id) AS steps
        FROM runs r LEFT JOIN outbox o ON r.run_id=o.run_id ORDER BY r.rowid`,
        )
        .all()
        .map(({ report, steps, ...item }) => {
          const { snapshot } = unpack(report, item);
          return { ...item, ...snapshot, ...(snapshot.batch ? { history: JSON.parse(steps) } : {}) };
        });
    },
    close: () => db.close(),
  };
}
module.exports = { openStore, Conflict };
