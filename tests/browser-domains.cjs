// Run with node tests/browser-domains.cjs after building.
// A synthetic HighLevel app on a white-label domain. Chrome's permission prompt
// cannot be clicked in a test, so it is approved ahead of time from
// chrome://extensions. The popup's own Turn on button then completes at once.
const assert = require('node:assert/strict');
const path = require('node:path');
const verifyNewTab = require('./verify-new-tab.cjs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const extension = path.resolve(process.env.GHL_TEST_DIR || path.join(__dirname, '../build-system/dist'));
const output = path.resolve(__dirname, '../build-system/test-results');
require('node:fs').mkdirSync(output, {recursive: true});
const host = 'crm.agency.example', site = 'https://' + host, pattern = site + '/*';
const base = site + '/v2/location/Studio_North';
const contact = 'Contact_123456789';
const fixture = `<!doctype html><title>Agency CRM</title><h1>Agency CRM</h1><div id="app"></div><script>
window.requests = [];
document.getElementById('app').__vue_app__ = {config:{globalProperties:{revexBackendService:{
  async get(url) {
    requests.push(url);
    if (url.includes('/workflow/')) return {status:200, data:{rows:[{_id:'Workflow_A7n4xPKz01', name:'Customer onboarding'}]}};
    if (url.includes('/customFields')) return {status:200, data:{customFields:[]}};
    return {status:200, data:{contact:{id:'${contact}', firstName:'Morgan', email:'morgan@example.com'}}};
  }
}}}};
</script>`;

async function run() {
  const context = await chromium.launchPersistentContext('', {
    headless: true, executablePath: process.env.CHROME_PATH || chromium.executablePath(), viewport: {width: 1280, height: 800},
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-background-networking']
  });
  context.setDefaultTimeout(6500);
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') return route.continue();
    if (url.pathname === '/favicon.ico') return route.fulfill({status: 204});
    if ([site, 'https://other.example'].includes(url.origin)) return route.fulfill({contentType: 'text/html', body: fixture});
    return route.abort();
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const extId = new URL(worker.url()).hostname;
    const admin = await context.newPage();
    await admin.goto('chrome://extensions');
    const access = (method, origin = pattern) => admin.evaluate(([method, id, origin]) =>
      chrome.developerPrivate[method](id, origin), [method, extId, origin]);
    const scripts = () => worker.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    const openPopup = async page => {
      await page.bringToFront();
      const created = context.waitForEvent('page');
      await worker.evaluate(() => chrome.tabs.create({url: chrome.runtime.getURL('popup.html'), active: false}));
      const popup = await created;
      await popup.locator('#settingsBtn:enabled').waitFor();
      return popup;
    };
    const page = context.pages()[0];
    const dialog = page.locator('#ghl-utils-quick-nav-overlay');
    const input = page.locator('#ghl-utils-quick-nav-input');

    await page.goto(base + '/dashboard');
    await page.bringToFront();
    await page.waitForTimeout(400);
    await page.keyboard.press('/');
    await page.waitForTimeout(200);
    assert.equal(await dialog.count(), 0);
    assert.equal((await scripts()).length, 0);
    console.log('PASS nothing runs before the domain is turned on');

    // A popup opened as a tab does not get activeTab, so supply the address that
    // a toolbar click would reveal.
    await access('addHostPermission');
    const reveal = url => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = async filter => (await query(filter)).map(tab => tab.active && !tab.url ? {...tab, url} : tab);
    };
    await worker.evaluate(reveal, page.url());
    await context.addInitScript(`if (location.protocol === 'chrome-extension:') (${reveal})(${JSON.stringify(page.url())})`);
    const offer = await openPopup(page);
    await offer.locator('#domainText').filter({hasText: host}).waitFor();
    await offer.locator('body').screenshot({path: path.join(output, 'white-label-offer.png')});
    await offer.locator('#enableDomain').click();
    await offer.locator('#domainText').filter({hasText: 'is on for ' + host}).waitFor();
    assert.equal(await offer.locator('#currentLocation').innerText(), 'Studio_North');
    await offer.locator('body').screenshot({path: path.join(output, 'white-label-on.png')});
    await offer.close();
    await page.bringToFront();
    await page.waitForFunction(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', {key: '/', bubbles: true, cancelable: true, composed: true}));
      return document.querySelector('#ghl-utils-quick-nav-overlay');
    }, null, {polling: 100});
    assert.equal(await dialog.count(), 1);
    assert.deepEqual((await scripts())[0].matches, [pattern]);
    await input.fill('/w onboarding');
    await dialog.getByText('Customer onboarding').waitFor();
    await page.screenshot({path: path.join(output, 'white-label-palette.png')});
    await page.keyboard.press('Enter');
    await page.waitForURL(site + '/location/Studio_North/workflow/Workflow_A7n4xPKz01');
    console.log('PASS the open tab works without a refresh, search runs and the result stays on the domain');

    await page.goto(base + '/contacts/detail/' + contact);
    const inspect = page.locator('#ghl-utils-field-inspector-btn');
    await inspect.click();
    await page.getByText('morgan@example.com').first().waitFor();
    assert.equal(await inspect.count(), 1);
    await page.goto(base + '/dashboard');
    await page.waitForFunction(() => document.readyState === 'complete');
    const popup = await openPopup(page);
    assert.equal(await popup.locator('#currentLocation').innerText(), 'Studio_North');
    assert.equal(await popup.locator('#domainOffer').isVisible(), false);
    const created = context.waitForEvent('page');
    await popup.locator('#searchInput').fill('/c ' + contact);
    await popup.keyboard.press('Enter');
    const opened = await created;
    await verifyNewTab(opened, base + '/contacts/detail/' + contact);
    await opened.close();
    if (!popup.isClosed()) await popup.close();
    console.log('PASS field inspector, popup location and popup navigation');

    const settings = await openPopup(page);
    await settings.locator('#settingsBtn').click();
    await settings.locator('#domainList').getByText(host).waitFor();
    await settings.locator('body').screenshot({path: path.join(output, 'white-label-settings.png')});
    await settings.getByRole('button', {name: 'Turn off ' + host}).click();
    await settings.locator('#settingsMessage').filter({hasText: 'Turned off'}).waitFor();
    assert.equal(await settings.locator('#domains').isVisible(), false);
    assert.equal((await scripts()).length, 0);
    await settings.close();
    await page.reload();
    await page.waitForTimeout(400);
    await page.keyboard.press('/');
    await page.waitForTimeout(200);
    assert.equal(await dialog.count(), 0);
    console.log('PASS turning the domain off stops the tools');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
