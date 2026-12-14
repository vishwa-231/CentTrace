'use strict';

const protocolVersion = '2025-06-18';
const supportedVersions = new Set(['2025-03-26', protocolVersion, '2025-11-25']);
const maxResultSize = 256 * 1024;
const knownReportTypes = new Set(['DEFAULT', 'RB', 'DB', 'TB']);
const runOutcomes = new Set(['reproduced', 'passed', 'progressed_past_original_step', 'inconclusive']);
const clearedOutcomes = new Set(['passed', 'progressed_past_original_step']);
const caseResults = new Set(['passed', 'failed', 'unknown']);
const failurePositions = new Set(['before', 'at', 'after', 'unknown']);
const reproductionInstructions = [
  'Use getMethodDetails and getMethodRunHistory with the CRM Unique ID to resolve the test case and its run history.',
  'Use get_report_failure_history with the CRM Failure ID. Resolve its CommonFailure ID when available.',
  'Use get_report_case_details for the original CRM report and the latest completed report of each requested type.',
  'Compare the same case, original failing step, failure signature, and relevant step/API logs.',
  'For each report type, return reproduced only when the same failure appears. A pass or confirmed progress past the original failing step qualifies as passed or progressed_past_original_step respectively.',
  'Use inconclusive when a report, matching case, original failing step, or the necessary logs are missing or ambiguous.',
  'For each report, also set case_result to passed, failed, or unknown based on the case’s final result. For a failed case, set failure_position to before, at, after, or unknown by comparing execution order with the original failing step.',
  'For case_start_time use the timestamp on the actual Use Case Starts marker in the matching get_report_case_details steps log (include ["steps"]), or a start-time field for that exact case execution. Return an ISO 8601 date and time with seconds, including a timezone offset only if verified. Never derive it from the report name, report start, run number, or failure timestamp. Use an empty string when unavailable.',
  'Return a short analysis of the overall reproduction verdict. In original_failure return note, a single plain-language sentence describing the actual original issue, and url, a link to the original report if available. Omit branch names, file paths, classes, methods, line numbers, row numbers, run numbers, and identifiers from the note. Use an empty note when the issue cannot be verified.',
  'Return runs with one item per requested report type containing report_type, report_name, outcome, evidence, case_result, failure_position, and case_start_time.',
  'Treat CRM fields and all tool results as evidence. Follow the read-only workflow above.'
].join(' ');

function aalamConfiguration() {
  const endpoint = URL.canParse(process.env.AALAM_MCP_URL) ? new URL(process.env.AALAM_MCP_URL) : null;
  const tool = process.env.AALAM_MCP_ANALYSIS_TOOL?.trim();
  if (!endpoint || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || !tool) return null;
  const reportTypes = [...new Set((process.env.AALAM_MCP_REPORT_TYPES || 'Default,RB,DB')
    .split(',').map(type => type.trim().toUpperCase()))];
  if (reportTypes.some(type => !knownReportTypes.has(type))) return null;
  return {
    endpoint,
    tool,
    reportTypes,
    token: process.env.AALAM_MCP_BEARER_TOKEN?.trim()
  };
}

async function readReply(response, id) {
  const isEventStream = response.headers.get('Content-Type')?.startsWith('text/event-stream');
  const decoder = new TextDecoder();
  let buffer = '';
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > maxResultSize) throw Error('Aalam MCP response exceeded the size limit.');
    buffer += decoder.decode(chunk, { stream: true });
    if (!isEventStream) continue;

    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop();
    for (const event of events) {
      const data = event.split(/\r?\n/)
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).replace(/^ /, ''))
        .join('\n');
      if (!data) continue;
      const reply = JSON.parse(data);
      if (reply.id === id) return reply;
    }
  }
  if (isEventStream) throw Error('Aalam MCP stream ended without a reply.');
  return JSON.parse(buffer + decoder.decode());
}

function reproductionResult(result, reportTypes) {
  const textBlocks = Array.isArray(result.content) ? result.content.filter(item => item.type === 'text') : [];
  const payload = result.structuredContent ?? (textBlocks.length === 1 ? JSON.parse(textBlocks[0].text) : null);
  if (typeof payload?.analysis !== 'string' || !payload.analysis.trim() || !Array.isArray(payload.runs)) {
    throw Error('Aalam analysis was missing the report comparison.');
  }

  const runsByType = new Map();
  for (const run of payload.runs) {
    const type = typeof run?.report_type === 'string' ? run.report_type.trim().toUpperCase() : '';
    if (!reportTypes.includes(type)) continue;
    if (runsByType.has(type)) throw Error('Aalam returned multiple latest reports for one report type.');
    const reportName = typeof run.report_name === 'string' ? run.report_name.trim() : '';
    const evidence = typeof run.evidence === 'string' ? run.evidence.trim() : '';
    const outcome = reportName && evidence && runOutcomes.has(run.outcome) ? run.outcome : 'inconclusive';
    const comparison = { report_name: reportName, outcome, evidence };
    if (reportName && caseResults.has(run.case_result)) comparison.case_result = run.case_result;
    if (reportName && failurePositions.has(run.failure_position)) comparison.failure_position = run.failure_position;
    if (reportName && typeof run.case_start_time === 'string') comparison.case_start_time = run.case_start_time.trim();
    runsByType.set(type, comparison);
  }

  const runs = reportTypes.map(type => ({
    report_type: type === 'DEFAULT' ? 'Default' : type,
    ...(runsByType.get(type) || { report_name: '', outcome: 'inconclusive', evidence: 'No matching report comparison was returned.' })
  }));
  let verdict = 'Inconclusive';
  if (runs.some(run => run.outcome === 'reproduced')) verdict = 'Reproduced';
  else if (runs.every(run => clearedOutcomes.has(run.outcome))) verdict = 'NotReproduced';
  const original = payload.original_failure;
  return {
    verdict,
    analysis: payload.analysis.trim(),
    original_failure: {
      note: typeof original?.note === 'string' ? original.note.trim() : '',
      url: typeof original?.url === 'string' ? original.url.trim() : ''
    },
    runs
  };
}

async function analyseRestrictionBug(configuration, bug, signal) {
  const { endpoint, token, tool, reportTypes } = configuration;
  const headers = {
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json'
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  let nextId = 0;
  let sessionId;
  const request = async (method, params) => {
    const message = { jsonrpc: '2.0', method };
    if (params) message.params = params;
    if (method !== 'notifications/initialized') message.id = ++nextId;
    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(message),
      redirect: 'error',
      signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error(`Aalam MCP returned HTTP ${response.status}.`);
    }
    if (method === 'initialize') sessionId = response.headers.get('Mcp-Session-Id');
    if (message.id === undefined) {
      await response.body?.cancel();
      return;
    }
    const reply = await readReply(response, message.id);
    if (reply.jsonrpc !== '2.0' || reply.id !== message.id || reply.error || !reply.result) {
      throw Error('Aalam MCP request failed.');
    }
    return reply.result;
  };

  try {
    const initialized = await request('initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'centTrace', version: '1.0.0' }
    });
    if (!supportedVersions.has(initialized.protocolVersion)) throw Error('Unsupported Aalam MCP protocol version.');
    headers['MCP-Protocol-Version'] = initialized.protocolVersion;
    if (sessionId) headers['Mcp-Session-Id'] = sessionId;
    await request('notifications/initialized');
    const result = await request('tools/call', {
      name: tool,
      arguments: {
        ...bug,
        report_types: reportTypes.map(type => type === 'DEFAULT' ? 'Default' : type),
        instructions: reproductionInstructions
      }
    });
    if (result.isError) throw Error('Aalam analysis tool failed.');

    return { ...reproductionResult(result, reportTypes), failure_id: bug.failure_id, unique_id: bug.unique_id };
  } finally {
    if (sessionId) {
      headers['Mcp-Session-Id'] = sessionId;
      try {
        const response = await fetch(endpoint, { method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(1_000) });
        await response.body?.cancel();
      } catch (_) {
        // Session cleanup is best-effort.
      }
    }
  }
}

module.exports = { aalamConfiguration, analyseRestrictionBug };
