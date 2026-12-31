'use strict';
const http = require('node:http');
const { InputError } = require('./engine');
const { Conflict } = require('./store.cjs');

// Scope comes from the trusted launcher, never the request body or headers.
function createServer(store, client = 'northline') {
  if (!['northline', 'orchid'].includes(client)) throw new Error('Unknown service client.');
  const routes = new Map([
    ['/api/runs', store.run],
    ['/api/outbox', store.outbox],
    ['/api/dispatch', store.dispatch],
    ...require('../launch/bridge.cjs').routes,
  ]);
  return http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    function respond(status, payload) {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        Connection: 'close',
      });
      res.end(JSON.stringify(payload));
    }
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort || req.headers.origin !== undefined)
      return respond(403, { error: 'Loopback service clients only.' });
    if (!routes.has(req.url)) return respond(404, { error: 'Unknown endpoint.' });
    if (req.method !== 'POST') return respond(405, { error: 'Expected POST.' });
    if (!/^application\/json(\s*;|$)/i.test(req.headers['content-type'] || ''))
      return respond(415, { error: 'Expected application/json.' });
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 1000000) return respond(413, { error: 'Maximum request size is 1 MB.' });
        chunks.push(chunk);
      }
      let input;
      try {
        input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
      } catch {
        return respond(400, { error: 'Invalid JSON or UTF-8.' });
      }
      respond(200, routes.get(req.url)(input, client));
    } catch (err) {
      if (err instanceof InputError) return respond(400, { error: err.message });
      if (err instanceof Conflict) return respond(409, { error: err.message });
      respond(500, {
        error: 'Could not record this event. Replay the same event after checking storage.',
      });
    }
  });
}
module.exports = { createServer };
