const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.env.GHL_TEST_DIR || path.resolve(__dirname,'..');
function setup(){
  const data={}, popup='chrome-extension://test/popup.html';
  let listener;
  const chrome={permissions:{getAll:async()=>({origins:['https://crm.agency.example/*']})},storage:{local:{async get(k){return {[k]:data[k]};},async set(d){Object.assign(data,d);}}},
    runtime:{id:'test',getURL:name=>'chrome-extension://test/'+name,onMessage:{addListener(fn){listener=fn;}}}};
  const env=vm.createContext({chrome,URL});
  for(const file of ['commands.js','domains.js','shortcuts.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),env);
  return (action,extra={},url=popup)=>new Promise(resolve=>listener({action,locationId:'one',...extra},{url,id:'test'},resolve));
}
const alias={name:'onboard',id:'welcome',type:'workflow'};
test('saved commands are per location and only editable in the popup',async()=>{
  const send=setup();
  const page='https://app.gohighlevel.com/v2/location/one/dashboard';
  assert.ok((await send('saveShortcut',{alias},page)).error);
  assert.equal((await send('saveShortcut',{alias})).aliases.length,1);
  assert.ok((await send('saveShortcut',{alias})).error);
  assert.equal((await send('commandContext',{},page)).aliases[0].name,'onboard');
  assert.equal((await send('commandContext',{},page.replace('app.gohighlevel.com','crm.agency.example'))).aliases[0].name,'onboard');
  assert.ok((await send('commandContext',{},page.replace('app.gohighlevel.com','crm.other.example'))).error);
  assert.ok((await send('commandContext',{locationId:'two'},page)).error);
  assert.equal((await send('commandContext',{locationId:'two'})).aliases.length,0);
  assert.equal((await send('deleteShortcut',{name:'onboard'})).aliases.length,0);
});
test('reserved commands and unsafe destinations are rejected',async()=>{
  const send=setup();
  for(const invalid of [{id:'../other'},{name:'audit'},{type:'constructor'},{type:'https://example.org'}])
    assert.ok((await send('saveShortcut',{alias:{...alias,...invalid}})).error);
});
