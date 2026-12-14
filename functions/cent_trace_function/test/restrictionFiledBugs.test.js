'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { runApi } = require('./support/apiHarness');

const path = '/crm/restrictions/123/filed-bugs';
const owner = { email: 'vishwa@example.com' };
const record = (id, fields = {}) => ({
  id, Owner: owner, FailureID: 'prefix-FAIL_42', Unique_ID: 'case 36966; case 222',
  Layout: { name: 'Release Build Bugs' }, Status: 'Reopen', ...fields
});

function configureView(id) {
  const previous = process.env.CRM_RELEASE_BUILD_BUGS_VIEW_ID;
  if (id) process.env.CRM_RELEASE_BUILD_BUGS_VIEW_ID = id;
  else delete process.env.CRM_RELEASE_BUILD_BUGS_VIEW_ID;
  return () => {
    if (previous === undefined) delete process.env.CRM_RELEASE_BUILD_BUGS_VIEW_ID;
    else process.env.CRM_RELEASE_BUILD_BUGS_VIEW_ID = previous;
  };
}

const sourceRecord = fields => Response.json({
  data: [record('123', { FailureID: 'FAIL_42', Unique_ID: '36966', ...fields })]
});

test('filed bugs mirrors the CRM filters and retains active and past filings across view pages', async t => {
  t.after(configureView('987'));
  const pageTokens = [];
  const result = await runApi({
    method: 'GET', path,
    crmFetch: async (url, request) => {
      const address = new URL(url);
      assert.equal(request.method, undefined);
      if (address.pathname.endsWith('/123')) return sourceRecord();
      assert.equal(address.pathname, '/crm/v8/Bugs');
      assert.equal(address.searchParams.get('cvid'), '987');
      const token = address.searchParams.get('page_token');
      pageTokens.push(token);
      if (token) {
        return Response.json({
          data: [record('234', { Status: 'To be tested', Bug_Key: 'ZCRM-234' }), record('567', { Status: 'Duplicate Issue' })],
          info: { more_records: false, count: 2 }
        });
      }
      return Response.json({
        data: [
          record('123'), record('234'),
          record('345', { FailureID: 'FAIL_43' }),
          record('346', { Unique_ID: '12345' }),
          record('347', { Layout: 'Restriction Bugs' })
        ],
        info: { more_records: true, count: 5, next_page_token: 'page-2' }
      });
    }
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(pageTokens, [null, 'page-2']);
  assert.deepEqual(result.body.records.map(({ id, key, status, active }) => ({ id, key, status, active })), [
    { id: '234', key: 'ZCRM-234', status: 'To be tested', active: true },
    { id: '567', key: '', status: 'Duplicate Issue', active: false }
  ]);
  assert.deepEqual(result.writes, []);
});

test('filed bugs rejects access before searching for matches on a bug assigned to someone else', async () => {
  const result = await runApi({
    method: 'GET', path,
    crmFetch: async url => {
      assert.equal(new URL(url).pathname, '/crm/v8/Bugs/123');
      return sourceRecord({ Owner: { email: 'another@example.com' } });
    }
  });
  assert.equal(result.status, 403);
});

test('filed bugs distinguishes a missing CRM search grant from a search with no matches', async t => {
  t.after(configureView(''));
  const result = await runApi({
    method: 'GET', path,
    crmFetch: async url => {
      const address = new URL(url);
      if (address.pathname.endsWith('/123')) return sourceRecord();
      assert.equal(address.pathname, '/crm/v8/Bugs/search');
      assert.equal(address.searchParams.get('criteria'), '(FailureID:equals:FAIL_42)');
      return Response.json({ code: 'OAUTH_SCOPE_MISMATCH' }, { status: 401 });
    }
  });
  assert.equal(result.status, 502);
  assert.match(result.body.error, /ZohoSearch\.securesearch\.READ/);
});
