// Run with node tests/browser-editing.cjs after building.
// Record links, bulk edits, token search and page controls against sample data.
const assert = require('node:assert/strict');
const path = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const extension = path.resolve(process.env.GHL_TEST_DIR || path.join(__dirname, '../build-system/dist'));
const host = 'https://app.gohighlevel.com';
const base = host + '/v2/location/Studio_North';
const ids = Array.from({length: 7}, (_, i) => 'ContactSample0000000' + i);
const oldId = 'AAAAaaaa11112222BBBB', newId = 'CCCCcccc33334444DDDD';
const fixture = `<!doctype html><title>Contacts</title><div id="app"><table>
<tr><td class="mixed"><b>ID</b> ${oldId}</td></tr>
${ids.map(id => `<tr id="${id}"><td><input type="checkbox" id="${id}"></td><td>Sample</td></tr>`).join('')}</table></div>
<script>
const text = document.querySelector('.mixed').lastChild;
const contacts = Object.fromEntries(${JSON.stringify(ids)}.map((id, i) => [id, {id, locationId:'Studio_North', city:'City '+i, tags:['Existing'], customFields:[{id:'color',value:'Red'}]}]));
contacts[${JSON.stringify(ids[1])}].tags = ['existing', 'vip'];
const writes = [];
let failing = '', delay = 0;
document.getElementById('app').__vue_app__ = {config:{globalProperties:{revexBackendService:{
  async get(url) {
    if (url.endsWith('/customFields')) return {status:200,data:{customFields:[{id:'color',name:'Color'}]}};
    return {status:200,data:{contact:structuredClone(contacts[url.split('/').pop()])}};
  },
  async put(url, data) {
    const id = url.split('/').pop();
    if (delay) await new Promise(done => setTimeout(done, delay));
    if (id === failing) throw Error('Synthetic failure');
    writes.push(id);
    Object.assign(contacts[id], structuredClone(data));
    return {status:200,data:{}};
  }
}}}};
</script>`;

async function run() {
  const context = await chromium.launchPersistentContext('', {
    headless: true, executablePath: process.env.CHROME_PATH || chromium.executablePath(), viewport: {width: 1280, height: 900},
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking']
  });
  context.setDefaultTimeout(6500);
  const tokenRequests = [], errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route('**/*', route => {
    const request = route.request(), url = new URL(request.url());
    if (url.protocol === 'chrome-extension:') return route.continue();
    if (url.origin === host) return route.fulfill({contentType: 'text/html', body: fixture});
    if (url.origin !== 'https://services.leadconnectorhq.com') return route.abort();
    const headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,version,content-type'};
    if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers});
    tokenRequests.push({method: request.method(), path: url.pathname + url.search, data: request.postDataJSON()});
    if (url.pathname === '/workflows/') return route.fulfill({headers, json: {workflows: [{id: 'Workflow_1', name: 'Welcome email'}, {id: 'Workflow_2', name: 'Billing'}]}});
    if (url.pathname === '/contacts/search') return route.fulfill({headers, json: {contacts: [{id: 'Contact_1', firstName: 'Morgan', lastName: 'Reed'}]}});
    return route.fulfill({status: 404, headers, json: {}});
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const page = context.pages()[0];
    await page.goto(base + '/contacts/smart_list/All');

    // A framework updates, clears, moves and removes the text node it created.
    const mixed = page.locator('.mixed'), link = mixed.locator('a');
    const linkText = async expected => {
      await page.waitForFunction(value => (document.querySelector('.mixed a')?.textContent || '') === value, expected);
      if (expected) assert.match(await link.getAttribute('href'), new RegExp(expected + '$'));
    };
    await linkText(oldId);
    await page.evaluate(id => { text.nodeValue = ' ' + id; }, newId);
    await linkText(newId);
    assert.equal(await mixed.innerText(), 'ID ' + newId);
    await page.evaluate(() => { text.nodeValue = ''; });
    await linkText('');
    assert.equal(await mixed.innerText(), 'ID');
    await page.evaluate(id => { text.nodeValue = id; }, oldId);
    await linkText(oldId);
    await page.evaluate(() => text.parentNode.prepend(text));
    await page.waitForFunction(id => document.querySelector('.mixed').textContent === id + 'ID', oldId);
    await linkText(oldId);
    await page.evaluate(() => text.remove());
    await linkText('');
    assert.equal(await mixed.innerText(), 'ID');
    console.log('PASS record links follow updated, cleared, moved and removed text');

    const modal = page.locator('#ghl-utils-bulk-edit-modal');
    const apply = modal.locator('#ghl-utils-apply-btn'), cancel = modal.locator('#ghl-utils-cancel-btn');
    const results = modal.locator('#ghl-utils-results'), confirmation = modal.locator('#ghl-utils-confirm');
    const state = expression => page.evaluate(expression);
    const start = async (field, action, value) => {
      await page.locator('#ghl-utils-bulk-edit-btn').click();
      await modal.locator('#ghl-utils-field-select').selectOption(field);
      if (action) await modal.locator('#ghl-utils-action-select').selectOption(action);
      if (value) await modal.locator('#ghl-utils-new-value').fill(value);
      await apply.click();
    };
    for (const id of ids) await page.locator('input#' + id).check();
    await page.locator('#ghl-utils-bulk-edit-btn', {hasText: '(7)'}).waitFor();

    // Adding is the default for tags. Nothing is sent before confirmation.
    await start('tags', null, 'VIP, New');
    await confirmation.filter({hasText: 'Add the tags VIP, New to 7 contacts? Existing tags stay.'}).waitFor();
    assert.equal(await state('writes.length'), 0);
    await cancel.click();
    assert.equal(await confirmation.isHidden(), true);
    await modal.locator('#ghl-utils-new-value').fill('VIP');
    await apply.click();
    await apply.click();
    await results.getByText('Updated: 6').waitFor();
    await results.getByText('Already had these tags: 1').waitFor();
    assert.deepEqual(await state(`contacts['${ids[0]}'].tags`), ['Existing', 'VIP']);
    await results.locator('#ghl-utils-undo-btn').click();
    await results.getByText('Restored: 6').waitFor();
    assert.deepEqual(await state(`contacts['${ids[0]}'].tags`), ['Existing']);
    assert.deepEqual(await state(`contacts['${ids[1]}'].tags`), ['existing', 'vip']);
    await cancel.click();
    await modal.waitFor({state: 'detached'});

    await start('tags', 'set', 'Only');
    await confirmation.filter({hasText: 'Replace every existing tag with Only'}).waitFor();
    await cancel.click();
    await cancel.click();

    await state(`failing = '${ids[2]}'`);
    await start('city', null, 'Demo');
    await apply.click();
    await results.getByText('Failed, check these: 1').waitFor();
    assert.match(await results.locator('details[open] a').getAttribute('href'), new RegExp('/contacts/detail/' + ids[2] + '$'));
    await results.locator('#ghl-utils-undo-btn').click();
    await results.getByText('Restored: 6').waitFor();
    assert.deepEqual(await state('Object.values(contacts).map(contact => contact.city)'), ids.map((_, i) => 'City ' + i));
    await cancel.click();

    await state("failing = ''");
    await start('customField.color', 'clear');
    await apply.click();
    await results.getByText('Updated: 7').waitFor();
    assert.equal(await state(`contacts['${ids[0]}'].customFields[0].value`), '');
    await results.locator('#ghl-utils-undo-btn').click();
    await results.getByText('Restored: 7').waitFor();
    assert.equal(await state(`contacts['${ids[0]}'].customFields[0].value`), 'Red');
    await cancel.click();

    // Stopping, or leaving the list, still accounts for every contact.
    for (const leave of [() => cancel.click(), () => state("history.pushState({}, '', '/v2/location/Studio_North/dashboard')")]) {
      await state('delay = 400; writes.length = 0');
      await start('city', null, 'Partial');
      await apply.click();
      await modal.getByText('Updated 0 of 7').waitFor();
      await leave();
      await results.getByText('Updated: 5').waitFor();
      await results.getByText('Not started: 2').waitFor();
      assert.equal(await state('writes.length'), 5);
      await state('delay = 0');
      await cancel.click();
      await modal.waitFor({state: 'detached'});
    }
    console.log('PASS bulk edit confirmation, added tags, undo, failures, stopping and leaving the page');

    // Content scripts share one world, so timers they start can be counted there.
    const isolated = func => worker.evaluate(async code => {
      const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
      const func = code === 'count' ? () => window.timersStarted : () => {
        const original = window.setInterval;
        window.timersStarted = 0;
        window.setInterval = (...args) => { window.timersStarted++; return original(...args); };
      };
      return (await chrome.scripting.executeScript({target: {tabId: tab.id}, func}))[0].result;
    }, func);
    await isolated('watch');
    for (const id of ids.slice(0, 3)) {
      await state(`history.pushState({}, '', '/v2/location/Studio_North/contacts/detail/${id}')`);
      await page.locator('#ghl-utils-field-inspector-btn').waitFor();
      await state("history.pushState({}, '', '/v2/location/Studio_North/dashboard')");
      await page.locator('#ghl-utils-field-inspector-btn').waitFor({state: 'detached'});
    }
    assert.equal(await isolated('count'), 0);
    console.log('PASS contact pages leave no timers behind');

    await worker.evaluate(async () => {
      await chrome.storage.sync.set({authMethod: 'pit'});
      await chrome.storage.local.set({ghlApiKey: 'sample-token'});
    });
    const palette = page.locator('#ghl-utils-quick-nav-overlay'), input = palette.locator('input');
    await page.keyboard.press('/');
    await input.fill('/w welcome');
    await palette.getByText('Welcome email').waitFor();
    assert.equal(await palette.locator('[role=option]').count(), 1);
    await input.fill('/c morgan');
    await palette.getByText('Morgan Reed').waitFor();
    assert.deepEqual(tokenRequests, [
      {method: 'GET', path: '/workflows/?locationId=Studio_North', data: null},
      {method: 'POST', path: '/contacts/search', data: {locationId: 'Studio_North', page: 1, pageLimit: 20, query: 'morgan'}}
    ]);
    console.log('PASS token search uses the published API');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
