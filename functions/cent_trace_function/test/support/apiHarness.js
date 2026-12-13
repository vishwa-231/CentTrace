'use strict';

// Drives the real authenticated routes of handler.js (e.g. /bugs/complete,
// /bugs/classification) with a fake Catalyst SDK and a fake Data Store, so
// the production code path runs unmodified and no network or Catalyst
// access is needed. Companion to crmHarness.js, which only covers the
// unauthenticated /crm/notifications/webhook route.
const { Readable } = require('node:stream');

const OWNER_ZUID = 'z-owner';
const OWNER_NAME = 'Vishwa S';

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

const runApi = async ({
  method,
  path,
  body = {},
  bugs = {},
  longPending = [],
  sessions = {},
  rejectOrderedSessionQueries = false,
  rejectSessionQueries = false,
  profile = { role: 'ADMIN' },
  crmFetch,
  user = { zuid: OWNER_ZUID, user_id: OWNER_ZUID, name: OWNER_NAME, email: 'vishwa@example.com' }
}) => {
  const writes = [];

  const dataApp = {
    datastore: () => ({
      table: table => ({
        getIterableRows: async function* () {
          if (table === 'DebugSessions') {
            for (const [bug_id, rows] of Object.entries(sessions)) {
              yield* rows.map(row => ({ bug_id, ...row }));
            }
            return;
          }
          if (table === 'LongPendingBugs') {
            yield* longPending;
            return;
          }
          if (table !== 'Bugs') throw new Error(`Unexpected iterable table: ${table}`);
          yield* Object.values(bugs);
        },
        updateRow: async row => { writes.push({ table, op: 'update', row }); },
        insertRow: async row => { writes.push({ table, op: 'insert', row }); return { ROWID: '9999' }; }
      })
    }),
    zcql: () => ({
      executeZCQLQuery: async query => {
        if (/FROM UserProfiles/.test(query)) return profile ? [{ UserProfiles: { role: profile.role } }] : [];
        const bugMatch = query.match(/FROM Bugs WHERE ROWID = (\d+)/);
        if (bugMatch) {
          const bug = bugs[bugMatch[1]];
          return bug ? [{ Bugs: bug }] : [];
        }
        const sessionMatch = query.match(/FROM DebugSessions WHERE bug_id = (\d+)/);
        if (sessionMatch) {
          if (rejectSessionQueries || (rejectOrderedSessionQueries && /ORDER BY/i.test(query))) {
            throw new Error('Error occurred during query processing');
          }
          return (sessions[sessionMatch[1]] || []).map(session => ({ DebugSessions: session }));
        }
        throw new Error(`Unexpected ZCQL query in test: ${query}`);
      }
    })
  };
  const app = {
    userManagement: () => ({ getCurrentUser: async () => user }),
    connections: () => ({ getConnectionCredentials: async () => ({ headers: {} }) })
  };
  activeScenario = { app, dataApp };

  const payload = JSON.stringify(body);
  const req = Object.assign(Readable.from([payload]), { method, url: path });
  const response = {};
  const res = {
    writeHead: status => { response.status = status; },
    end: data => { response.body = JSON.parse(data); }
  };
  const originalFetch = global.fetch;
  try {
    if (crmFetch) global.fetch = crmFetch;
    await handler(req, res);
  } finally {
    global.fetch = originalFetch;
  }
  return { status: response.status, body: response.body, writes };
};

module.exports = { OWNER_ZUID, OWNER_NAME, runApi };
