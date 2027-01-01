// Run with node tests/browser.cjs after building.
// Chrome for Testing with an ephemeral profile. All web requests are intercepted,
// including top-level navigations. The HighLevel and Revex fixtures are local.
const assert = require('node:assert/strict');
const path = require('node:path');
const verifyNewTab = require('./verify-new-tab.cjs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const executablePath = process.env.CHROME_PATH || chromium.executablePath();
const extension = path.resolve(process.env.GHL_TEST_DIR || path.join(__dirname, '../build-system/dist'));
const loc = 'Studio_North', other = 'Studio_West';
const host = 'https://app.gohighlevel.com';
const base = host + '/v2/location/' + loc;
const crm = base + '/automation/workflows';
const output=path.resolve(__dirname,'../build-system/test-results');
require('node:fs').mkdirSync(output,{recursive:true});
const images = name => path.join(output,name + '.png');
const workflows = [
  ['Customer onboarding', 'Workflow_A7n4xPKz01'],
  ['Customer onboarding · book a call', 'Workflow_B2G9rPTn32'],
  ['Customer onboarding · welcome email', 'Workflow_C8v9az3F19'],
  ['Partner onboarding', 'Workflow_D1aUy8N150'],
  ['Team onboarding', 'Workflow_E8nYqhkA71'],
  ['Event follow-up', 'Workflow_F7jUqz2G50'],
  ['New lead notification', 'Workflow_G7K3m0SV24'],
  ['Appointment reminder', 'Workflow_H3mhjtwz41'],
  ['Collect customer feedback', 'Workflow_J8sjanTf67']
];
const fixture = `<!doctype html><html lang="en"><title>Automation · Demo workspace</title>
<meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#f3f6fa;color:#1e3342;font:14px/1.5 system-ui,sans-serif}
#app{display:grid;grid-template-columns:214px 1fr;min-height:100vh}
#app aside{background:#203341;color:#edf9fd;padding:30px 12px}#app aside strong{font-size:19px;display:block;margin:0 14px 35px}
#app aside div{margin:6px 0;padding:10px 14px;border-radius:6px;display:flex;align-items:center;gap:13px}
#app aside div:first-of-type{margin:0 0 32px;border:1px solid #728493}
#app aside div:not(:first-of-type):before{content:"";width:13px;height:13px;border:2px solid #b8cfdd;border-radius:4px}
.active{background:#456175;color:white;font-weight:600}
main{min-width:0}header{background:white;border-bottom:1px solid #dfe5e7;display:flex;height:70px;align-items:center;padding:0 36px;gap:28px}
header strong{font-size:18px}header span:last-child{margin-left:auto}section{margin:32px 36px}
.row{display:flex;align-items:center;justify-content:space-between}
h2{font-size:24px;font-weight:600}#app button{background:#2467be;color:white;padding:12px 18px;border:0;border-radius:7px;font:inherit}
input{padding:10px 14px;font:inherit;border:1px solid #d2dfe7;border-radius:6px;margin:8px 0 20px}
table{border:1px solid #dde6ec;border-radius:10px;border-spacing:0;background:white;width:100%}
td,th{text-align:left;padding:16px 22px;border-bottom:1px solid #e5e9ed}th{color:#567084;font-weight:500;background:#eef3f8}td:first-child{font-weight:500}
td span{color:#146458;background:#dff6ec;border-radius:5px;padding:4px 10px;font-size:12px}
.flow{padding:20px 0 32px;margin:0;display:grid;justify-content:center;gap:32px;width:540px}
.node{position:relative;width:296px;text-align:left;display:flex;gap:14px;padding:14px;background:white;border-radius:10px;box-shadow:0 2px 4px #2637430a;border:1px solid #d1dfe8;align-items:center}
.node:not(:first-child):before{content:'';position:absolute;top:-33px;height:32px;left:50%;border-left:2px solid #b7c6ce}
.node i{display:grid;place-items:center;width:38px;height:38px;border-radius:10px;background:#e7f4ff;color:#2868a1;font-weight:600;font-style:normal}
.node:first-child i{background:#e7f5ed;color:#197046}
.node small{display:block;color:#547182;font-size:12px}.flow strong{font-size:15px}
</style>
<div id="app"><aside><strong>Demo workspace</strong><div>Studio North</div>
${['Dashboard','Conversations','Calendars','Contacts','Opportunities','Media','Marketing','Automation','Sites','Reporting','Settings'].map(label => '<div class="'+(label==='Automation'?'active':'')+'">'+label+'</div>').join('')}</aside>
<main><header><strong>Automation</strong><span>Workflows</span><span>Templates</span><span>Demo account</span></header>
<section><div class="row"><h2>Workflows</h2><button>+ Create workflow</button></div><div class="row"><input placeholder="Search workflows"><div contenteditable="true" aria-label="Notes"><p>Edit notes</p></div></div>
<table><thead><tr><th>Name</th><th>Enrolled</th><th>Updated</th><th>Status</th></tr></thead><tbody>
${workflows.map(([title],i)=>'<tr><td>'+title+'</td><td>'+(42+i*5)+'</td><td>Dec '+(12-i)+'</td><td><span>Published</span></td></tr>').join('')}
</tbody></table></section></main></div>
<script>
const workflows = ${JSON.stringify(workflows)};
window.searches = [];
const steps = [
  ['add_contact_tag','Mark as new customer','Add tags',{tags:['new-customer','onboarding']}],
  ['send_email','Send welcome email','Email',{subject:'Welcome to Studio North',body:'Here is how to get started.'}],
  ['wait','Wait one day','Delay',{duration:1}],
  ['send_sms','Offer a welcome call','SMS',{message:'Reply to book a welcome call.'}],
  ['add_contact_tag','Mark follow-up sent','Add tags',{tags:['follow-up']}]
];
if (location.pathname.endsWith('/workflow/'+workflows[0][1])) {
  document.querySelector('main section').innerHTML='<div class="row"><h2>Customer onboarding</h2></div><div class="flow">'+
    [['trigger','Welcome a new customer','Form submitted'],...steps].map(([,name,type],i)=>'<div class="node"><i>'+ (i || '✓') +'</i><div><small>'+type+'</small><strong>'+name+'</strong></div></div>').join('')+'</div>';
}
document.getElementById('app').__vue_app__ = {config:{globalProperties:{revexBackendService:{
  async get(url) {
    if (new URL(url).pathname.endsWith('/'+workflows[0][1])) {
      return {status:200,data:{_id:workflows[0][1],name:workflows[0][0],locationId:'${loc}',version:3,
        status:'published',createdAt:'2026-09-05T00:00:00Z',updatedAt:'2026-12-12T00:00:00Z',
        workflowData:{templates:steps.map(([type,name,label,attributes],i)=>({type,name,attributes,id:'step-0'+(i+1),order:i+1}))}
      }};
    }
    const query = new URL(url).searchParams.get('search');
    searches.push(query);
    if(query==='slow') await new Promise(r=>setTimeout(r,820));
    if(query==='error') throw Error('Synthetic failure');
    if(query==='slow') return {status:200,data:{rows:[{_id:'lag',name:'Stale result'}]}};
    if(query==='LongRecord-Name-123') return {status:200,data:{rows:[
      {_id:'first',name:query}, {_id:'second',name:query+' lead'}, {_id:'third',name:query+' reminder'},
      {_id:'fourth',name:query+' LEAD'}
    ]}};
    const rows = workflows.filter(([name])=>name.toLowerCase().includes((query||'').toLowerCase())).map(([name,_id])=>({name,_id}));
    return {status:200,data:{rows}};
  },
  async post(url,payload) {
    searches.push('contacts');
    if(payload.locationId !== '${loc}') throw Error('Incorrect location');
    return {status:200,data:{contacts:[{id:'Contact_123456789',contactName:'Morgan Reed',email:'morgan@example.com'},{id:'Contact_987654321',contactName:'Morgan Rivera',email:'rivera@example.com'},{id:'Contact_012345678',contactName:'<em>Untrusted name</em>'},{id:'bad/../route',contactName:'Invalid ID'},{id:'Foreign_123456789',contactName:'Foreign result',locationId:'${other}'}]}};
  }
}}}};
</script></html>`;

async function run() {
  const context = await chromium.launchPersistentContext('', {
    headless: true, executablePath, viewport:{width:1280,height:800},
    args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']
  });
  const blocked=[], errors=[];
  context.setDefaultTimeout(6500);
  context.on('weberror', error => errors.push(error.error().message));
  await context.route('**/*', route=>{
    const url = new URL(route.request().url());
    if (url.protocol === 'chrome-extension:') return route.continue();
    if (url.origin === host && route.request().isNavigationRequest()) return route.fulfill({status:200,contentType:'text/html',body:fixture});
    if (url.origin === host && url.pathname === '/favicon.ico') return route.fulfill({status:204});
    blocked.push(url.origin + url.pathname);
    return route.abort();
  });
  const page = context.pages()[0];
  async function stage(controller, locator='body') {
    if (process.env.DEBUG_GHL) console.log(await controller.locator(locator).innerText({timeout:500}));
  }
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const extId = new URL(worker.url()).hostname;
    const version = await worker.evaluate(()=>chrome.runtime.getManifest().version);
    const shortcuts = await worker.evaluate(()=>chrome.commands.getAll());
    assert.ok(shortcuts.find(item=>item.name==='open-command-palette')?.shortcut);
    assert.ok(shortcuts.find(item=>item.name==='open-page-builder')?.shortcut);
    console.log('Loaded',version,'commands',shortcuts.map(({name,shortcut})=>name+'='+shortcut));
    const popupPage = async () => {
      await page.bringToFront();
      const created = context.waitForEvent('page');
      await worker.evaluate(async()=>chrome.tabs.create({url:chrome.runtime.getURL('popup.html'),active:false}));
      const popup = await created;
      await popup.waitForURL('chrome-extension://'+extId+'/popup.html');
      await popup.locator('#settingsBtn:enabled').waitFor();
      return popup;
    };
    async function ready() {
      await page.waitForFunction(()=>document.readyState==='complete');
      await worker.evaluate(async url=>{
        for(let i=0;i<40;i++){
          const [tab]=await chrome.tabs.query({url});
          if(tab)try{
            const res=await chrome.tabs.sendMessage(tab.id,{action:'getLocationId'});
            if(res?.locationId) return;
          }catch{}
          await new Promise(r=>setTimeout(r,40));
        }
        throw Error('Content scripts did not load');
      },page.url());
    }
    const dialog = page.locator('#ghl-utils-quick-nav-overlay');
    const input = page.locator('#ghl-utils-quick-nav-input');
    const result = dialog.locator('[role=option]');
    const status = dialog.locator('[role=status]');
    const open = async () => {
      await page.keyboard.press('/');
      await dialog.waitFor();
      assert.equal(await input.inputValue(), '/');
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'detached'});
    };
    await page.goto(crm);
    await ready();
    await page.locator('main input').press('/');
    assert.equal(await page.locator('main input').inputValue(),'/');
    await page.locator('main input').fill('');
    await page.locator('[contenteditable] p').click();
    await page.keyboard.press('/');
    assert.equal(await dialog.count(),0);
    await page.locator('h2').click();
    await open();
    assert.equal(await result.count(),15);
    await page.mouse.move(50,75);
    await page.screenshot({path:images('chrome-commands')});
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Tab');
    assert.equal(await input.inputValue(),'/page ');
    await input.fill('/f bad/id');
    assert.match(await status.innerText(),/IDs/);
    await input.fill(host+'/location/'+other+'/workflow/abc');
    assert.match(await status.innerText(),/different location/);
    await input.fill('/w slow');
    await page.waitForFunction(()=>searches.includes('slow'));
    await input.fill('/w onboarding');
    await dialog.getByText('Partner onboarding',{exact:true}).waitFor();
    await page.keyboard.press('ArrowDown');
    assert.equal(await result.count(),5);
    await page.screenshot({path:images('chrome-workflow-search')});
    await input.fill('/c #Short_ID');
    assert.match(await status.innerText(),/Open ID Short_ID/);
    await input.fill('/w "LongRecord-Name-123"');
    await status.filter({hasText:'Check IDs'}).waitFor();
    assert.equal(await result.filter({hasText:'Same name'}).count(),2);
    assert.equal(await page.evaluate(()=>searches.includes('contacts')),false);
    const actions = dialog.getByRole('group',{name:'Record actions'});
    await page.keyboard.press('Shift+F10');
    await actions.getByText('Copy link').waitFor();
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Copy ID');
    await page.keyboard.press('Escape');
    await actions.waitFor({state:'hidden'});
    assert.equal(await input.evaluate(el=>el===document.activeElement),true);
    await input.fill('/c Morgan');
    await dialog.getByText('Morgan Reed').waitFor();
    assert.equal(await result.count(),3);
    assert.equal(await result.locator('em').count(),0);
    await input.fill('/w error');
    await status.filter({hasText:'Search unavailable'}).waitFor();
    await input.fill('/w missing');
    await status.filter({hasText:'No matches'}).waitFor();
    await close();
    console.log('PASS editing, slash, keyboard completion, location guard, workflow/contact mock search, empty/error states');
    const second=await context.newPage();
    await second.goto(host+'/v2/location/'+other+'/contacts');
    await page.bringToFront();
    await open();
    await input.fill('/c Morgan');
    await dialog.getByText('Morgan Reed').waitFor();
    await page.keyboard.press('ArrowDown');
    const created = context.waitForEvent('page');
    await page.keyboard.press('Control+Enter');
    const contact = await created;
    await verifyNewTab(contact,base+'/contacts/detail/Contact_987654321');
    await contact.close();
    await page.bringToFront();
    await close();
    await page.goto(base+'/contacts/detail/Contact_987654321');
    await ready();
    await open();
    await input.fill('/audit');
    await page.keyboard.press('Enter');
    await page.waitForURL(base+'/settings/audit/logs?documentId=Contact_987654321');
    await ready();
    await open();
    await input.fill('/a Morgan');
    await result.filter({hasText:'Morgan Rivera'}).click({button:'right'});
    await actions.getByText('Open contact').click();
    await page.waitForURL(base+'/contacts/detail/Contact_987654321');
    await ready();
    await page.mouse.move(50,75);
    await open();
    await input.fill('/c Morgan');
    await dialog.getByText('Morgan Reed').waitFor();
    await page.keyboard.press('Shift+F10');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForURL(base+'/settings/audit/logs?documentId=Contact_123456789');
    await ready();
    console.log('PASS explicit IDs, quoted names, duplicate detection, keyboard and mouse result actions');
    await page.keyboard.press('g');
    await page.keyboard.press('w');
    await page.waitForURL(crm);
    await ready();
    console.log('PASS two-location isolation, adjacent tab, contact audit shortcut, g then w');
    await second.close();
    await page.bringToFront();
    const searchPopup = await popupPage();
    await searchPopup.locator('#searchInput').fill('/c "Morgan');
    await searchPopup.keyboard.press('Enter');
    await searchPopup.locator('#error').filter({hasText:'double quotes'}).waitFor();
    await searchPopup.locator('#searchInput').fill('/c "Morgan"');
    await searchPopup.locator('#goButton').click();
    await dialog.getByText('Morgan Reed').waitFor();
    assert.equal(await input.inputValue(), '/contact "Morgan"');
    await page.bringToFront();
    await close();
    console.log('PASS toolbar quotes start a name search in the current location');
    const popup = await popupPage();
    await stage(popup);
    assert.equal(await popup.locator('#currentLocation').innerText(), loc);
    assert.equal(await popup.locator('#locationSource').innerText(),'Current location');
    await popup.locator('body').screenshot({path:images('chrome-popup')});
    await popup.locator('#searchInput').fill('/fo');
    await popup.keyboard.press('Tab');
    assert.equal(await popup.locator('#searchInput').inputValue(),'/form ');
    await popup.locator('#searchInput').fill(host+'/location/'+other+'/workflow/abc');
    await popup.keyboard.press('Enter');
    await popup.locator('#error').filter({hasText:'different location'}).waitFor();
    await popup.keyboard.press('Escape');
    await popup.locator('#shortcutsBtn').click();
    await popup.locator('#manager').waitFor();
    await popup.locator('body').screenshot({path:images('chrome-shortcuts')});
    await popup.locator('#shortcuts [data-home]').click();
    await popup.locator('#settingsBtn').click();
    await popup.locator('body').screenshot({path:images('chrome-settings')});
    await popup.locator('#aiAnalysisToggle').check();
    await popup.locator('#saveSettings').click();
    await popup.locator('#settingsMessage').filter({hasText:'OpenAI API key'}).waitFor();
    await popup.locator('#aiAnalysisToggle').uncheck();
    await popup.locator('#quickNavToggle').uncheck();
    await popup.locator('#saveSettings').click();
    await popup.locator('#settingsMessage').filter({hasText:'Saved'}).waitFor();
    assert.equal(await worker.evaluate(async()=> (await chrome.storage.sync.get('quickNavEnabled')).quickNavEnabled),false);
    await page.bringToFront();
    await page.keyboard.press('/');
    assert.equal(await dialog.count(),0);
    await popup.locator('#quickNavToggle').check();
    await popup.locator('#saveSettings').click();
    await popup.waitForFunction(async()=> (await chrome.storage.sync.get('quickNavEnabled')).quickNavEnabled);
    await page.bringToFront();
    await open();
    await close();
    console.log('PASS popup page, shortcuts manager, settings consent validation, saved preferences, keyboard re-enable');
    await popup.close();
    await page.bringToFront();
    await open();
    await input.fill('/w '+workflows[0][1]);
    await input.press('Enter');
    await page.waitForURL(host+'/location/'+loc+'/workflow/'+workflows[0][1]);
    await ready();
    const workflowPopup = await popupPage();
    await workflowPopup.locator('#analyzeWorkflow').click();
    await page.locator('#ghl-workflow-panel .ghl-wf-action-item').first().waitFor();
    const cards = await page.locator('#ghl-workflow-panel .ghl-wf-summary-number').allTextContents();
    assert.deepEqual(cards, ['5','0','2','3']);
    await page.bringToFront();
    await page.screenshot({path:images('chrome-analysis'), animations:'disabled'});
    await page.evaluate(()=>history.pushState({},'', '/v2/location/Studio_North/dashboard'));
    await page.locator('#ghl-workflow-panel').waitFor({state:'detached'});
    await open();
    await input.fill('/b');
    await input.press('Enter');
    await status.filter({hasText:/builder/}).waitFor();
    await close();
    await page.goto(base+'/funnels/DemoFunnel/preview/DemoPage');
    await ready();
    await open();
    await input.fill('/b');
    const builderTab = context.waitForEvent('page');
    await input.press('Enter');
    const builder = await builderTab;
    await verifyNewTab(builder,host+'/location/'+loc+'/page-builder/DemoPage');
    await builder.close();
    console.log('PASS workflow deep link, popup analysis, mock action totals, SPA cleanup, builder failure and success');
    const destination = host+'/location/'+loc+'/workflow/'+workflows[0][1];
    await page.goto(base+'/automation/workflow/'+workflows[0][1]);
    await ready();
    const create = await popupPage();
    await create.locator('#analyzeWorkflow').waitFor();
    const detected = await worker.evaluate(async()=>{
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      return chrome.tabs.sendMessage(tab.id,{action:'getWorkflowId'});
    });
    assert.equal(detected.workflowId, workflows[0][1]);
    await create.locator('#savePage').click();
    assert.equal(await create.locator('#aliasID').inputValue(),workflows[0][1]);
    await create.locator('#aliasName').fill('/onboard');
    await create.locator('#createShortcut button').click();
    await create.locator('#saved button').first().filter({hasText:'onboard'}).waitFor();
    await create.locator('body').screenshot({path:images('chrome-shortcuts-saved')});
    await create.close();
    await page.goto(crm);
    await ready();
    const toggle = await worker.evaluate(async()=>{
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      return chrome.tabs.sendMessage(tab.id,{action:'toggleCommandPalette'});
    });
    assert.equal(toggle.success,true);
    await input.fill('/onboard');
    await result.filter({hasText:'onboard'}).waitFor();
    await input.press('Enter');
    await page.waitForURL(destination);
    await page.goto(host+'/v2/location/'+other+'/dashboard');
    await ready();
    const elsewhere = await popupPage();
    await elsewhere.locator('#shortcutsBtn').click();
    await elsewhere.locator('#manager').waitFor();
    assert.equal(await elsewhere.locator('#saved button').count(),0);
    await elsewhere.close();
    await open();
    await input.fill('/onboard');
    await status.filter({hasText:'Unknown'}).waitFor();
    await close();
    await page.goto(crm);
    await ready();
    const remove = await popupPage();
    await remove.locator('#shortcutsBtn').click();
    await remove.getByRole('button',{name:'Delete /onboard'}).click();
    await remove.locator('#saved button').first().waitFor({state:'detached'});
    await remove.close();
    await page.bringToFront();
    await open();
    await input.fill('/onboard');
    await status.filter({hasText:'Unknown'}).waitFor();
    await close();
    console.log('PASS save workflow, launch custom command, enforce location, delete and recheck');
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS no page errors or external requests');
  } catch(err) {
    console.error({errors,blocked,urls:context.pages().map(page=>page.url())});
    for(const p of context.pages()) await stage(p).catch(()=>{});
    throw err;
  } finally {
    await context.close();
  }
}

run().catch(e=>{console.error(e);process.exitCode=1});
