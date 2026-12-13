'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { OWNER_ZUID, runApi } = require('./support/apiHarness');

const assertPauseSavesElapsedTime = async rejectSessionQueries => {
  const bugId = '20463000006264094';
  const runningId = '20463000006264096';
  const result = await runApi({
    method: 'POST',
    path: '/bugs/pause',
    body: { row_id: bugId, session_id: runningId, ended_at: '2026-12-08T06:15:05Z' },
    bugs: { [bugId]: { ROWID: bugId, owner_zuid: OWNER_ZUID, status: 'INVESTIGATING' } },
    sessions: {
      [bugId]: [
        { ROWID: runningId, session_status: 'RUNNING', started_at: '2026-12-08 06:14:00', CREATEDTIME: '2026-12-08 11:44:00', elapsed_seconds: '0' },
        { ROWID: '20463000006264095', session_status: 'PAUSED', CREATEDTIME: '2026-12-08 11:40:00', elapsed_seconds: '30' }
      ],
      '20463000006264097': [{ ROWID: '20463000006264098', session_status: 'PAUSED', elapsed_seconds: '1000' }]
    },
    rejectOrderedSessionQueries: true,
    rejectSessionQueries
  });

  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { row_id: bugId, paused: true, total_elapsed_seconds: 95 });
  assert.deepEqual(result.writes, [
    {
      table: 'DebugSessions',
      op: 'update',
      row: { ROWID: runningId, ended_at: '2026-12-08 06:15:05', elapsed_seconds: 65, session_status: 'PAUSED' }
    },
    { table: 'Bugs', op: 'update', row: { ROWID: bugId, total_elapsed_seconds: 95 } }
  ]);
};

test('pause saves the current segment and preserves prior time without ordering sessions in ZCQL', async () => {
  await assertPauseSavesElapsedTime(false);
});

test('pause falls back to paginated Data Store rows when the timer query fails', async () => {
  await assertPauseSavesElapsedTime(true);
});

test('pausing an already paused timer returns its saved state without ending another session', async () => {
  const bugId = '1001';
  const pausedSession = { ROWID: '2001', session_status: 'PAUSED', elapsed_seconds: '95' };
  const pause = sessions => runApi({
    method: 'POST',
    path: '/bugs/pause',
    body: { row_id: bugId, session_id: pausedSession.ROWID },
    bugs: { [bugId]: { ROWID: bugId, owner_zuid: OWNER_ZUID, status: 'INVESTIGATING', total_elapsed_seconds: '95' } },
    sessions: { [bugId]: sessions }
  });

  const alreadyPaused = await pause([pausedSession]);
  assert.equal(alreadyPaused.status, 200);
  assert.deepEqual(alreadyPaused.body, { row_id: bugId, paused: true, total_elapsed_seconds: 95 });
  assert.deepEqual(alreadyPaused.writes, []);

  const alreadyResumed = await pause([pausedSession, { ROWID: '2002', session_status: 'RUNNING' }]);
  assert.equal(alreadyResumed.status, 409);
  assert.deepEqual(alreadyResumed.writes, []);
});
