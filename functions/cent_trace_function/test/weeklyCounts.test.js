'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi, OWNER_ZUID, OWNER_NAME } = require('./support/apiHarness');

test('weekly widgets separate investigated from actual fixes and exclude other owners, archives and dates', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  const before = new Date(start.getTime() - 86400000).toISOString().slice(0, 10);
  const future = new Date(new Date(`${today}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  const base = { owner_zuid: OWNER_ZUID, owner_name: OWNER_NAME, status: 'FIXED', is_archived: false, verified_date: today };
  const rows = [
    { ...base, category: 'AutomationCodeFix' },
    { ...base, category: 'AlreadyFixed_AI' },
    { ...base, category: 'PI_FiledBy_RT' },
    { ...base, category: 'NotReproducibleAI' },
    { ...base, category: 'AutomationCodeFix', owner_zuid: 'old-project-id', verified_date: start.toISOString().slice(0, 10) },
    { ...base, category: 'AutomationCodeFix', owner_zuid: 'other', owner_name: 'Other user' },
    { ...base, category: 'AutomationCodeFix', is_archived: true },
    { ...base, category: 'AutomationCodeFix', status: 'INVESTIGATING' },
    { ...base, category: 'AutomationCodeFix', verified_date: before },
    { ...base, category: 'AutomationCodeFix', verified_date: future }
  ];
  const result = await runApi({ method: 'GET', path: '/bugs/fixed-this-week', bugs: Object.fromEntries(rows.map((row, i) => [i, row])) });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body, { fixed_this_week: 5, actual_fixed_this_week: 3 });
});

test('weekly counts include more than 200 completed bugs', async () => {
  const verified_date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const bugs = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [i, {
    owner_zuid: OWNER_ZUID, status: 'FIXED', verified_date, category: 'AutomationCodeFix'
  }]));
  const result = await runApi({ method: 'GET', path: '/bugs/fixed-this-week', bugs });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { fixed_this_week: 205, actual_fixed_this_week: 205 });
});
