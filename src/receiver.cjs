'use strict';
// A loopback-only contract fixture. It has no payroll adapter or credentials.
const { DatabaseSync } = require('node:sqlite');
const http = require('node:http');
const { once } = require('node:events');
const { validate, same } = require('./delivery');

async function receiver(file, fault = 'none') {
  if (!['none', 'lost', 'unavailable', 'mismatch'].includes(fault)) throw Error('Unknown receiver scenario.');
  const db = new DatabaseSync(file);
  let remaining = fault;
  const server = http.createServer({ requestTimeout: 5000, headersTimeout: 4000 }, async (req, res) => {
    const reply = (code, body) => {
      res.writeHead(code, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        Connection: 'close',
      });
      res.end(JSON.stringify(body));
    };
    if (req.headers.origin !== undefined || req.headers.host !== '127.0.0.1:' + req.socket.localPort)
      return reply(403, { error: 'Local service clients only.' });
    const route = /^\/receipts\/([a-z]+:20\d\d-\d\d)$/.exec(req.url);
    if (!route) return reply(404, { error: 'Unknown route.' });
    const reference = route[1];
    const failed = remaining;
    remaining = 'none';
    if (failed === 'unavailable') return reply(503, { error: 'Unavailable.' });
    let ticket;
    if (req.method === 'POST') {
      if (req.headers['content-type'] !== 'application/json') return reply(415, { error: 'Expected JSON.' });
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 2048) return reply(413, { error: 'Notice is too large.' });
          chunks.push(chunk);
        }
        const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
        ticket = validate(JSON.parse(text));
        if (ticket.reference !== reference) return reply(409, { error: 'Wrong reference.' });
      } catch {
        return reply(400, { error: 'Invalid notice.' });
      }
    } else if (req.method !== 'GET') return reply(405, { error: 'Expected GET or POST.' });
    try {
      // SQLite's unique key is the final arbiter even if two workers race.
      if (ticket)
        db.prepare(
          'INSERT INTO receipts(reference, ticket) VALUES(?,?) ON CONFLICT(reference) DO NOTHING',
        ).run(reference, JSON.stringify(ticket));
      const row = db.prepare('SELECT id, ticket FROM receipts WHERE reference=?').get(reference);
      if (!row) return reply(404, { missing: true, reference });
      const saved = validate(JSON.parse(row.ticket));
      if (ticket && !same(saved, ticket))
        return reply(409, { error: 'Notice conflicts with existing receipt.' });
      if (failed === 'lost') return res.destroy(); // Commit succeeded. Do not acknowledge.
      const receipt = { id: 'ACK-' + row.id, ticket: saved };
      if (failed === 'mismatch') receipt.ticket.eventId += '-mismatch';
      return reply(200, receipt);
    } catch {
      return reply(503, { error: 'Receipt store unavailable.' });
    }
  });
  try {
    db.exec(`PRAGMA busy_timeout=2500;
      CREATE TABLE IF NOT EXISTS receipts (
        id INTEGER PRIMARY KEY, reference TEXT NOT NULL UNIQUE, ticket TEXT NOT NULL
      ) STRICT;`);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
  } catch (error) {
    db.close();
    throw error;
  }
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base,
    count: () => db.prepare('SELECT COUNT(*) AS n FROM receipts').get().n,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

// Only the locally created receiver supplies a base URL. A redirect must
// never carry the notice to another service.
async function exchange(base, pending) {
  if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(base)) throw Error('Expected loopback receiver.');
  const operation = pending.log.at(-1);
  const ticket = validate(pending.ticket);
  const sending = operation === 'post';
  if (pending.state !== 'checking' || (!sending && operation !== 'lookup')) throw Error('Invalid intent.');
  const url = base + '/receipts/' + ticket.reference;
  try {
    const response = await fetch(url, {
      method: sending ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: { 'content-type': 'application/json' },
      body: sending ? JSON.stringify(ticket) : undefined,
    });
    if (response.status >= 500) {
      await response.body?.cancel();
      return { kind: 'unknown' };
    }
    const body = await response.json().catch(() => null);
    if (response.status === 200) return { kind: 'accepted', receipt: body };
    if (
      !sending &&
      response.status === 404 &&
      body?.missing === true &&
      body.reference === ticket.reference &&
      Object.keys(body).length === 2
    )
      return { kind: 'missing' };
    return { kind: 'mismatch' };
  } catch {
    return { kind: 'unknown' };
  }
}

async function step(store, id, base) {
  const job = store.delivery(id);
  if (!['ready', 'checking'].includes(job.state)) return job;
  const pending = store.claim(id, job.log.length);
  if (pending.state === 'exhausted') return pending;
  const result = await exchange(base, pending);
  return store.settle(id, pending.log.length, result);
}

module.exports = { receiver, exchange, step };
