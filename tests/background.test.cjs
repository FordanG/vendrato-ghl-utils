const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dir = process.env.GHL_TEST_DIR || path.resolve(__dirname, '..');
const source = file => fs.readFileSync(path.resolve(dir, file), 'utf8');
const app = 'https://app.gohighlevel.com';
const popup = {url: 'chrome-extension://mock/popup.html', id: 'mock'};
const contacts = app + '/v2/location/clinic/contacts/detail/contact1';

function setup(url = contacts, origins = []) {
  const calls = [], created = [], injections = [], events = {}, menus = [];
  const event = key => ({addListener(fn) {events[key] = fn;}});
  const messages = [], registered = [], synced = {};
  const permissions = ['https://*.gohighlevel.com/*', ...origins];
  const tab = {url, id: 48, index: 3, windowId: 5, active: true};
  const sender = {url, tab, frameId: 0, documentId: 'doc', id: 'mock'};
  const service = {};
  for (const verb of ['get', 'put', 'post']) {
    service[verb] = async (url, data) => {
      calls.push({verb, url, data});
      return {data: {ok: true}, status: 200};
    };
  }
  const location = new URL(url);
  const page = vm.createContext({
    location, setTimeout, document: {querySelector: () => ({
      __vue_app__: {config: {globalProperties: {revexBackendService: service}}}
    })}
  });
  page.window = page;
  const chrome = {
    runtime: {
      id: 'mock', getURL: f => 'chrome-extension://mock/' + f,
      getManifest: () => JSON.parse(source('manifest.json')),
      onInstalled: event('installed'), onStartup: event('startup'),
      onMessage: {addListener: fn => messages.push(fn)}
    },
    permissions: {getAll: async () => ({origins: permissions}), onAdded: event('added'), onRemoved: event('removed')},
    storage: {sync: {get: async () => synced}},
    commands: {onCommand: event('command')},
    contextMenus: {onClicked: event('click'), create: menu => menus.push(menu), removeAll: cb => {menus.length = 0; cb();}},
    tabs: {
      query: async () => [tab],
      create: async opts => created.push(opts),
      sendMessage: async (id, request) => calls.push({id, request})
    },
    scripting: {
      getRegisteredContentScripts: async () => [...registered],
      registerContentScripts: async scripts => registered.push(...scripts),
      updateContentScripts: async scripts => registered.splice(0, 1, ...scripts),
      unregisterContentScripts: async () => registered.splice(0),
      insertCSS: async options => injections.push(options),
      async executeScript({func, target, world, args, files}) {
        injections.push({target, world, ...(files && {files})});
        if (files) return [{}];
        // Chrome serializes the function, so dependencies in the service worker
        // are unavailable. Recreate that boundary for source and packaged JS.
        const run = vm.runInContext('(' + func.toString() + ')', page);
        return [{result: await run(...(args || []))}];
      }
    }
  };
  const worker = vm.createContext({chrome, URL, console, setTimeout, clearTimeout, AbortSignal});
  worker.importScripts = (...names) => names.forEach(file => vm.runInContext(source(file), worker, {filename:file}));
  worker.importScripts('background.js');
  function call(req, from = sender) {
    return new Promise(resolve => {
      if (!messages.some(fn => fn(req, from, resolve) === true)) resolve(undefined);
    });
  }
  const prefs = {};
  const content = vm.createContext({
    URL, console, AbortSignal, setTimeout, clearTimeout,
    chrome: {
      runtime: {sendMessage: req => call(req), id: 'mock', onMessage:event('content')},
      storage: {sync:{get:async() => prefs}}
    },
    location, addEventListener() {}, GHLLog: {debug() {}, warn() {}},
    GHLSettings: {get:async () => prefs}
  });
  content.window = content;
  for (const file of ['commands.js','revex-auth.js','api-wrapper.js','workflow-viewer.js']) {
    vm.runInContext(source(file), content, {filename:file});
  }
  return {permissions, registered, synced, tab, sender, prefs, events, calls, menus, created, injections, call, page, content};
}

test('no script on arbitrary sites, no blanket tab access or published helper scripts', () => {
  const m = JSON.parse(source('manifest.json'));
  assert.match(m.description, /free, open-source/i);
  assert.ok(m.description.length <= 132);
  assert.ok(m.content_scripts[0].js.includes('quick-navigation.js'));
  assert.ok(!m.content_scripts[0].js.includes('bootstrap.js'));
  assert.doesNotMatch(source('background.js'), /license\.js|proLicense|GHLAccess/);
  assert.deepEqual(m.permissions.sort(), ['activeTab','contextMenus','scripting','storage']);
  assert.deepEqual(m.host_permissions, ['https://*.gohighlevel.com/*']);
  assert.deepEqual(m.optional_host_permissions, ['https://*/*']);
  for (const item of m.content_scripts) assert.deepEqual(item.matches, m.host_permissions);
  assert.equal(m.web_accessible_resources?.length || 0, 0);
  for (const file of ['inject.js','detect-ghl.js','revex-auth.js']) {
    assert.doesNotMatch(source(file), /localStorage|\.postMessage\(/);
  }
});

test('tab-scoped navigation accepts built-ins and rejects malformed IDs, arbitrary URLs, and stale locations', async () => {
  const {call, created, tab} = setup();
  const cmd = {action:'navigate', type:'workflow', id:'wf_2', contactId:'contact1'};
  assert.equal((await call(cmd)).success, true);
  assert.equal(created[0].index, tab.index + 1);
  assert.equal(created[0].url, app + '/location/clinic/workflow/wf_2/status?contactId=contact1');
  for (const fields of [{id:'../escape'}, {type:'constructor'}, {contactId:'?bad'}, {locationId:'other'}]) {
    assert.equal((await call({...cmd, ...fields})).success, false);
  }
  assert.equal(await call({action:'openTabNextToCurrent', url:'https://example.org/'}), undefined);
  assert.equal(await call(cmd,{id:'foreign'}), undefined);
  assert.equal(created.length, 1);
  const section = await call({action:'navigate', locationId:'clinic', type:'section',command:'/contacts'}, popup);
  assert.equal(section.url, app + '/v2/location/clinic/contacts');
});

test('popup fallback is explicit and only available from the current toolbar', async () => {
  const {call, created, tab} = setup('https://example.com/');
  const cmd = {action:'navigate', type:'audit', id:'person', locationId:'other'};
  assert.equal((await call(cmd)).success, false);
  assert.equal((await call({...cmd,tabId:77}, popup)).success, false);
  assert.equal(created.length, 0);
  assert.equal((await call({...cmd, tabId:tab.id}, popup)).url,
    app + '/v2/location/other/settings/audit/logs?documentId=person');
});

test('context actions are limited to GHL and operate on the actual selection, with no fake copy item', async () => {
  const {events, tab, menus, created} = setup();
  await events.installed();
  assert.equal(menus.length, 6);
  for (const m of menus) {
    assert.equal(m.documentUrlPatterns.join(), 'https://*.gohighlevel.com/*');
    assert.ok(!m.id.includes('copy'));
    await events.click({menuItemId:m.id, selectionText:'  ID1234 '}, tab);
  }
  assert.ok(created.every(x => x.url.includes('/location/clinic/') && x.url.includes('ID1234')));
  assert.equal(created.length, 6);
});

test('builder recognizes explicit app routes without page injection and issues palette commands', async () => {
  const {events, tab, calls, created, injections} = setup(app + '/v2/location/office/funnels/lead/preview/step_1?ref=x');
  await events.command('open-command-palette',tab);
  assert.equal(calls[0].request.action,'toggleCommandPalette');
  await events.command('open-page-builder',tab);
  assert.equal(created[0].url,app + '/location/office/page-builder/step_1');
  assert.equal(injections.length,0);
});

test('custom builder checks only the invoked HTTPS tab and accepts only complete validated IDs', async () => {
  const {call, page, tab, created, injections} = setup('https://client.example.org/');
  const action = {action:'openPageBuilder',tabId:tab.id};
  assert.equal(injections.length,0);
  page.__NUXT__ = {pageData:{pageId:'entry',locationId:'agency',extra:'ignore'}};
  const data = await call({...action, action:'extractPageInfo'}, popup);
  assert.equal(data.pageId,'entry');
  assert.equal(data.extra,undefined);
  assert.equal(injections[0].world,'MAIN');
  assert.equal(injections[0].target.tabId,tab.id);
  assert.equal((await call(action,popup)).url,app + '/location/agency/page-builder/entry');
  for (const bad of [{pageId:'entry'}, {locationId:'agency'}, {pageId:'../login',locationId:'agency'}]) {
    page.__NUXT__.pageData = bad;
    assert.equal((await call(action,popup)).success, false);
  }
  assert.equal(created.length,1);
  const http = setup('http://client.example.org/');
  assert.equal((await http.call(action,popup)).success,false);
  assert.equal(http.injections.length,0);
});

test('Revex readiness, workflow search, contact search, field reads and user edits run in the original document', async () => {
  const {content, calls, injections} = setup();
  const api = content.ghlUtilsAPI;
  assert.equal(await api.waitForReady(),true);
  assert.equal(api.getLocationId(),'clinic');
  assert.equal((await api.get('/workflow/clinic/list?search=abc')).status,200);
  await api.get('/workflow/clinic');
  await api.get('/workflow/clinic/wf1?includeScheduledPauseInfo=true');
  await api.post('/contacts/search/2',{locationId:'clinic'});
  await api.get('/contacts/contact1');
  await api.get('/locations/clinic/customFields');
  await api.put('/contacts/contact1',{city:'Demo'});
  assert.equal(calls.length,7);
  assert.ok(calls.every(c => c.url.startsWith('https://backend.leadconnectorhq.com/')));
  assert.ok(injections.every(c => c.world === 'MAIN' && c.target.documentIds.join() === 'doc'));
  assert.equal(calls.at(-1).data.city,'Demo');
});

test('wrong origin, document and subaccount never issue service calls', async () => {
  const {call, sender, calls, page} = setup();
  const request = {action:'requestRevex', method:'GET', endpoint:'/contacts/person', locationId:'clinic'};
  for (const from of [{...sender, frameId:1},{...sender, documentId:null},{...sender,tab:{url:'https://example.org/location/clinic/'}}]) {
    assert.equal((await call(request,from)).success,false);
  }
  for (const endpoint of ['/workflow/other', '/locations/other/customFields','/contacts/../users', 'https://example.org/']) {
    assert.equal((await call({...request, endpoint})).success,false);
  }
  page.location = new URL(app + '/location/another/contacts');
  assert.ok((await call(request)).error);
  assert.equal(calls.length,0);
});

test('PIT and AI stay separate. An existing AI key alone does not authorize workflow sharing', async () => {
  const {content,prefs,injections} = setup();
  const requests = [];
  content.fetch = async (url, options) => {
    requests.push({url,options});
    return {ok:true, status:200,json:async() => ({choices:[{message:{content:'test'}}]})};
  };
  Object.assign(prefs,{authMethod:'pit',ghlApiKey:'test-pit',openaiApiKey:'test-openai'});
  await content.ghlUtilsAPI.get('/contacts/person');
  assert.equal(injections.length,0);
  assert.equal(requests[0].url,'https://services.leadconnectorhq.com/contacts/person');
  const check = current => content.analyzeWorkflowWithAI({name:'sample'}, () => current);
  assert.equal(await check(true),null);
  prefs.aiAnalysisEnabled = true;
  assert.equal(await check(true),null);
  prefs.aiConsentVersion = 1;
  assert.equal(await check(false),null);
  assert.equal(requests.length,1);
  await check(true);
  assert.equal(requests[1].url,'https://api.openai.com/v1/chat/completions');
  assert.equal(requests[1].options.headers.Authorization,'Bearer test-openai');
  prefs.aiAnalysisEnabled=false;
  assert.equal(await check(true),null);
  assert.equal(requests.length,2);
});

test('workflow viewer resolves SPA routes on request and blocks exports from stale locations', async () => {
  const {content,events,calls} = setup();
  let result;
  const poll = () => events.content({action:'getWorkflowId'}, {id:'mock'}, v=>result=v);
  poll();
  assert.equal(result.workflowId,null);
  content.location = new URL(app + '/location/clinic/workflow/wf1');
  poll();
  assert.equal(result.workflowId,'wf1');
  content.console = {error() {}}; // Expected error for the rejected request.
  const response = await new Promise(done=>events.content({action:'exportAllWorkflows',locationId:'elsewhere'}, {id:'mock'}, done));
  assert.equal(response.success,false);
  assert.equal(calls.length,0);
  assert.equal(content.escapeCSV('=1+1'),"'=1+1");
});

test('each workflow export needs separate sharing confirmation as well as existing opt-in', async () => {
  const {content, events, prefs} = setup();
  Object.assign(prefs,{aiAnalysisEnabled:true,aiConsentVersion:1,openaiApiKey:'test-openai'});
  const exports = [], requests = [];
  const sample = {name:'Sample workflow', _id:'wf1', locationId:'clinic'};
  content.ghlUtilsRevex = {
    waitForReady: async () => true,
    get: async endpoint => ({data:endpoint === '/workflow/clinic' ? {workflows:[sample]} : sample})
  };
  content.fetch = async url => {
    requests.push(url);
    return {ok:true, json:async () => ({choices:[{message:{content:'test'}}]})};
  };
  content.analyzeGHLWorkflowComplete = wf => ({workflowName:wf.name,workflowId:wf._id,locationId:wf.locationId});
  content.downloadCSV = (csv, name) => exports.push({csv,name});
  const run = includeAI => new Promise(done=>events.content(
    {action:'exportAllWorkflows',locationId:'clinic',includeAI}, {id:'mock'}, done));
  assert.equal((await run(false)).success,true);
  assert.equal(requests.length,0);
  assert.equal((await run(true)).success,true);
  assert.equal(requests.length,1);
  prefs.aiConsentVersion = 0;
  assert.equal((await run(true)).success,true);
  assert.equal(requests.length,1);
  assert.equal(exports.length,3);
  for (const file of exports) {
    assert.match(file.csv,/Sample workflow,wf1/);
    assert.match(file.name,/^GHL_Workflows_Export_.*\.csv$/);
  }
});

test('workflow CSV preserves plain text while neutralizing spreadsheet operators', () => {
  const {content} = setup();
  const escape = content.escapeCSV;
  for (const text of ['=1+1','  +12','-42','@item','\u200b=1','＝1','＋2','－3','＠field']) {
    assert.equal(escape(text), "'" + text);
  }
  assert.equal(escape('=SUM(1,2)'), '"\'=SUM(1,2)"');
  assert.equal(escape('\t=1'), '"\'\t=1"');
  assert.equal(escape('First\rSecond'), '"First\rSecond"');
  assert.equal(escape('A, "quoted" field'), '"A, ""quoted"" field"');
  assert.equal(escape('North+West'), 'North+West');
  const row = content.convertAnalysisToCSV([{workflowName:'=1',workflowId:'wf1',aiAnalysis:{flowExplanation:'+2',concerns:'@note'}}]);
  assert.match(row,/\n'=1,wf1,/);
  assert.match(row,/,'\+2,'@note,/);
});

const agency = 'https://crm.agency.example';
const approved = agency + '/*';

test('an approved white-label domain keeps navigation and requests on that domain', async () => {
  const {call, tab, sender, calls, page} = setup(agency + '/v2/location/clinic/contacts/detail/contact1', [approved]);
  const go = fields => call({action:'navigate', locationId:'clinic', ...fields});
  assert.equal((await go({type:'workflow', id:'wf_2'})).url, agency + '/location/clinic/workflow/wf_2');
  assert.equal((await go({type:'section', command:'/contacts'})).url, agency + '/v2/location/clinic/contacts');
  const request = {action:'requestRevex', method:'GET', endpoint:'/contacts/person', locationId:'clinic'};
  assert.equal((await call(request)).success, true);
  assert.ok(calls[0].url.startsWith('https://backend.leadconnectorhq.com/'));
  page.location = new URL('https://crm.other.example/v2/location/clinic/contacts');
  assert.ok((await call(request)).error);
  assert.equal(calls.length, 1);
  tab.url = agency + '/v2/location/clinic/page-builder/step_1';
  assert.equal((await call({action:'openPageBuilder'}, {...sender, url:tab.url})).url, agency + '/location/clinic/page-builder/step_1');
});

test('unapproved domains, wildcards and revoked domains get no access', async () => {
  const {call, permissions, calls, created} = setup(agency + '/v2/location/clinic/contacts', ['https://*/*', 'https://*.example/*', 'http://crm.agency.example/*']);
  const cmd = {action:'navigate', type:'workflow', id:'wf_2'};
  const request = {action:'requestRevex', method:'GET', endpoint:'/contacts/person', locationId:'clinic'};
  for (const req of [cmd, request, {action:'syncDomains'}, {action:'checkDomain'}]) assert.ok((await call(req)).error);
  permissions.push(approved);
  assert.equal((await call(cmd)).success, true);
  permissions.pop();
  assert.equal((await call(cmd)).success, false);
  assert.equal((await call(request)).success, false);
  assert.equal(calls.length, 0);
  assert.equal(created.length, 1);
});

test('the last HighLevel domain is used from other tabs only while it is approved', async () => {
  const {call, permissions, synced} = setup('https://example.com/', [approved]);
  const cmd = {action:'navigate', type:'form', id:'f1', locationId:'clinic'};
  synced.locationHost = 'crm.agency.example';
  assert.equal((await call(cmd, popup)).url, agency + '/v2/location/clinic/form-builder-v2/f1');
  permissions.pop();
  assert.equal((await call(cmd, popup)).url, app + '/v2/location/clinic/form-builder-v2/f1');
});

test('scripts and menus follow approved domains, and open tabs are set up once', async () => {
  const {events, permissions, registered, menus, injections, calls, page} = setup(agency + '/', [approved]);
  await events.added({origins:[approved]});
  const [group] = JSON.parse(source('manifest.json')).content_scripts;
  assert.equal(registered.length, 1);
  assert.equal(registered[0].matches.join(), approved);
  assert.equal(registered[0].js.join(), group.js.join());
  assert.ok(menus.length === 6 && menus.every(m => m.documentUrlPatterns.includes(approved)));
  assert.equal(injections.filter(i => i.files).length, 2);
  assert.equal(calls.at(-1).request.action, 'showToast');
  page.GHLCommands = {};
  await events.added({origins:[approved]});
  assert.equal(injections.filter(i => i.files).length, 2);
  assert.equal(registered.length, 1);
  permissions.pop();
  await events.removed();
  assert.equal(registered.length, 0);
  assert.ok(menus.length === 6 && menus.every(m => !m.documentUrlPatterns.includes(approved)));
});

test('the popup is offered a domain only when HighLevel is running there', async () => {
  const check = {action:'checkDomain'};
  const available = async (url, origins) => (await setup(url, origins).call(check, popup)).available;
  assert.equal(await available(agency + '/login'), true);
  assert.equal(await available(agency + '/login', [approved]), false);
  assert.equal(await available(app + '/'), false);
  assert.equal(await available('http://crm.agency.example/v2/location/one/dashboard'), false);
  assert.equal(await available('https://crm.agency.example:8443/v2/location/one/dashboard'), false);
  const other = setup('https://gym.example/location/boston');
  other.page.document = {querySelector: () => null};
  other.page.setTimeout = fn => fn();
  assert.equal((await other.call(check, popup)).available, false);
  assert.equal(other.injections.length, 1);
});

test('agency sign-in and builder pages retain the approved host and never mix fallback locations', async () => {
  const {call, page, synced, tab, created} = setup(agency + '/login', [approved]);
  const cmd = {action:'navigate', type:'form', id:'f1', locationId:'clinic'};
  assert.equal((await call(cmd, popup)).url, agency + '/v2/location/clinic/form-builder-v2/f1');
  page.__NUXT__ = {pageData:{pageId:'entry', locationId:'clinic'}};
  assert.equal((await call({action:'openPageBuilder'}, popup)).url, agency + '/location/clinic/page-builder/entry');
  Object.assign(synced, {locationId:'clinic', locationHost:'app.gohighlevel.com'});
  assert.equal((await call(cmd, popup)).success, false);
  tab.url = 'https://example.com/';
  synced.locationId = 'another';
  assert.equal((await call(cmd, popup)).success, false);
  tab.url = contacts;
  assert.equal((await call({...cmd,sourceHost:'crm.agency.example'}, popup)).success, false);
  assert.equal(created.length, 2);
});

test('direct white-label workflow and page builder links offer access before the app loads', async () => {
  for (const path of ['/location/clinic/workflow/wf/status', '/location/clinic/page-builder/landing']) {
    const {call, injections} = setup(agency + path);
    const info = await call({action:'checkDomain'}, popup);
    assert.equal(info.available, true);
    assert.equal(info.host, 'crm.agency.example');
    assert.equal(injections.length, 0);
  }
});

// Run the popup's actual click and submit handlers with only the DOM methods they use.
async function openPopup(url, prefs = {}, origins = []) {
  const elements = {}, writes = [], commands = [], prompts = [];
  function element() {
    const classes = new Set();
    return {
      value:'', children:[], add() {}, addEventListener() {}, setAttribute() {}, removeAttribute() {}, scrollIntoView() {},
      classList: {toggle: (name,on) => on ? classes.add(name) : classes.delete(name), contains: name => classes.has(name)},
      replaceChildren(...items) {this.children = items;}, append(...items) {this.children.push(...items);}
    };
  }
  const document = {
    getElementById: id => elements[id] ||= element(), createElement: element,
    createTextNode: text => text, querySelectorAll: () => []
  };
  const chrome = {
    permissions: {getAll: async () => ({origins})},
    tabs: {query: async () => [{id:48,url}], sendMessage: async (id, body) => {commands.push(body); return {success:true};}},
    runtime: {
      onMessage:{addListener() {}},
      sendMessage:async req => req.action === 'checkDomain' ? {available:true, host:new URL(url).hostname} : {success:true, aliases:[]}
    }
  };
  const GHLSettings = {get:async () => prefs, set:async data => writes.push(data)};
  const env = vm.createContext({
    chrome, document, GHLSettings, URL, Option:function() {}, window:{scrollTo() {}},
    confirm: text => {prompts.push(text); return true;}
  });
  for (const file of ['commands.js','domains.js','popup.js']) vm.runInContext(source(file),env,{filename:file});
  await new Promise(resolve => setImmediate(resolve));
  return {elements, chrome, writes, commands, prompts};
}

test('popup verifies actual Chrome permissions when turning a white-label site on or off', async () => {
  const origins = [];
  const {elements, chrome} = await openPopup(agency + '/login', {}, origins);
  chrome.permissions.request = async () => false;
  await elements.enableDomain.onclick();
  assert.match(elements.error.textContent, /not granted/);
  assert.equal(elements.enableDomain.disabled, false);
  chrome.permissions.request = async () => true;
  await elements.enableDomain.onclick();
  assert.match(elements.error.textContent, /Could not turn on/);
  chrome.permissions.request = async () => {origins.push(approved); return true;};
  await elements.enableDomain.onclick();
  assert.match(elements.domainText.textContent, /is on for crm.agency.example/);
  const remove = () => elements.domainList.children[0].children[1].onclick();
  chrome.permissions.remove = async () => false;
  await remove();
  assert.match(elements.settingsMessage.textContent, /Could not turn off/);
  assert.equal(elements.domains.hidden, false);
  chrome.permissions.remove = async () => {origins.pop(); return true;};
  await remove();
  assert.match(elements.settingsMessage.textContent, /Turned off/);
  assert.equal(elements.domains.hidden, true);
});

test('popup saves a new fallback ID with its domain and leaves an unchanged pair untouched', async () => {
  const {elements, writes} = await openPopup(agency + '/login', {locationId:'clinic'}, [approved]);
  elements.settingsBtn.onclick();
  const save = () => elements.preferences.onsubmit({preventDefault() {}});
  await save();
  assert.equal('locationId' in writes[0], false);
  assert.equal('locationHost' in writes[0], false);
  elements.locationIdInput.value = 'office';
  await save();
  assert.equal(writes[1].locationId, 'office');
  assert.equal(writes[1].locationHost, 'crm.agency.example');
});

test('export waits for unsaved AI consent and key changes before confirmation or any request', async () => {
  const prefs = {aiAnalysisEnabled:true, aiConsentVersion:1, openaiApiKey:'sample'};
  const {elements, prompts, commands} = await openPopup(contacts, prefs);
  elements.settingsBtn.onclick();
  elements.aiAnalysisToggle.checked = false;
  await elements.exportAllWorkflows.onclick();
  assert.match(elements.exportProgress.textContent, /Save your AI settings/);
  elements.aiAnalysisToggle.checked = true;
  elements.openaiApiKeyInput.value = 'changed';
  await elements.exportAllWorkflows.onclick();
  assert.equal(prompts.length, 0);
  assert.equal(commands.length, 0);
  elements.aiAnalysisToggle.checked = false;
  await elements.preferences.onsubmit({preventDefault() {}});
  await elements.exportAllWorkflows.onclick();
  assert.equal(prompts.length, 0);
  assert.equal(commands.at(-1).action, 'exportAllWorkflows');
  assert.equal(commands.at(-1).includeAI, false);
});
