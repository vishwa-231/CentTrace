'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { RECORD_ID, BUG_ROWID, COMPLETED_AT, trackingRow, crmRecord, trackedBug, runWebhook, bugUpdate } = require('./support/crmHarness');

const NEW_CASE_SUBJECT = 'TB508_RB_3 - Recommendation - Automated (PREMIUM-RELEASE)NEW CASE BREAKAGE';
const reporter = (name, id) => ({ Automation_Bug_Reporter: { name, id } });

// Runs one webhook delivery and returns the derived category plus what was
// persisted on the tracked bug.
const categorize = async options => {
  const result = await runWebhook(options);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const [update] = bugUpdate(result.writes);
  return { ...result, category: result.body.results?.[0]?.category ?? null, update };
};

test('a later Fixed is not overridden by an older Product Issue row (TB508/TB509 regression)', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({
      rows: [
        trackingRow('Fixed', { id: '4' }),
        trackingRow('Open', { id: '3' }),
        trackingRow('Product Issue', { id: '2', ...reporter('Karthik B', '555') }),
        trackingRow('Product Issue', { id: '1', ...reporter('Karthik B', '555') })
      ]
    })]
  });
  assert.equal(category, 'AutomationCodeFix');
  assert.equal(update.assigned_user_name, '');
});

test('a Product Issue that is the latest transition still wins over an older Fixed', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Product Issue', { id: '2', ...reporter('Karthik B', '555') }), trackingRow('Fixed', { id: '1' })] })]
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Karthik B');
  assert.equal(update.assigned_user_zuid, '555');
});

test('Product Issue from a prediction reporter is PI_Filed_via_Prediction with no assignee', async () => {
  for (const name of ['GokulRaj R', 'Vikas H A', 'Balakrishnan K']) {
    const { category, update } = await categorize({
      records: [crmRecord({ rows: [trackingRow('Product Issue', reporter(name, '777'))] })]
    });
    assert.equal(category, 'PI_Filed_via_Prediction', name);
    assert.equal(update.assigned_user_name, '', name);
    assert.equal(update.assigned_user_zuid, '', name);
  }
});

test('Map Existing Product Bug maps exactly like Product Issue', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Map Existing Product Bug', reporter('Karthik B', '555'))] })]
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Karthik B');
});

test('Aalam Product Bug closes the original timer using the reporter mapping', async () => {
  for (const [name, expected, assignee] of [
    ['Karthik B', 'PI_FiledBy_RT', 'Karthik B'],
    ['Gokulraj R', 'PI_Filed_via_Prediction', '']
  ]) {
    const { category, update, body } = await categorize({
      records: [crmRecord({ rows: [trackingRow('Open')] })],
      recordsAfterWait: [crmRecord({ rows: [trackingRow('Product Bug', reporter(name, '555'))] })],
      changed: ['Bug_Tracking']
    });
    assert.equal(category, expected);
    assert.equal(update.status, 'FIXED');
    assert.equal(update.assigned_user_name, assignee);
    assert.equal(body.completed, 1);
  }
});

test('Product Issue falls back to the top-level reporter when the row has none', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Product Issue')], extra: reporter('Meena S', '888') })]
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Meena S');
  assert.equal(update.assigned_user_zuid, '888');
});

for (const [status, expected] of [
  ['Not Reproducible AI', 'NotReproducibleAI'],
  ['Not Repro AI', 'NotReproducibleAI'],
  ['Not Reproducible PI', 'NotReproduciblePI'],
  ['Account Specific Issue', 'Account Specific Issue'],
  ['Account Specific', 'Account Specific Issue'],
  ['Aalam Issue', 'AalamsIssue'],
  ["Aalam's Issue", 'AalamsIssue'],
  ['Dependency Service', 'OtherDependencyIssues'],
  ['Closed', 'Uncategorized'],
  ['Resolved', 'Uncategorized'],
  ['Closed - Duplicate', 'Uncategorized']
]) {
  test(`CRM outcome "${status}" is categorized as ${expected}`, async () => {
    const { category, update, body } = await categorize({
      records: [crmRecord({ rows: [trackingRow(status)] })]
    });
    assert.equal(category, expected);
    assert.equal(update.status, 'FIXED');
    assert.equal(update.assigned_user_name, '');
    assert.equal(body.completed, 1);
  });
}

test('Dependency Service and Not Reproducible PI store the dependency service name in its own column', async () => {
  for (const status of ['Dependency Service', 'Not Reproducible PI']) {
    const { update } = await categorize({
      records: [crmRecord({ rows: [trackingRow(status)], extra: { Dependency_Service_Name: 'Zia Service' } })]
    });
    assert.equal(update.dependency_service_name, 'Zia Service', status);
    assert.equal(update.assigned_user_name, '', status);
  }
});

test('a dependency service name is not written for other outcomes', async () => {
  const { update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Dependency_Service_Name: 'Zia Service' } })]
  });
  assert.equal('dependency_service_name' in update, false);
});

test('Not Reproducible AI together with an owner change is a ChangedToAnotherAD handoff', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Not Reproducible AI')], owner: { name: 'Akshaya J', id: '222' } })],
    changed: ['Owner']
  });
  assert.equal(category, 'ChangedToAnotherAD');
  assert.equal(update.assigned_user_name, 'Akshaya J');
  assert.equal(update.assigned_user_zuid, '222');
});

test('a bug already closed as ChangedToAnotherAD is reclassified once a later edit shows the real Product Issue conversion (TB511_HB regression)', async () => {
  // The owner move and the actual Product Issue conversion can arrive as two
  // separate CRM saves further apart than the retry window above (observed
  // on TB511_HB): the bug was already closed FIXED/ChangedToAnotherAD by the
  // time CRM's later "Product Issue" edit notification came in, so the
  // INVESTIGATING-only query would never see it again without this check.
  const { category, update, body } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Product Issue', reporter('Karthik B', '555'))] })],
    tracked: [],
    closedTracked: [trackedBug({ status: 'FIXED', category: 'ChangedToAnotherAD' })]
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Karthik B');
  assert.equal(update.assigned_user_zuid, '555');
  assert.equal(body.results[0].reclassified, true);
});

test('a bug already closed as ChangedToAnotherAD reclassifies to PI_Filed_via_Prediction for a prediction reporter', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Map Existing Product Bug', reporter('Gokulraj R', '777'))] })],
    tracked: [],
    closedTracked: [trackedBug({ status: 'FIXED', category: 'ChangedToAnotherAD' })]
  });
  assert.equal(category, 'PI_Filed_via_Prediction');
  assert.equal(update.assigned_user_name, '');
  assert.equal(update.assigned_user_zuid, '');
});

test('a ChangedToAnotherAD bug stays untouched when the later edit is not actually a Product Issue conversion', async () => {
  const result = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    tracked: [],
    closedTracked: [trackedBug({ status: 'FIXED', category: 'ChangedToAnotherAD' })]
  });
  assert.equal(result.update, undefined);
  assert.equal(result.body.updated, 0);
});

test('Fixed without a changeset is AutomationCodeFix', async () => {
  const { category, writes } = await categorize({ records: [crmRecord({ rows: [trackingRow('Fixed')] })] });
  assert.equal(category, 'AutomationCodeFix');
  assert.equal(writes.some(write => write.table === 'AutomationChangesets'), false);
});

test('first use of a changeset is AutomationCodeFix and is recorded', async () => {
  const { category, writes } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Automation_Changeset: 'cs-100' } })],
    changesetLookups: [[]]
  });
  assert.equal(category, 'AutomationCodeFix');
  const inserted = writes.find(write => write.table === 'AutomationChangesets' && write.op === 'insert');
  assert.equal(inserted.row.automation_changeset, 'cs-100');
  assert.equal(inserted.row.bug_url, trackedBug().bug_link);
});

test('a changeset first used earlier the same India day is still AutomationCodeFix', async () => {
  const { category, writes } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Automation_Changeset: 'cs-100' } })],
    changesetLookups: [[{ ROWID: '1', CREATEDTIME: '2026-10-31 02:00:00' }]]
  });
  assert.equal(category, 'AutomationCodeFix');
  assert.equal(writes.some(write => write.table === 'AutomationChangesets'), false);
});

test('a changeset first used on an earlier India day is AlreadyFixed_AI', async () => {
  const { category } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Automation_Changeset: 'cs-100' } })],
    changesetLookups: [[{ ROWID: '1', CREATEDTIME: '2026-10-30 08:00:00' }]]
  });
  assert.equal(category, 'AlreadyFixed_AI');
});

test('losing the changeset insert race re-reads the winner and classifies against it', async () => {
  const { category } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Automation_Changeset: 'cs-100' } })],
    changesetLookups: [[], [{ ROWID: '1', CREATEDTIME: '2026-10-30 08:00:00' }]],
    changesetInsertFails: true
  });
  assert.equal(category, 'AlreadyFixed_AI');
});

test('a failed changeset insert with no existing row surfaces as a server error', async t => {
  t.mock.method(console, 'error', () => {});
  const result = await runWebhook({
    records: [crmRecord({ rows: [trackingRow('Fixed')], extra: { Automation_Changeset: 'cs-100' } })],
    changesetLookups: [[]],
    changesetInsertFails: true
  });
  assert.equal(result.status, 500);
  assert.equal(bugUpdate(result.writes).length, 0);
});

test('NEW CASE BREAKAGE subjects always close as NEW_CASE Bug', async () => {
  for (const rows of [
    [trackingRow('Fixed')],
    [trackingRow('Product Issue', reporter('Karthik B', '555'))],
    [trackingRow('Account Specific Issue')],
    [trackingRow('Not Reproducible AI')]
  ]) {
    const { category, update } = await categorize({ records: [crmRecord({ name: NEW_CASE_SUBJECT, rows })] });
    assert.equal(category, 'NEW_CASE Bug', rows[0].Automation_Bug_Status);
    assert.equal(update.assigned_user_name, '');
  }
});

test('NEW CASE with only an owner change or a Release Build layout change is NEW_CASE Bug', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ name: NEW_CASE_SUBJECT, rows: [trackingRow('Open')] })],
    changed: ['Owner']
  })).category, 'NEW_CASE Bug');
  assert.equal((await categorize({
    records: [crmRecord({ name: NEW_CASE_SUBJECT, rows: [trackingRow('Open')], layout: 'Release Build Bugs' })],
    changed: ['Layout']
  })).category, 'NEW_CASE Bug');
});

test('MissedRows and ZeroRows subjects override the CRM outcome', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ name: 'TB507_DB_4_MissedRows', rows: [trackingRow('Account Specific Issue')] })]
  })).category, 'MissedRows');
  assert.equal((await categorize({
    records: [crmRecord({ name: 'TB507_DB_4 Zero Rows check', rows: [trackingRow('Not Reproducible AI')] })]
  })).category, 'ZeroRows');
  assert.equal((await categorize({
    records: [crmRecord({ name: 'TB507 zerorows', rows: [trackingRow('Product Issue', reporter('Karthik B', '555'))] })]
  })).category, 'ZeroRows');
});

test('a MissedRows subject closed as Duplicate Issue still auto-closes as MissedRows (TB509_RB_3_MissedRows regression)', async () => {
  // Observed on TB509_RB_3_MissedRows: CRM closed its latest Bug_Tracking row
  // with "Duplicate Issue", which wasn't in the recognized closed-outcome
  // list, so `closed` evaluated false, the MissedRows-subject override never
  // fired, and the bug stayed stuck INVESTIGATING instead of auto-closing.
  assert.equal((await categorize({
    records: [crmRecord({ name: 'TB509_RB_3_MissedRows', rows: [trackingRow('Duplicate Issue')] })]
  })).category, 'MissedRows');
});

test('a plain Duplicate Issue closure with no subject override is Uncategorized', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Duplicate Issue')] })]
  })).category, 'Uncategorized');
});

test('subject categories keep their priority: NEW CASE, then MissedRows, then ZeroRows', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ name: 'NEW CASE MissedRows ZeroRows', rows: [trackingRow('Fixed')] })]
  })).category, 'NEW_CASE Bug');
  assert.equal((await categorize({
    records: [crmRecord({ name: 'MissedRows ZeroRows', rows: [trackingRow('Fixed')] })]
  })).category, 'MissedRows');
});

test('a NEW CASE bug converted to a product bug in CRM still closes as NEW_CASE Bug', async () => {
  // Converting a breakage into a product bug is done by rewriting the CRM
  // subject, so the live record no longer carries the NEW CASE marker. The
  // bug centTrace timed is still that breakage, so it must not fall through
  // to the reporter-based Product Issue mapping.
  const { category, update } = await categorize({
    records: [crmRecord({
      name: 'TB508_RB_3 - Recommendation - Automated (PREMIUM-RELEASE)',
      rows: [trackingRow('Product Issue', reporter('Gokulraj R', '777'))]
    })],
    tracked: [trackedBug({ bug_title: NEW_CASE_SUBJECT })]
  });
  assert.equal(category, 'NEW_CASE Bug');
  assert.equal(update.assigned_user_name, '');
});

test('a rename that drops a subject marker keeps the recorded title, so a later closure still sees it', async () => {
  const renamed = 'TB508_RB_3 - Recommendation - Automated (PREMIUM-RELEASE)';
  for (const storedTitle of [NEW_CASE_SUBJECT, 'TB507_DB_4_MissedRows', 'TB507 Zero Rows check']) {
    const { update } = await categorize({
      records: [crmRecord({ name: renamed, rows: [trackingRow('Open')] })],
      tracked: [trackedBug({ bug_title: storedTitle })],
      changed: ['Name']
    });
    assert.equal(update.bug_title, undefined, storedTitle);
  }
  // A rename that keeps the marker is still an ordinary CRM correction.
  const { update } = await categorize({
    records: [crmRecord({ name: `${NEW_CASE_SUBJECT} - retriggered`, rows: [trackingRow('Open')] })],
    tracked: [trackedBug({ bug_title: NEW_CASE_SUBJECT })],
    changed: ['Name']
  });
  assert.equal(update.bug_title, `${NEW_CASE_SUBJECT} - retriggered`);
});

test('subject categories do nothing without a completing signal', async () => {
  for (const name of [NEW_CASE_SUBJECT, 'TB507_DB_4_MissedRows', 'TB507 ZeroRows']) {
    const { category, body } = await categorize({
      records: [crmRecord({ name, rows: [trackingRow('Open')] })],
      changed: ['Description']
    });
    assert.equal(category, null, name);
    assert.equal(body.completed, 0, name);
  }
});

test('Release Build Bugs layout uses the reporter-based Product Issue mapping even when open', async () => {
  const { category, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Open')], layout: 'Release Build Bugs', extra: reporter('Karthik B', '555') })],
    changed: ['Layout']
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Karthik B');
});

test('Release Build Bugs is not overridden by an owner transfer', async () => {
  const { category } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Open')], layout: 'Release Build Bugs', extra: reporter('GokulRaj R', '1') })],
    changed: ['Owner']
  });
  assert.equal(category, 'PI_Filed_via_Prediction');
});

test('a Closed outcome on a Release Build Bugs record uses the reporter mapping, but Fixed stays a code fix', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Closed')], layout: 'Release Build Bugs', extra: reporter('Karthik B', '555') })]
  })).category, 'PI_FiledBy_RT');
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')], layout: 'Release Build Bugs', extra: reporter('Karthik B', '555') })]
  })).category, 'AutomationCodeFix');
});

test('an owner-only change with a current Open row is categorized after the CRM settling delay', async () => {
  const { category, update, fetchCalls, waits } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Open')], owner: { name: 'Akshaya J', id: '222' } })],
    changed: ['Owner']
  });
  assert.equal(category, 'ChangedToAnotherAD');
  assert.equal(update.assigned_user_name, 'Akshaya J');
  assert.equal(update.assigned_user_zuid, '222');
  assert.equal(fetchCalls.length, 1);
  assert.deepEqual(waits, [16000]);
});

test('a Product Issue that becomes visible during the settling delay beats owner-transfer mapping', async () => {
  const owner = { name: 'Akshaya J', id: '222' };
  const { category, update, fetchCalls, waits } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Open')], owner })],
    recordsAfterWait: [crmRecord({
      rows: [trackingRow('Product Issue', reporter('Karthik B', '555'))],
      owner
    })],
    changed: ['Owner']
  });
  assert.equal(category, 'PI_FiledBy_RT');
  assert.equal(update.assigned_user_name, 'Karthik B');
  assert.equal(fetchCalls.length, 1);
  assert.deepEqual(waits, [16000]);
});

test('the unified bug closes as AutomationCodeFix when the Fixed row appears after the delay', async () => {
  const editTime = Date.parse('2026-12-10T11:36:00+05:30');
  const old = trackingRow('Not Reproducible PI', { Modified_Time: '2026-10-28T11:32:00+05:30' });
  const { category, waits, fetchCalls } = await categorize({
    body: { server_time: editTime },
    records: [crmRecord({ rows: [old] })],
    recordsAfterWait: [crmRecord({
      rows: [old, trackingRow('Fixed', {
        ModifiedTime: new Date(editTime + 5000).toISOString(),
        Modified_Time: old.Modified_Time
      })]
    })]
  });
  assert.equal(category, 'AutomationCodeFix');
  assert.deepEqual(waits, [16000]);
  assert.equal(fetchCalls.length, 1);
});

test('historical, missing and pending statuses leave the bug and running session open', async () => {
  const old = trackingRow('Not Reproducible PI', {
    Modified_Time: new Date(COMPLETED_AT - 3600001).toISOString()
  });
  for (const rows of [
    [old],
    [trackingRow('Fixed', { Modified_Time: null, Created_Time: new Date(COMPLETED_AT).toISOString() })],
    [trackingRow('Not Reproducible PI', { Modified_Time: new Date(COMPLETED_AT - 60000).toISOString() }),
      trackingRow(undefined)],
    [trackingRow('Open')]
  ]) {
    const { category, update, writes, body } = await categorize({
      records: [crmRecord({ rows, topStatus: 'Not Reproducible PI', layout: 'Release Build Bugs' })],
      changed: ['Bug_Tracking', 'Owner'],
      sessions: { [BUG_ROWID]: [{ ROWID: '7001', session_status: 'RUNNING' }] }
    });
    assert.equal(category, null);
    assert.equal(body.completed, 0);
    assert.equal(update.status, undefined);
    assert.equal(writes.some(write => write.table !== 'Bugs'), false);
  }
});

test('an outcome older than one hour cannot close a timer or reclassify a finished handoff', async () => {
  const old = new Date(COMPLETED_AT - 3600001).toISOString();
  const { category, writes } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Product Issue', { Modified_Time: old })] })],
    tracked: [],
    closedTracked: [trackedBug({ status: 'FIXED', category: 'ChangedToAnotherAD' })]
  });
  assert.equal(category, null);
  assert.deepEqual(writes, []);
});

test('an outcome exactly one hour before the edit is accepted', async () => {
  const { category } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed', { Modified_Time: new Date(COMPLETED_AT - 3600000).toISOString() })] })]
  });
  assert.equal(category, 'AutomationCodeFix');
});

test('a timer finished manually while waiting is left alone', async () => {
  const { writes, body } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    trackedAfterWait: []
  });
  assert.deepEqual(writes, []);
  assert.equal(body.completed, 0);
});

test('an edit with no completing signal only refreshes CRM metadata', async () => {
  const { category, body, writes, update } = await categorize({
    records: [crmRecord({
      rows: [trackingRow('Open')],
      extra: { Report_Name: 'Oct_13_2026_TB506_DB_3_AMS_2N_AUTORESTART' }
    })],
    changed: ['Description'],
    sessions: { [BUG_ROWID]: [{ ROWID: '7001', started_at: '2026-10-31 10:00:00', session_status: 'RUNNING' }] }
  });
  assert.equal(category, null);
  assert.deepEqual([body.completed, body.updated], [0, 1]);
  assert.deepEqual(update, {
    ROWID: BUG_ROWID,
    bug_title: 'TB509 - The data-zcqa value changed',
    feature: 'ZKS UI Enhancements',
    failure_id: 'FAIL-1',
    milestone: '506',
    release_type: 'DB'
  });
  assert.equal(writes.some(write => write.table === 'DebugSessions'), false);
});

test('the latest tracking row beats a stale top-level Automation Bug Status', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ topStatus: 'Open', rows: [trackingRow('Fixed')] })]
  })).category, 'AutomationCodeFix');
  assert.equal((await categorize({
    records: [crmRecord({ topStatus: 'Fixed', rows: [trackingRow('Open')] })],
    changed: ['Description']
  })).category, null);
});

test('the top-level status is used when there are no tracking rows', async () => {
  assert.equal((await categorize({
    records: [crmRecord({ topStatus: 'Account Specific Issue', rows: [] })]
  })).category, 'Account Specific Issue');
});

test('tracking rows with distinct Modified_Time are ordered by time, not position', async () => {
  const older = '2026-10-30T08:00:00+05:30';
  const newer = '2026-10-31T15:55:00+05:30';
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Open', { Modified_Time: older }), trackingRow('Fixed', { Modified_Time: newer })] })]
  })).category, 'AutomationCodeFix');
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed', { Modified_Time: older }), trackingRow('Open', { Modified_Time: newer })] })],
    changed: ['Description']
  })).category, null);
});

test('conflicting rows with identical Modified_Time and no IDs leave the bug open', async () => {
  const stamp = '2026-10-31T15:55:00+05:30';
  assert.equal((await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed', { Modified_Time: stamp }), trackingRow('Open', { Modified_Time: stamp })] })]
  })).category, null);
});

test('identical Modified_Time but distinct row ids are ordered by id, not position (TB507_DB_4 regression)', async () => {
  // Observed on TB507_DB_4: CRM stamped all 5 Bug_Tracking rows with the same
  // Modified_Time AND returned them in an order where the live webhook read
  // put "Not Reproducible AI" first, while a later re-read of the same
  // unchanged record put "Product Issue" first instead - CRM's own row order
  // is not a reliable newest-first guarantee. Each row's own CRM-assigned id
  // is distinct and monotonically increasing, so it must be preferred over
  // raw array position whenever it can tell the rows apart.
  const stamp = '2026-10-31T15:52:20+05:30';
  const { category } = await categorize({
    records: [crmRecord({
      rows: [
        trackingRow('Not Reproducible AI', { Modified_Time: stamp, id: '4000000000000000001' }),
        trackingRow('Map Existing Product Bug', { Modified_Time: stamp, id: '4000000000000000002' }),
        trackingRow('Open', { Modified_Time: stamp, id: '4000000000000000003' }),
        trackingRow('Product Issue', { Modified_Time: stamp, id: '4000000000000000004', ...reporter('Karthik B', '555') })
      ]
    })]
  });
  assert.equal(category, 'PI_FiledBy_RT');
});

test('tracking rows that belong to another CRM record are ignored', async () => {
  const foreign = { Automation_Bug_Status: 'Product Issue', Parent_Id: { id: '999999999999' }, ...reporter('Someone E', '1') };
  const { category } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed'), foreign] })]
  });
  assert.equal(category, 'AutomationCodeFix');
});

test('completion stores FIXED, the India verified date, and the summed session time', async () => {
  const { writes, update } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    sessions: {
      [BUG_ROWID]: [
        { ROWID: '7000', started_at: '2026-10-30 08:00:00', ended_at: '2026-10-30 08:02:00', elapsed_seconds: 120, session_status: 'PAUSED' },
        { ROWID: '7001', started_at: '2026-10-31 10:00:00', session_status: 'RUNNING', elapsed_seconds: 0 }
      ]
    }
  });
  assert.equal(update.status, 'FIXED');
  assert.equal(update.verified_date, '2026-10-31');
  assert.equal(update.total_elapsed_seconds, 120 + 1800);
  const sessionUpdate = writes.find(write => write.table === 'DebugSessions').row;
  assert.deepEqual(sessionUpdate, {
    ROWID: '7001',
    ended_at: '2026-10-31 10:30:00',
    elapsed_seconds: 1800,
    session_status: 'COMPLETED'
  });
});

test('completing a bug with no running session records a zero-length completed session', async () => {
  const { writes, update } = await categorize({ records: [crmRecord({ rows: [trackingRow('Fixed')] })] });
  const inserted = writes.find(write => write.table === 'DebugSessions' && write.op === 'insert').row;
  assert.deepEqual(inserted, {
    bug_id: BUG_ROWID,
    started_at: '2026-10-31 10:30:00',
    ended_at: '2026-10-31 10:30:00',
    elapsed_seconds: 0,
    session_status: 'COMPLETED',
    started_by_zuid: 'z-owner',
    started_by_name: 'Vishwa S'
  });
  assert.equal(update.total_elapsed_seconds, 0);
});

test('every tracked bug for the same CRM record is completed', async () => {
  const { body, writes } = await categorize({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    tracked: [trackedBug({ ROWID: '9001' }), trackedBug({ ROWID: '9002' })]
  });
  assert.equal(body.completed, 2);
  assert.deepEqual(bugUpdate(writes).map(row => row.ROWID), ['9001', '9002']);
  assert.equal(body.results[0].tracked_bugs, 2);
});

test('only INVESTIGATING bugs linked to the notified CRM record are touched', async () => {
  const { status, body, writes } = await runWebhook({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    tracked: [trackedBug({ bug_link: 'https://crm.zoho.in/crm/org60000/tab/CustomModule2/1034369000000000002' })]
  });
  assert.equal(status, 200);
  assert.deepEqual(body, { processed: 0, completed: 0 });
  assert.equal(writes.length, 0);
});

test('an invalid notification token is rejected without reading CRM or writing', async () => {
  const result = await runWebhook({ records: [crmRecord()], token: 'wrong' });
  assert.equal(result.status, 401);
  assert.equal(result.fetchCalls.length, 0);
  assert.equal(result.writes.length, 0);
});

test('a notification without record ids is a no-op', async () => {
  const result = await runWebhook({ records: [crmRecord()], body: { ids: [], affected_fields: [] } });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { processed: 0, completed: 0 });
  assert.equal(result.fetchCalls.length, 0);
});

test('record ids are also accepted from affected_values', async () => {
  const result = await runWebhook({
    records: [crmRecord({ rows: [trackingRow('Fixed')] })],
    body: { ids: [], affected_values: [{ record_id: RECORD_ID }] }
  });
  assert.equal(result.body.results[0].category, 'AutomationCodeFix');
});
