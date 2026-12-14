'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi } = require('./support/apiHarness');

const endpoint = 'https://aalam.example.test/mcp';
const path = '/crm/restrictions/123/analyse';
const reply = (id, result) => JSON.stringify({ jsonrpc: '2.0', id, result });
const run = (type, outcome = 'passed', evidence = 'The matching case passed its original failing step.') => ({
  report_type: type, report_name: `Latest ${type}`, outcome, evidence
});

async function runAnalysis(t, owner, options = {}) {
  const env = {
    AALAM_MCP_URL: endpoint,
    AALAM_MCP_ANALYSIS_TOOL: 'analyse_test_case',
    AALAM_MCP_REPORT_TYPES: options.reportTypes || 'Default,RB,DB',
    AALAM_MCP_BEARER_TOKEN: 'test-token'
  };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    if (options.unconfigured) delete process.env[name];
    else process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const calls = [];
  const result = await runApi({
    method: 'POST',
    path,
    ...(options.unauthenticated ? { user: null } : {}),
    crmFetch: async (url, request) => {
      const address = new URL(url);
      if (address.pathname === '/crm/v8/Bugs/123') {
        assert.equal(request.method, undefined);
        return Response.json({ data: [{
          id: '123',
          Owner: owner,
          Unique_ID_1: options.missingUniqueId ? '' : 'CASE-456',
          Failure_ID: 'FAIL-789',
          Report_Name: 'TB509_RB_3'
        }] });
      }
      if (address.pathname === '/crm/v8/users') {
        return Response.json({ users: [{ id: 'crm-owner', email: 'vishwa@example.com' }] });
      }
      assert.equal(address.href, endpoint);
      calls.push({ method: request.method, body: request.body && JSON.parse(request.body), headers: { ...request.headers } });
      assert.equal(request.headers.Authorization, 'Bearer test-token');
      if (request.method === 'DELETE') return new Response(null, { status: 204 });

      const { id, method } = JSON.parse(request.body);
      if (method === 'initialize') {
        return new Response(reply(id, { protocolVersion: '2025-06-18' }), { headers: { 'Mcp-Session-Id': 'test-session' } });
      }
      if (method === 'notifications/initialized') return new Response(null, { status: 202 });
      assert.equal(method, 'tools/call');
      const result = options.toolError
        ? { isError: true, content: [{ type: 'text', text: 'private upstream diagnostic' }] }
        : {
          structuredContent: {
            analysis: 'The reported step failed with an unexpected row count.',
            original_failure: options.originalFailure,
            runs: options.runs || [run('Default'), run('RB', 'progressed_past_original_step'), run('DB')]
          }
        };
      return new Response(`event: message\r\ndata: ${reply(id, result)}\r\n\r\n`, {
        headers: { 'Content-Type': 'text/event-stream' }
      });
    }
  });
  return { ...result, calls };
}

test('Restriction analysis uses the verified CRM case and failure identifiers and compares latest reports', async t => {
  const { body, status, writes, calls } = await runAnalysis(t, { id: 'crm-owner' });
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(body.verdict, 'NotReproduced');
  assert.match(body.analysis, /unexpected row count/);
  assert.deepEqual(body.runs.map(result => result.report_type), ['Default', 'RB', 'DB']);
  assert.deepEqual(writes, []);
  assert.deepEqual(calls.map(call => call.body?.method || call.method), [
    'initialize', 'notifications/initialized', 'tools/call', 'DELETE'
  ]);
  assert.equal(calls[2].headers['Mcp-Session-Id'], 'test-session');
  assert.equal(calls[2].headers['MCP-Protocol-Version'], '2025-06-18');
  const { name, arguments: { instructions, ...inputs } } = calls[2].body.params;
  assert.equal(name, 'analyse_test_case');
  assert.deepEqual(inputs, {
    unique_id: 'CASE-456',
    failure_id: 'FAIL-789',
    report_name: 'TB509_RB_3',
    report_types: ['Default', 'RB', 'DB']
  });
  for (const tool of ['getMethodDetails', 'getMethodRunHistory', 'get_report_failure_history', 'get_report_case_details']) {
    assert.ok(instructions.includes(tool));
  }
});

test('other CRM owners cannot trigger Aalam even if they share a display name', async t => {
  const { status, calls } = await runAnalysis(t, { id: 'other', name: 'Vishwa S' });
  assert.equal(status, 403);
  assert.deepEqual(calls, []);
});

test('Restriction analysis requires a Catalyst session', async t => {
  const { status, calls } = await runAnalysis(t, {}, { unauthenticated: true });
  assert.equal(status, 401);
  assert.deepEqual(calls, []);
});

test('Restriction analysis reports missing Aalam configuration', async t => {
  const { status, calls } = await runAnalysis(t, {}, { unconfigured: true });
  assert.equal(status, 503);
  assert.deepEqual(calls, []);
});

test('Aalam tool errors return a retryable message without exposing upstream details', async t => {
  const { status, body } = await runAnalysis(t, { email: 'vishwa@example.com' }, { toolError: true });
  assert.equal(status, 502);
  assert.match(body.error, /Try again/);
  assert.doesNotMatch(JSON.stringify(body), /private upstream diagnostic/);
});

test('a verified recurrence in a latest report establishes Reproduced despite gaps in other reports', async t => {
  const { status, body } = await runAnalysis(t, { id: 'crm-owner' }, {
    runs: [run('RB', 'reproduced', 'The same step returned the same Failure ID.')]
  });
  assert.equal(status, 200);
  assert.equal(body.verdict, 'Reproduced');
  assert.equal(body.runs.find(result => result.report_type === 'RB').outcome, 'reproduced');
  assert.equal(body.runs.find(result => result.report_type === 'DB').outcome, 'inconclusive');
});

test('an absent report or unsupported recurrence leaves the result Inconclusive', async t => {
  const { status, body } = await runAnalysis(t, { id: 'crm-owner' }, {
    runs: [run('Default'), run('RB', 'reproduced', '')]
  });
  assert.equal(status, 200);
  assert.equal(body.verdict, 'Inconclusive');
  assert.deepEqual(body.runs.map(result => result.outcome), ['passed', 'inconclusive', 'inconclusive']);
});

test('Restriction analysis returns case results, failure positions and case start times', async t => {
  const { status, body, calls } = await runAnalysis(t, { id: 'crm-owner' }, {
    runs: [
      { ...run('Default'), case_result: 'passed', case_start_time: '2026-12-12T02:46:36' },
      { ...run('RB', 'inconclusive'), case_result: 'failed', failure_position: 'before', case_start_time: '2026-12-12T03:14:15+05:30' },
      { ...run('DB', 'progressed_past_original_step'), case_result: 'failed', failure_position: 'after' }
    ]
  });
  assert.equal(status, 200);
  assert.equal(body.verdict, 'Inconclusive');
  assert.deepEqual(body.runs.map(({ case_result, failure_position, case_start_time }) => [
    case_result, failure_position, case_start_time
  ]), [
    ['passed', undefined, '2026-12-12T02:46:36'],
    ['failed', 'before', '2026-12-12T03:14:15+05:30'],
    ['failed', 'after', undefined]
  ]);
  assert.match(calls[2].body.params.arguments.instructions, /Use Case Starts/);
});

test('Restriction analysis checks TB when configured as a report type', async t => {
  const { status, body, calls } = await runAnalysis(t, { id: 'crm-owner' }, {
    reportTypes: 'Default,RB,TB',
    runs: [run('Default'), run('RB'), run('TB')]
  });
  assert.equal(status, 200);
  assert.equal(body.verdict, 'NotReproduced');
  assert.deepEqual(calls[2].body.params.arguments.report_types, ['Default', 'RB', 'TB']);
});

test('Restriction analysis exposes the short issue note and exact identifiers from CRM', async t => {
  const { status, body } = await runAnalysis(t, { id: 'crm-owner' }, {
    originalFailure: {
      note: 'The report showed no matching results.',
      url: 'https://aalam.example.test/reports/original',
      failure_id: 'generated-failure',
      unique_id: 'generated-case',
      file_refs: ['branch:Example.java:42']
    }
  });
  assert.equal(status, 200);
  assert.equal(body.failure_id, 'FAIL-789');
  assert.equal(body.unique_id, 'CASE-456');
  assert.deepEqual(body.original_failure, {
    note: 'The report showed no matching results.',
    url: 'https://aalam.example.test/reports/original'
  });
});

test('Restriction analysis identifies missing CRM fields without calling Aalam', async t => {
  const { status, body, calls } = await runAnalysis(t, { id: 'crm-owner' }, { missingUniqueId: true });
  assert.equal(status, 422);
  assert.match(body.error, /Unique ID/);
  assert.deepEqual(calls, []);
});
