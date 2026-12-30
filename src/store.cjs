'use strict';
const { DatabaseSync } = require('node:sqlite');
const { createHash, randomUUID } = require('node:crypto');
const { reconcile, report, handoff, fields, check } = require('./engine');

class Conflict extends Error {}

// No original files or employee names are written to the database.
function openStore(filename) {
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
  `);
  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function record(input, result) {
    const digest = createHash('sha256')
      .update(JSON.stringify([input.roster, input.deductions]))
      .digest('hex');
    const existing = db.prepare('SELECT run_id, digest FROM runs WHERE event_id=?').get(input.eventId);
    if (existing && existing.digest !== digest)
      throw new Conflict('Event ID already used with different files.');
    const runId = existing?.run_id ?? 'run-' + randomUUID();
    if (!existing)
      db.prepare('INSERT INTO runs(run_id,event_id,digest,report) VALUES(?,?,?,?)').run(
        runId,
        input.eventId,
        digest,
        JSON.stringify(report(result)),
      );
    return { runId, ...result.summary, replayed: !!existing };
  }
  function queue(item) {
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
    const row = db.prepare('SELECT report FROM runs WHERE run_id=?').get(runId);
    check(row, 'Unknown run.');
    const expected = handoff(JSON.parse(row.report));
    if (channel !== expected.channel)
      throw new Conflict('Channel does not match the reconciliation result.');
    if (message !== expected.message) throw new Conflict('Use the suggested message for this run.');
    const existing = db.prepare('SELECT message FROM outbox WHERE run_id=?').get(runId);
    if (existing && existing.message !== message)
      throw new Conflict('A different handoff already exists for this run.');
    if (!existing)
      db.prepare('INSERT INTO outbox(run_id,channel,message) VALUES(?,?,?)').run(
        runId,
        channel,
        message,
      );
    return { runId, channel, message, replayed: !!existing };
  }
  return {
    run(input) {
      const result = reconcile(input);
      return {
        ...transaction(() => record(input, result)),
        suggestedMessage: handoff(result.summary).message,
      };
    },
    outbox: (item) => transaction(() => queue(item)),
    dispatch(input) {
      const result = reconcile(input);
      return transaction(() => {
        const run = record(input, result);
        const queued = queue({ runId: run.runId, ...handoff(run) });
        return { ...report(result), ...run, handoff: queued };
      });
    },
    audit() {
      return db
        .prepare(
          `SELECT r.run_id as runId, r.report, r.created_at as createdAt, o.channel, o.message
        FROM runs r LEFT JOIN outbox o ON r.run_id=o.run_id ORDER BY r.rowid`,
        )
        .all()
        .map(({ report, ...item }) => ({ ...item, ...JSON.parse(report) }));
    },
    close: () => db.close(),
  };
}
module.exports = { openStore, Conflict };
