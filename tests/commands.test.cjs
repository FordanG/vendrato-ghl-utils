const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(process.env.GHL_TEST_DIR || path.join(__dirname, '..'));
require(path.join(root, 'commands.js'));
const C = globalThis.GHLCommands;
const locationId = 'North_123';
const ctx = {locationId, contactId: 'ConTact_84'};
const host = 'https://app.gohighlevel.com';
const alias = {name: 'follow-up', locationId, type: 'workflow', id: 'wf-101'};
const saved = {...ctx, aliases: [alias]};

test('all supported IDs, links and short commands resolve to the same approved routes', () => {
  for (const {command, type, aliases} of C.builtins) {
    if (type === 'builder') {
      for (const key of [command, ...aliases]) assert.deepEqual(C.parse(key), {type});
      continue;
    }
    const id = 'AbCd_-123';
    const url = C.buildUrl(type, id, locationId);
    const destination = {type, id, locationId};
    assert.ok(url.startsWith(host + '/'));
    assert.deepEqual(C.resource(url), destination);
    assert.deepEqual(C.parse(url, ctx), destination);
    assert.deepEqual(C.parse(command + ' ' + url, ctx), destination);
    for (const key of [command, ...aliases]) {
      assert.deepEqual(C.parse(' ' + key.toUpperCase() + '  ' + id + ' ', ctx), destination);
      assert.equal(C.suggest(key, ctx)[0].type, type);
    }
  }
  assert.deepEqual(C.parse('/a', ctx), {type: 'audit', id: ctx.contactId, locationId});
  assert.match(C.parse('/a', {locationId}).error, /ID/);
  assert.deepEqual(C.parse('wf_test', ctx), {type: 'workflow', id: 'wf_test', locationId});
  assert.match(C.parse('/w abc', {}).error, /location/);
  assert.equal(C.resource(host + '/location/North_123/workflow/list'), null);
  assert.deepEqual(C.resource(host + '/location/North_123/workflow/abc/status?contactId=user'), {
    type: 'workflow', id: 'abc', locationId
  });
});

test('Automation editor URLs preserve workflow and location IDs, including status links', () => {
  const base = host + '/v2/location/North_123/automation/workflow';
  const id = 'workflow-ID';
  const target = {type: 'workflow', id, locationId};
  assert.deepEqual(C.resource(base + '/' + id), target);
  assert.deepEqual(C.parse(base + '/' + id + '/status?contactId=demo', ctx), target);
  assert.equal(C.buildUrl(target.type,id,locationId), host + '/location/North_123/workflow/' + id);
  assert.equal(C.sectionUrl('/workflows',locationId), base + 's');
  assert.equal(C.resource(base + 's?folder=folder'), null);
  assert.equal(C.resource(base + '/list'), null);
  assert.equal(C.resource(base + '/unknown/child'), null);
  assert.ok(C.parse(base + '/' + id, {locationId: 'South'}).error);
});

test('context only comes from a trusted HighLevel location path and preserves case', () => {
  const base = host + '/v2/location/' + locationId;
  assert.deepEqual(C.context(base + '/contacts/detail/ConTact_84?contactId=wrong'), ctx);
  assert.deepEqual(C.context(base + '/settings/audit/logs?documentId=ConTact_84'), ctx);
  assert.deepEqual(C.context(base + '/workflow/id?contactId=ConTact_84'), ctx);
  assert.deepEqual(C.context(base + '/workflow/id?contactId=abc%2Fxxx'), {locationId,contactId:null});
  assert.deepEqual(C.context(host + '/?redirect=' + base), {locationId:null,contactId:null});
  assert.deepEqual(C.context('https://example.org/location/' + locationId), {locationId:null,contactId:null});
  assert.equal(C.context(undefined).locationId, null);
});

test('reject unsupported links, unsafe IDs, unknown destinations and cross-location deep links', () => {
  const route = '/location/' + locationId + '/workflow/abc';
  for (const url of [
    'https://evil.example' + route, 'http://app.gohighlevel.com' + route,
    'https://app.gohighlevel.com.evil.example' + route, 'https://foo@app.gohighlevel.com' + route,
    'https://app.gohighlevel.com:4567' + route, host + '/%2E%2E' + route,
    host + route + '/extra', host + route + '%2Fextra', host + route + '/../evil',
    'javascript:alert(1)', 'data:text/plain,text', host + '/location/x/unsupported/id'
  ]) {
    assert.equal(C.resource(url), null, url);
    assert.ok(C.parse(url, ctx).error, url);
  }
  for (const id of [undefined, '', 'x'.repeat(129), '.', '#id', '../id', 'x&y', 'x y', ['x'], 42]) {
    assert.equal(C.buildUrl('workflow', id, locationId), null);
    assert.equal(C.buildUrl('workflow', 'ok', id), null);
  }
  for (const type of ['builder', 'section', '__proto__', 'constructor', ['workflow']]) {
    assert.equal(C.buildUrl(type, 'id', locationId), null);
  }
  assert.match(C.parse('/w https://app.gohighlevel.com/location/South/workflow/id', ctx).error, /different location/);
  assert.match(C.parse('/f ' + host + route, ctx).error, /match/);
  assert.ok(C.parse('/fake abc', ctx).error);
  assert.ok(C.parse('/w foo bar', ctx).error);
  assert.ok(C.parse('/builder abc', ctx).error);
});

test('saved commands are location-specific, cannot replace built-ins or accept arguments', () => {
  const text = '/follow-up';
  assert.deepEqual(C.parse(text, saved), {type: alias.type, id: alias.id, custom: true, locationId});
  assert.equal(C.suggest('/fol', saved)[0].command, text);
  assert.ok(C.parse(text + ' 234', saved).error);
  for (const other of [
    {...saved, locationId: 'South'}, {...saved, aliases: [{...alias,id: '../abc'}]},
    {...saved, aliases: [{...alias,type: 'section'}]}, {...saved, aliases: [null, {}]}
  ]) {
    assert.ok(C.parse(text, other).error);
    assert.equal(C.suggest('/fol', other).length, 0);
  }
  for (const name of ['workflow', 'calendar', 'contacts', 'pb', 'a', 'x#y', '1test', 'xy/yz', 'A'.repeat(25), '01']) {
    assert.equal(C.validAlias(name), false, name);
  }
  assert.equal(C.validAlias('workflow-1'), true);
});

test('keyboard completion preserves ID case, aliases and recognized links', () => {
  const typed = '/w AbCdEf0123456789';
  assert.equal(C.complete(typed, C.suggest(typed)[0]), '/workflow AbCdEf0123456789');
  const id = typed.split(' ')[1];
  assert.equal(C.complete(id, C.suggest(id).find(x => x.type === 'contact')), '/contact ' + id);
  assert.equal(C.complete('work', C.suggest('work')[0]), '/workflow ');
  const url = C.buildUrl('contact', id, locationId);
  assert.equal(C.complete(url, C.suggest(url)[0]), '/contact ' + url);
  assert.equal(C.complete('/fol', C.suggest('/fol',saved)[0]), '/follow-up');
  assert.equal(C.complete('/b bogus', C.suggest('/b bogus')[0]), '/b bogus');
  assert.equal(C.complete('/w someId', C.suggest('/builder')[0]), '/builder');
});

test('explicit short IDs and quoted names override automatic lookup without changing ordinary commands', () => {
  for (const [key, type] of [['/w', 'workflow'], ['/contact', 'contact'], ['/A', 'audit']]) {
    const name = 'VeryLongName-012345';
    const direct = key + ' #Short_ID';
    assert.equal(C.nameQuery(key + ' ' + name), null);
    assert.equal(C.nameQuery(key + ' "' + name + '"'), name);
    assert.equal(C.nameQuery(key + ' "unfinished'), '');
    assert.equal(C.nameQuery(key + ' "#Short_ID"'), '#Short_ID');
    assert.equal(C.nameQuery(key + ' Short_ID'), 'Short_ID');
    assert.equal(C.nameQuery(key + ' ' + C.buildUrl(type, 'Short_ID', locationId)), null);
    assert.equal(C.nameQuery(direct), null);
    assert.deepEqual(C.parse(direct, ctx), {type, id: 'Short_ID', locationId});
    assert.deepEqual(C.parse(C.complete(direct, C.suggest(direct)[0]), ctx), C.parse(direct, ctx));
    for (const bad of ['#', '##Short_ID', '#../other', '#invalid id', '#'+host+'/location/South/workflow/id']) {
      assert.ok(C.parse(key + ' ' + bad, ctx).error, bad);
    }
  }
  assert.equal(C.nameQuery('/a'), null);
  assert.equal(C.nameQuery('/builder test'), null);
  assert.equal(C.nameQuery('/w https://evil.example/test'), null);
});

test('sections are opt-in and resolve only to known HighLevel paths', () => {
  const full = {...ctx,sections:true};
  for (const item of C.sections) {
    assert.ok(C.parse(item.command, ctx).error);
    for (const command of [item.command, ...item.aliases]) {
      assert.deepEqual(C.parse(command, full), {type: 'section',command:item.command,locationId});
      assert.equal(C.sectionUrl(command, locationId), host + '/v2/location/' + locationId + '/' + item.path);
    }
  }
  assert.equal(C.sectionUrl('/settings','../id'), null);
  assert.equal(C.sectionUrl('/offsite',locationId), null);
});

test('page shortcuts respect text editing, modifier keys, IME, and settings updates', async () => {
  const events = {}, routes = [];
  const sandbox = {
    GHLCommands: C,
    location: {href: host + '/v2/location/' + locationId, assign: url => routes.push(url)},
    chrome: {
      storage: {sync:{get: async () => ({quickNavEnabled:true})}, onChanged:{addListener:fn => events.settings = fn}},
      runtime: {onMessage:{addListener:fn => events.message = fn},id:'local'}
    },
    performance: {now: () => 10},
    document: {addEventListener:(event,fn) => events[event] = fn},
    window: {addEventListener(){}}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'quick-navigation.js'), 'utf8'), sandbox);
  await new Promise(resolve => setImmediate(resolve));
  function press(key, extra = {}) {
    let prevented = false;
    events.keydown({key, preventDefault: () => prevented = true, composedPath: () => [], ...extra});
    return prevented;
  }
  for (const props of [
    {isComposing:true}, {ctrlKey:true}, {metaKey:true}, {altKey:true}, {repeat:true}, {defaultPrevented:true},
    {composedPath:() => [{isContentEditable:true}]}, {composedPath:() => [{matches:() => true}]}
  ]) {
    assert.equal(press('/', props), false);
    press('g');
    assert.equal(press('c', props), false);
  }
  assert.equal(routes.length,0);
  press('g');
  assert.equal(press('c'),true);
  assert.deepEqual(routes,[C.sectionUrl('/contacts', locationId)]);
  events.settings({quickNavEnabled:{newValue:false}}, 'sync');
  press('g');
  assert.equal(press('w'),false);
  assert.equal(press('/'),false);
  events.settings({quickNavEnabled:{newValue:true}}, 'sync');
  press('g');
  assert.equal(press('w'),true);
});

test('rank exact titles before prefixes, retaining server order within groups', () => {
  const rows = ['New welcome', 'Welcome email', 'Old welcome', 'WELCOME', 'Welcome', 'Welcome call']
    .map((title,id) => ({title,id}));
  assert.deepEqual(C.rankResults(rows, ' welcome ').map(row=>row.id), [3,4,1,5,0,2]);
  assert.equal(C.rankResults(rows, 'Welcome   CALL')[0].id, 5);
  assert.equal(rows[0].id, 0);
});

test('flag duplicate titles anywhere in the ranked results, leaving source rows untouched', () => {
  const rows = ['Welcome', 'Welcome campaign', 'Follow up', 'Team', 'FOLLOW   up ']
    .map((title, id) => Object.freeze({title, id}));
  const ranked = C.rankResults(rows, 'Welcome');
  assert.deepEqual(ranked.filter(row => row.duplicate).map(row => row.id), [2, 4]);
  assert.deepEqual(ranked.map(row => row.id), [0, 1, 2, 3, 4]);
  assert.equal(rows[2].duplicate, undefined);
});

test('white-label links work only for approved domains and stay on the chosen domain', () => {
  const link = 'https://crm.agency.example/v2/location/' + locationId + '/contacts/detail/abc';
  assert.equal(C.resource(link), null);
  assert.equal(C.buildUrl('contact', 'abc', locationId, 'crm.agency.example'), null);
  C.setCustomHosts(['crm.agency.example', '10.0.0.1', 'localhost', '*.example', 'bad/host']);
  assert.deepEqual(C.resource(link), {type:'contact', id:'abc', locationId});
  assert.equal(C.locationHost(link), 'crm.agency.example');
  assert.equal(C.buildUrl('contact', 'abc', locationId, 'crm.agency.example'), link);
  assert.ok(C.buildUrl('contact', 'abc', locationId).startsWith(host + '/'));
  for (const bad of [link.replace('https', 'http'), link.replace('.example', '.example:8443'),
    link.replace('crm.', 'x.crm.'), link.replace('.example', '.example.evil.test'),
    link.replace('crm.agency.example', '10.0.0.1')]) assert.equal(C.resource(bad), null, bad);
  C.setCustomHosts([]);
  assert.equal(C.resource(link), null);
});

test('toolbar search requires the active location, host and an enabled palette', async () => {
  let receive;
  const sandbox = {
    GHLCommands:C, location: {href: host + '/v2/location/' + locationId},
    chrome:{
      storage:{sync:{get:async()=>({quickNavEnabled:true})},onChanged:{addListener(){}}},
      runtime:{id:'local',onMessage:{addListener:fn=>{receive=fn;}}}
    },
    document:{addEventListener(){}}, window:{addEventListener(){}}
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'quick-navigation.js'), 'utf8'), sandbox);
  await new Promise(resolve=>setImmediate(resolve));
  function send(extra) {
    let response;
    receive({action:'searchPalette', text:'/c "Alex"', host:'app.gohighlevel.com', locationId, ...extra},
      {id:'local'}, value=>{response=value;});
    return response;
  }
  assert.match(send({locationId:'other'}).error, /location/);
  assert.match(send({host:'crm.agency.example'}).error, /domain/);
  assert.match(send({text:'/w #id'}).error, /name/);
  send({action:'updateQuickNavSetting', enabled:false});
  assert.match(send({}).error, /Settings/);
});
