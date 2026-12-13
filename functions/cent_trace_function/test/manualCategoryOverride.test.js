'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OWNER_ZUID, OWNER_NAME, runApi } = require('./support/apiHarness');

const NEW_CASE_TITLE = 'TB510_DB_2 - NBX - Automated (PREMIUM-DAILY)NEW CASE BREAKAGE';

const investigatingBug = (overrides = {}) => ({
  ROWID: '9001',
  bug_title: NEW_CASE_TITLE,
  owner_zuid: OWNER_ZUID,
  owner_name: OWNER_NAME,
  status: 'INVESTIGATING',
  total_elapsed_seconds: 0,
  ...overrides
});

const runningSession = { ROWID: '5001', started_at: '2026-11-25 10:00:00', elapsed_seconds: 0, session_status: 'RUNNING' };

test('completing a NEW CASE BREAKAGE bug forces NEW_CASE Bug even if a different category was picked', async () => {
  const result = await runApi({
    method: 'POST',
    path: '/bugs/complete',
    body: { row_id: '9001', category: 'PI_Filed_via_Prediction', assigned_user_name: 'Someone', assigned_user_zuid: '42' },
    bugs: { 9001: investigatingBug() },
    sessions: { 9001: [runningSession] }
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.category, 'NEW_CASE Bug');
  const update = result.writes.find(write => write.table === 'Bugs' && write.op === 'update').row;
  assert.equal(update.category, 'NEW_CASE Bug');
  assert.equal(update.assigned_user_name, '');
  assert.equal(update.assigned_user_zuid, '');
});

test('completing a MissedRows/ZeroRows bug forces that category the same way', async () => {
  const missedRows = await runApi({
    method: 'POST',
    path: '/bugs/complete',
    body: { row_id: '9001', category: 'PI_FiledBy_RT' },
    bugs: { 9001: investigatingBug({ bug_title: 'TB507_DB_4_MissedRows' }) },
    sessions: { 9001: [runningSession] }
  });
  assert.equal(missedRows.body.category, 'MissedRows');

  const zeroRows = await runApi({
    method: 'POST',
    path: '/bugs/complete',
    body: { row_id: '9001', category: 'PI_FiledBy_RT' },
    bugs: { 9001: investigatingBug({ bug_title: 'TB507 Zero Rows check' }) },
    sessions: { 9001: [runningSession] }
  });
  assert.equal(zeroRows.body.category, 'ZeroRows');
});

test('completing a plain bug keeps the manually chosen category', async () => {
  const result = await runApi({
    method: 'POST',
    path: '/bugs/complete',
    body: { row_id: '9001', category: 'PI_Filed_via_Prediction' },
    bugs: { 9001: investigatingBug({ bug_title: 'TB511_DB_1 - NBX - Automated (PREMIUM-DAILY)' }) },
    sessions: { 9001: [runningSession] }
  });
  assert.equal(result.body.category, 'PI_Filed_via_Prediction');
});

test('manually re-classifying a closed NEW CASE BREAKAGE bug cannot override its forced category', async () => {
  const result = await runApi({
    method: 'POST',
    path: '/bugs/classification',
    body: { row_id: '9001', category: 'PI_Filed_via_Prediction', assigned_user_name: 'Someone', assigned_user_zuid: '42' },
    bugs: { 9001: investigatingBug({ status: 'FIXED', category: 'NEW_CASE Bug' }) }
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.category, 'NEW_CASE Bug');
  assert.equal(result.body.assigned_user_name, '');
  const update = result.writes.find(write => write.table === 'Bugs' && write.op === 'update').row;
  assert.equal(update.category, 'NEW_CASE Bug');
});

test('manually re-classifying a plain closed bug still honours the picked category', async () => {
  const result = await runApi({
    method: 'POST',
    path: '/bugs/classification',
    body: { row_id: '9001', category: 'NotReproducibleAI' },
    bugs: { 9001: investigatingBug({ bug_title: 'TB511_DB_1 - NBX - Automated (PREMIUM-DAILY)', status: 'FIXED', category: 'Uncategorized' }) }
  });
  assert.equal(result.body.category, 'NotReproducibleAI');
});
