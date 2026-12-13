'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi } = require('./support/apiHarness');

const bug = (id, name = `Bug ${id}`, owner = 'owner') => ({
  id, Name: name, Owner: { id: owner, name: owner === 'owner' ? 'Vishwa S' : 'Another user' }
});

const scan = async pages => {
  const requests = [];
  const result = await runApi({
    method: 'GET', path: '/crm/restrictions',
    crmFetch: async url => {
      const request = new URL(url);
      if (request.pathname.endsWith('/users')) {
        return { ok: true, status: 200, json: async () => ({ users: [{ id: 'owner', email: 'vishwa@example.com', full_name: 'Vishwa S' }] }) };
      }
      assert.equal(request.searchParams.get('cvid'), '1034369000840611390');
      requests.push(request.searchParams);
      const page = pages[requests.length - 1];
      assert.ok(page, 'unexpected extra CRM page request');
      return { ok: true, status: 200, json: async () => page };
    }
  });
  return { ...result, requests };
};

test('overlapping CRM pages load every unique owner bug once and follow the next token', async () => {
  const result = await scan([
    { data: [bug('1'), bug('2')], info: { count: 2, more_records: true, next_page_token: 'next' } },
    { data: [bug('2', 'Updated bug'), bug('3'), bug('4', 'Other bug', 'other')], info: { count: 3, more_records: false } }
  ]);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(result.body.bugs.map(row => row.id), ['1', '2', '3']);
  assert.equal(result.body.bugs.find(row => row.id === '2').name, 'Updated bug');
  assert.equal(result.body.owner_record_count, 3);
  assert.equal(result.body.crm_view_record_count, 4);
  assert.equal(result.body.crm_batch_count, 2);
  assert.equal(result.requests[0].get('page'), '1');
  assert.equal(result.requests[1].get('page_token'), 'next');
  assert.equal(result.requests[1].has('page'), false);
});

test('overlap does not stop pagination before later new records arrive', async () => {
  const result = await scan([
    { data: [bug('1')], info: { count: 1, more_records: true, next_page_token: 'second' } },
    { data: [bug('1')], info: { count: 1, more_records: true, next_page_token: 'third' } },
    { data: [bug('2')], info: { count: 1, more_records: false } }
  ]);
  assert.equal(result.status, 200);
  assert.equal(result.body.owner_record_count, 2);
  assert.equal(result.requests.length, 3);
});

test('repeated pagination tokens still reject a looping scan', async () => {
  const result = await scan([
    { data: [bug('1')], info: { more_records: true, next_page_token: 'same' } },
    { data: [bug('1')], info: { more_records: true, next_page_token: 'same' } }
  ]);
  assert.equal(result.status, 502);
  assert.match(result.body.error, /repeated a Restriction page token/);
});

test('incomplete batches and missing IDs still fail visibly', async () => {
  for (const page of [
    { data: [bug('1')], info: { count: 2, more_records: false } },
    { data: [bug('')], info: { count: 1, more_records: false } },
    { data: [bug('1')], info: { count: 1, more_records: true } }
  ]) {
    const result = await scan([page]);
    assert.equal(result.status, 502, JSON.stringify(result.body));
  }
});
