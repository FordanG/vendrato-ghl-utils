const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = process.env.GHL_TEST_DIR || path.resolve(__dirname, '..');

function setup(respond) {
  const files = [];
  let listener;
  const context = vm.createContext({
    URL, AbortSignal, setTimeout: fn => setImmediate(fn), console: {error() {}}, GHLLog: {debug() {}},
    location: new URL('https://app.gohighlevel.com/v2/location/clinic/automation/workflows'), addEventListener() {},
    chrome: {runtime: {id: 'mock', sendMessage: async () => {}, onMessage: {addListener: fn => { listener = fn; }}}},
    ghlUtilsRevex: {waitForReady: async () => true, get: async endpoint => ({data: respond(endpoint)})}
  });
  context.window = context;
  for (const file of ['commands.js', 'workflow-analyzer.js', 'workflow-viewer.js']) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, {filename: file});
  }
  context.downloadCSV = csv => files.push(csv);
  const run = () => new Promise(done => listener({action: 'exportAllWorkflows', locationId: 'clinic'}, {id: 'mock'}, done));
  return {context, files, run};
}

function cells(csv) {
  const rows = csv.split('\n').map(row => row.match(/("([^"]|"")*"|[^,]*)(,|$)/g)
    .map(cell => cell.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
  return Object.fromEntries(rows[0].map((name, i) => [name, rows[1][i]]));
}

test('CSV describes conditions, waits, pipeline stages and each tag action once', () => {
  const {context} = setup(() => null);
  const step = (type, name, attributes) => ({id: name, type, name, attributes});
  const analysis = context.analyzeGHLWorkflowComplete({name: 'Sample', _id: 'wf1', workflowData: {templates: [
    step('add_contact_tag', 'Tag', {tags: ['a', 'b', 'c']}),
    step('remove_contact_tag', 'Untag', {tags: ['d', 'e']}),
    step('wait', 'Pause', {amount: 3, unit: 'days'}),
    step('wait', 'Hold', {duration: 0}),
    step('wait_for', 'Reply', {waitType: 'reply', timeout: 5}),
    step('if', 'Branch', {transitions: [{name: 'VIP', condition: {tag: 'vip'}, conditionType: 'all'}]}),
    step('create_opportunity', 'Open deal', {pipelineId: 'P1', stageId: 'S1'}),
    step('update_opportunity', 'Win deal', {pipelineId: 'P1', stageId: 'S2'})
  ]}});
  assert.equal(analysis.contactActions.addTag.length, 1);
  assert.equal(analysis.contactActions.removeTag.length, 1);
  assert.equal(analysis.tags.length, 5);
  const row = cells(context.convertAnalysisToCSV([analysis]));
  assert.equal(row['Tags Added (Add Tag Actions)'], 'a, b, c');
  assert.equal(row['Condition Details'], 'VIP: {"tag":"vip"} (all)');
  assert.equal(row['Wait/Delay Details'], 'Pause: 3 days | Hold: 0 | Reply: reply timeout 5');
  assert.equal(row['Pipeline/Stage Changes'], 'Open deal: P1 -> S1 | Win deal: P1 -> S2');
});

test('an unexpected workflow list never becomes a finished export', async () => {
  for (const data of [{rows: [{_id: 'wf1'}]}, 'Sign in', null, {workflows: {}}, {workflows: []}]) {
    const {files, run} = setup(() => data);
    assert.equal((await run()).success, false);
    assert.equal(files.length, 0);
  }
});

test('failed workflows are counted, and an export with no details fails', async () => {
  const list = [{_id: 'wf1', name: 'One'}, {_id: 'wf2', name: 'Two'}];
  const some = setup(endpoint => endpoint === '/workflow/clinic' ? list : endpoint.includes('wf1') ? {name: 'One', _id: 'wf1'} : null);
  const result = await some.run();
  assert.deepEqual({...result}, {success: true, failed: 1, total: 2});
  assert.match(some.files[0], /no workflow details/);
  const none = setup(endpoint => endpoint === '/workflow/clinic' ? list : null);
  assert.equal((await none.run()).success, false);
  assert.equal(none.files.length, 0);
});
