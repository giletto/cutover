'use strict';

// Optional integration adapter. Supplies only n8n's host context and trigger data.
// The real n8n runtime traverses the graph, evaluates expressions and makes HTTP calls.
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');

process.env.N8N_USER_FOLDER = mkdtempSync(resolve(tmpdir(), 'cutover-test-'));
const load = createRequire(resolve(process.env.CUTOVER_ENGINE_DIR, 'package.json'));
const { Workflow, getVersionedNodeType, Expression } = load('n8n-workflow');
const { WorkflowExecute, ExecutionLifecycleHooks, WebhookContext } = load('n8n-core');
Expression.registerLegacyEvaluator(load('@n8n/tournament').Tournament);

const registry = new Map();
for (const name of ['ManualTrigger', 'Webhook', 'If', 'HttpRequest', 'Set', 'StopAndError']) {
  const Node = load(`./package/dist/nodes/${name}/${name}.node.js`)[name];
  const node = new Node();
  registry.set('n8n-nodes-base.' + node.description.name, node);
}
const nodeTypes = {
  getByName: name => registry.get(name),
  getByNameAndVersion: (name, version) => getVersionedNodeType(registry.get(name), version),
  getKnownTypes: () => Object.fromEntries(registry),
};

module.exports = async function execute(graph, entry, body, request = {}) {
  const workflow = new Workflow({ ...graph, id: '1', nodeTypes });
  const startNode = workflow.getNode(entry);
  const host = {
    executionId: '1',
    currentNodeExecutionIndex: 0,
    hooks: new ExecutionLifecycleHooks('manual', '1', graph),
    executionTimeoutTimestamp: Date.now() + 16000,
    formWaitingBaseUrl: 'http://127.0.0.1',
    webhookBaseUrl: 'http://127.0.0.1/webhook/',
    webhookWaitingBaseUrl: 'http://127.0.0.1',
    variables: {},
  };
  let triggerToStartFrom;
  if (body) {
    // The transport is synthetic. The webhook node handles its own IP filter and mapping.
    let status;
    const httpRequest = {
      method: 'POST', ip: request.ip ?? '127.0.0.1', ips: [], contentType: 'application/json',
      headers: { 'content-type': 'application/json', ...request.headers }, params: {}, query: {}, body,
    };
    const httpResponse = { writeHead(code) { status = code; }, end() {} };
    const context = new WebhookContext(workflow, startNode, { ...host, httpRequest, httpResponse },
      'manual', { webhookDescription: { name: 'default' }, isTest: true }, [], null);
    const webhook = nodeTypes.getByNameAndVersion(startNode.type, startNode.typeVersion);
    const { workflowData } = await webhook.webhook(context);
    if (!workflowData) return { node: entry, status };
    triggerToStartFrom = { name: entry, data: { data: { main: workflowData } } };
  }
  const engine = new WorkflowExecute(host, 'manual');
  const result = await engine.run({ workflow, startNode, triggerToStartFrom });
  const { lastNodeExecuted, runData, error } = result.data.resultData;
  if (error && !['Do not queue', 'Replay same event'].includes(lastNodeExecuted)) throw error;
  return {
    node: lastNodeExecuted,
    error: error?.message,
    receipt: runData[lastNodeExecuted]?.at(-1)?.data?.main?.[0]?.[0]?.json,
  };
};
