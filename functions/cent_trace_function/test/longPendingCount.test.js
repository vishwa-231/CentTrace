'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { OWNER_NAME, OWNER_ZUID, runApi } = require('./support/apiHarness');

const longPending = Array.from({ length: 205 }, (_, index) => ({
  failure_id: `failure-${index}`,
  owner_name: index === 204 ? 'Another Owner' : OWNER_NAME,
  CREATEDTIME: new Date(Date.UTC(2026, 11, 10, 0, index)).toISOString()
}));

test('the Long Pending list returns all Failure IDs beyond 200, newest first', async () => {
  const result = await runApi({ method: 'GET', path: '/long-pending', longPending });
  assert.equal(result.status, 200);
  assert.equal(result.body.bugs.length, 205);
  assert.equal(result.body.bugs[0].failure_id, 'failure-204');
  assert.equal(result.body.bugs.at(-1).failure_id, 'failure-0');
});

test('the complete Long Pending list preserves owner scope and occurrence counts', async () => {
  const result = await runApi({
    method: 'GET',
    path: '/long-pending',
    profile: { role: 'STANDARD' },
    longPending,
    bugs: {
      1: { failure_id: 'failure-203', owner_zuid: OWNER_ZUID },
      2: { failure_id: 'failure-203', owner_name: OWNER_NAME },
      3: { failure_id: 'failure-203', owner_name: 'Another Owner' }
    }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.bugs.length, 204);
  assert.ok(result.body.bugs.every(bug => bug.owner_name === OWNER_NAME));
  assert.equal(result.body.bugs[0].failure_id, 'failure-203');
  assert.equal(result.body.bugs[0].occurrence_count, 2);
});
