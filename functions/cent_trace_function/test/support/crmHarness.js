'use strict';

// Drives the real POST /crm/notifications/webhook route of handler.js with a
// fake Catalyst SDK, a fake CRM (global fetch) and a fake Data Store, so the
// production code path runs unmodified and no network or Catalyst access is
// needed.
const { Readable } = require('node:stream');

const RECORD_ID = '1034369000000000001';
const TOKEN = 'test-webhook-token';
const BUG_ROWID = '9001';
const COMPLETED_AT = Date.parse('2026-10-31T10:30:00Z');

let activeScenario = null;
const sdkPath = require.resolve('zcatalyst-sdk-node');
require.cache[sdkPath] = {
  id: sdkPath,
  filename: sdkPath,
  loaded: true,
  exports: {
    initialize: (_req, options) => (options?.scope === 'admin' ? activeScenario.dataApp : activeScenario.app)
  }
};
const handler = require('../../handler');

const trackingRow = (status, extra = {}) => ({
  Automation_Bug_Status: status,
  Modified_Time: new Date(COMPLETED_AT).toISOString(),
  Parent_Id: { id: RECORD_ID },
  ...extra
});

const crmRecord = ({ name = 'TB509 - The data-zcqa value changed', rows = [], topStatus, layout, owner, extra = {} } = {}) => ({
  id: RECORD_ID,
  Modified_Time: new Date(COMPLETED_AT).toISOString(),
  Name: name,
  Feature_Name: 'ZKS UI Enhancements',
  FailureID: 'FAIL-1',
  Owner: owner || { name: 'Vishwa S', id: '111' },
  ...(topStatus ? { Automation_Bug_Status: topStatus } : {}),
  ...(layout ? { $layout: { name: layout } } : {}),
  Bug_Tracking: rows,
  ...extra
});

const trackedBug = (extra = {}) => ({
  ROWID: BUG_ROWID,
  bug_link: `https://crm.zoho.in/crm/org60000/tab/CustomModule2/${RECORD_ID}`,
  owner_zuid: 'z-owner',
  owner_name: 'Vishwa S',
  status: 'INVESTIGATING',
  ...extra
});

const runWebhook = async ({
  records,
  tracked = [trackedBug()],
  trackedAfterWait = tracked,
  recordsAfterWait = records,
  closedTracked = [],
  sessions = {},
  changesetLookups = [[]],
  changesetInsertFails = false,
  changed = ['Automation_Bug_Status'],
  token = TOKEN,
  body: bodyOverrides = {}
}) => {
  const writes = [];
  const fetchCalls = [];
  const waits = [];
  let fetchIndex = 0;
  let changesetCall = 0;

  const dataApp = {
    datastore: () => ({
      table: table => ({
        updateRow: async row => { writes.push({ table, op: 'update', row }); },
        insertRow: async row => {
          if (table === 'AutomationChangesets' && changesetInsertFails) throw new Error('duplicate changeset');
          writes.push({ table, op: 'insert', row });
        }
      })
    }),
    zcql: () => ({
      executeZCQLQuery: async query => {
        if (/FROM Bugs WHERE status = 'INVESTIGATING'/.test(query)) return (waits.length ? trackedAfterWait : tracked).map(bug => ({ Bugs: bug }));
        if (/FROM Bugs WHERE status = 'FIXED' AND category = 'ChangedToAnotherAD'/.test(query)) {
          return closedTracked.map(bug => ({ Bugs: bug }));
        }
        const sessionMatch = query.match(/FROM DebugSessions WHERE bug_id = (\d+)/);
        if (sessionMatch) return (sessions[sessionMatch[1]] || []).map(session => ({ DebugSessions: session }));
        if (/FROM AutomationChangesets/.test(query)) {
          const lookup = changesetLookups[Math.min(changesetCall, changesetLookups.length - 1)];
          changesetCall += 1;
          return lookup.map(row => ({ AutomationChangesets: row }));
        }
        throw new Error(`Unexpected ZCQL query in test: ${query}`);
      }
    })
  };
  const app = { connections: () => ({ getConnectionCredentials: async () => ({ headers: { Authorization: 'test' } }) }) };
  activeScenario = { app, dataApp };

  const realFetch = global.fetch;
  const realSetTimeout = global.setTimeout;
  const realEnv = {};
  for (const key of ['CRM_NOTIFICATION_TOKEN', 'CRM_NOTIFICATION_URL', 'CRM_NOTIFICATION_CHANNEL_ID']) realEnv[key] = process.env[key];
  process.env.CRM_NOTIFICATION_TOKEN = TOKEN;
  delete process.env.CRM_NOTIFICATION_URL;
  delete process.env.CRM_NOTIFICATION_CHANNEL_ID;
  global.fetch = async url => {
    fetchCalls.push(String(url));
    const available = waits.length ? recordsAfterWait : records;
    const record = available[Math.min(fetchIndex, available.length - 1)];
    fetchIndex += 1;
    return { status: 200, ok: true, json: async () => ({ data: [record] }) };
  };
  // Expose the post-delay CRM snapshot without waiting in real time.
  global.setTimeout = (callback, ms, ...args) => {
    waits.push(ms);
    return realSetTimeout(callback, 0, ...args);
  };

  const payload = JSON.stringify({
    token,
    ids: [RECORD_ID],
    affected_fields: [{ [RECORD_ID]: changed }],
    server_time: COMPLETED_AT,
    ...bodyOverrides
  });
  const req = Object.assign(Readable.from([payload]), { method: 'POST', url: '/crm/notifications/webhook' });
  const response = {};
  const res = {
    writeHead: status => { response.status = status; },
    end: data => { response.body = JSON.parse(data); }
  };
  try {
    await handler(req, res);
  } finally {
    global.fetch = realFetch;
    global.setTimeout = realSetTimeout;
    for (const [key, value] of Object.entries(realEnv)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  return { status: response.status, body: response.body, writes, fetchCalls, waits };
};

const bugUpdate = writes => writes.filter(write => write.table === 'Bugs' && write.op === 'update').map(write => write.row);

module.exports = { RECORD_ID, BUG_ROWID, COMPLETED_AT, trackingRow, crmRecord, trackedBug, runWebhook, bugUpdate };
