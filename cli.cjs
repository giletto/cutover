#!/usr/bin/env node
'use strict';
process.umask(0o077);
const fs = require('node:fs');
const path = require('node:path');
const { openStore, Conflict } = require('./src/store.cjs');
const { InputError } = require('./src/engine');
const { createServer } = require('./src/server.cjs');
const examples = require('./src/demo');

const [command, source, ...rest] = process.argv.slice(2);
const print = (obj) => console.log(JSON.stringify(obj, null, 2));

function intake(filename) {
  const stat = fs.lstatSync(filename);
  if (!stat.isFile() || stat.size > 1000000) throw new InputError('Expected a regular file up to 1 MB.');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(filename));
  return JSON.parse(text);
}
function main() {
  const valid = ['demo', 'run', 'inbox', 'serve', 'audit', 'decide'].includes(command);
  const needsSource = ['run', 'inbox', 'decide'].includes(command);
  if (!valid || needsSource !== Boolean(source) || rest.length) {
    console.error(
      'Usage: node cli.cjs demo | run FILE.json | inbox DIR | serve | audit | decide DECISION.json',
    );
    process.exitCode = 2;
    return;
  }
  const store = openStore(command === 'demo' ? ':memory:' : process.env.CUTOVER_DB || 'cutover.sqlite');
  if (command === 'serve') {
    const server = createServer(store);
    server.once('error', () => {
      console.error('Cannot bind to 127.0.0.1:4317. Check the port.');
      process.exitCode = 1;
    });
    server.once('close', store.close);
    server.listen(4317, '127.0.0.1', () => console.error('Cutover API on http://127.0.0.1:4317'));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
    return;
  }
  try {
    if (command === 'demo')
      print([examples.review, examples.review, examples.ready].map((input) => store.dispatch(input)));
    if (command === 'run') print(store.dispatch(intake(source)));
    if (command === 'decide') print(store.decide(intake(source)));
    if (command === 'audit') print(store.audit());
    if (command === 'inbox') {
      const files = fs
        .readdirSync(source)
        .filter((file) => file.endsWith('.json'))
        .sort();
      const results = files.map((file, index) => {
        try {
          return store.dispatch(intake(path.join(source, file)));
        } catch (err) {
          process.exitCode = 1;
          return { item: index + 1, error: safeMessage(err) };
        }
      });
      print(results);
    }
  } finally {
    store.close();
  }
}
function safeMessage(error) {
  if (error instanceof InputError || error instanceof Conflict) return error.message;
  if (error instanceof SyntaxError) return 'Malformed JSON.';
  return 'Check input files and database availability.';
}
try {
  main();
} catch (error) {
  console.error(safeMessage(error));
  process.exitCode = 1;
}
