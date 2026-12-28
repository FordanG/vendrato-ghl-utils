(() => {
  const $ = id => document.getElementById(id);
  const C = GHLCommands;
  const input = $('searchInput'), list = $('suggestions');
  const ctx = {sections:true, aliases:[]};
  const prefs = ['authMethod','locationId','ghlApiKey','openaiApiKey','quickNavEnabled','fieldInspectorEnabled','aiAnalysisEnabled','aiConsentVersion'];
  let tab, active, settings, resource, rows = [], selected = 0;
  const message = (action, data={}) => chrome.runtime.sendMessage({action, locationId:ctx.locationId, tabId:tab?.id, ...data});
  function note(id, text='', problem=false) {
    $(id).textContent = text;
    $(id).classList.toggle('problem',problem);
    $(id).hidden = !text;
  }
  function panel(name) {
    for (const id of ['home','settingsPanel','shortcuts']) $(id).hidden = name !== id;
    note('error');
    if (name === 'home') {render();input.focus();}
    window.scrollTo(0,0);
  }
  function identify() {
    ctx.locationId = active.locationId || (C.validId(settings.locationId) ? settings.locationId : null);
    ctx.contactId = active.contactId;
    $('currentLocation').textContent = ctx.locationId || 'Open HighLevel or set an ID';
    $('currentLocation').title = ctx.locationId || '';
    $('locationSource').textContent = active.locationId ? 'Current location' : 'Fallback location';
  }
  function highlight(i) {
    if (!rows.length) return;
    selected = (i + rows.length) % rows.length;
    [...list.children].forEach((el,index) => el.setAttribute('aria-selected',String(selected === index)));
    const row = list.children[selected];
    input.setAttribute('aria-activedescendant',row.id);
    if (!$('home').hidden) row.scrollIntoView({block:'nearest'});
  }
  function render() {
    rows = C.suggest(input.value,ctx);
    if (!input.value.trim()) rows.sort((a,b) => Number(!!b.custom) - Number(!!a.custom));
    list.replaceChildren();
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(!!rows.length));
    if (!rows.length) {
      const p=document.createElement('p');
      p.textContent = 'No matching command. Try /workflow or paste an ID.';
      list.append(p);
      return;
    }
    rows.forEach((item,index) => {
      const el = document.createElement('div'), name=document.createElement('code'), key=document.createElement('kbd');
      name.textContent=item.command;
      el.className='option'; el.id='command-'+index; el.setAttribute('role','option');
      el.append(name,document.createTextNode(item.description));
      if (item.aliases.length) {key.textContent=item.aliases[0];el.append(key);}
      el.addEventListener('click',()=>choose(item));
      list.append(el);
    });
    list.scrollTop=0;
    highlight(0);
  }
  function fill(item) {
    if (!item) return;
    input.value=C.complete(input.value,item);
    input.focus();
    render();
  }
  async function choose(item) {
    note('error');
    const str=item ? C.complete(input.value,item) : input.value;
    if (item && !item.custom && !['section','builder'].includes(item.type) &&
        !(item.type==='audit' && ctx.contactId) && str.trim()===item.command) {
      fill(item);
      note('error','Paste an ID or link here. For name search, press / inside HighLevel.');
      return;
    }
    const parsed=C.parse(str,ctx);
    if (parsed.error) return note('error',parsed.error);
    try {
      const response = parsed.type==='builder' ? await message('openPageBuilder') : await message('navigate',parsed);
      if (!response?.success) return note('error',response?.error || 'Unable to open this destination.');
      window.close();
    } catch {note('error','Reload the HighLevel tab and try again.');}
  }
  input.addEventListener('input',()=>{note('error');render();});
  input.addEventListener('keydown',e=>{
    if (e.isComposing) return;
    if (['ArrowDown','ArrowUp','Enter','Escape'].includes(e.key)) e.preventDefault();
    if (e.key==='ArrowDown' || e.key==='ArrowUp') highlight(selected+(e.key==='ArrowDown'?1:-1));
    if (e.key==='Tab' && !e.shiftKey && input.value.trim() && rows.length && C.complete(input.value,rows[selected])!==input.value) {
      e.preventDefault(); fill(rows[selected]);
    }
    if (e.key==='Enter') choose(rows[selected]);
    if (e.key==='Escape') {input.value='';note('error');render();}
  });
  $('goButton').onclick=()=>choose(rows[selected]);
  $('openPageBuilder').onclick=()=>choose(C.builtins.find(c=>c.type==='builder'));
  $('analyzeWorkflow').onclick=async()=>{
    try {
      const r=await chrome.tabs.sendMessage(tab.id,{action:'openWorkflowAnalysis'});
      if (r?.success) return window.close();
      note('error',r?.error || 'Open a HighLevel workflow first.');
    } catch {note('error','Reload the workflow and try again.');}
  };
  document.querySelectorAll('[data-home]').forEach(el=>el.onclick=()=>panel('home'));

  function editSettings() {
    $('locationIdInput').value=settings.locationId || '';
    $('authMethodSelect').value=settings.authMethod || 'revex';
    $('apiKeyInput').value=settings.ghlApiKey || '';
    $('openaiApiKeyInput').value=settings.openaiApiKey || '';
    $('quickNavToggle').checked=settings.quickNavEnabled!==false;
    $('fieldInspectorToggle').checked=settings.fieldInspectorEnabled!==false;
    $('aiAnalysisToggle').checked=settings.aiAnalysisEnabled===true && settings.aiConsentVersion===1;
    fields(); note('settingsMessage');panel('settingsPanel');
  }
  function fields() {
    $('pitFields').hidden=$('authMethodSelect').value!=='pit';
    $('aiFields').hidden=!$('aiAnalysisToggle').checked;
  }
  $('authMethodSelect').onchange=fields;
  $('aiAnalysisToggle').onchange=fields;
  $('settingsBtn').onclick=editSettings;
  $('preferences').onsubmit=async e=>{
    e.preventDefault();
    const data={authMethod:$('authMethodSelect').value, locationId:$('locationIdInput').value.trim(),
      ghlApiKey:$('apiKeyInput').value.trim(),openaiApiKey:$('openaiApiKeyInput').value.trim(),
      quickNavEnabled:$('quickNavToggle').checked,fieldInspectorEnabled:$('fieldInspectorToggle').checked,
      aiAnalysisEnabled:$('aiAnalysisToggle').checked,aiConsentVersion:$('aiAnalysisToggle').checked?1:0};
    if (data.locationId && !C.validId(data.locationId)) return note('settingsMessage','Use a valid location ID.',true);
    if (data.authMethod==='pit' && !data.ghlApiKey) return note('settingsMessage','Enter a Private Integration Token.',true);
    if (data.aiAnalysisEnabled && !data.openaiApiKey) return note('settingsMessage','Enter your OpenAI API key or disable AI analysis.',true);
    try {
      await GHLSettings.set(data);
      settings=data;
      identify();
      for (const [action,enabled] of [['updateQuickNavSetting',data.quickNavEnabled],['updateFieldInspectorSetting',data.fieldInspectorEnabled]]) {
        if (active.locationId) chrome.tabs.sendMessage(tab.id,{action,enabled}).catch(()=>{});
      }
      note('settingsMessage','Saved. Refresh HighLevel to apply all changes.');
      refreshShortcuts();
    } catch {note('settingsMessage','Unable to save. Please try again.',true);}
  };
  $('exportAllWorkflows').onclick=async()=>{
    if (!active.locationId) return note('settingsMessage','Open the HighLevel location to export first.',true);
    if (settings.aiAnalysisEnabled && settings.aiConsentVersion===1 &&
      !confirm('Send each workflow to OpenAI for analysis during export? Your API usage will be billed.')) return;
    $('exportAllWorkflows').disabled=true;
    note('exportProgress','Preparing export…');
    try {
      const res=await chrome.tabs.sendMessage(tab.id,{action:'exportAllWorkflows',includeAI:settings.aiAnalysisEnabled===true && settings.aiConsentVersion===1,locationId:active.locationId});
      note('exportProgress',res?.success?(res.failed?'Exported with problems. '+res.failed+' of '+res.total+' workflows could not be loaded. See the Error column.':'Export complete.'):res?.error || 'Export failed.');
    } catch {note('exportProgress','Reload the HighLevel tab and try again.');}
    finally {$('exportAllWorkflows').disabled=false;}
  };
  chrome.runtime.onMessage.addListener((req,sender)=>{
    if (sender.tab?.id===tab?.id && req.action==='exportProgress') note('exportProgress',req.message);
  });

  for (const item of C.builtins.filter(x=>x.type!=='builder')) $('aliasType').add(new Option(item.type,item.type));
  function showShortcuts(status) {
    ctx.aliases=status.aliases || [];
    $('savePage').hidden=!resource;
    $('createShortcut').hidden=!active.locationId;
    $('scope').textContent=active.locationId?'Shortcuts stay on this device and only work in this location.':'Open a HighLevel location to create a shortcut.';
    $('saved').replaceChildren();
    for (const a of ctx.aliases) {
      const row=document.createElement('div'),run=document.createElement('button'),remove=document.createElement('button');
      row.className='saved-row';
      run.textContent='/'+a.name+' · '+a.type;
      run.title=a.id;run.onclick=()=> {input.value='/'+a.name;panel('home');choose();};
      remove.textContent='Delete';remove.setAttribute('aria-label','Delete /'+a.name);
      remove.onclick=()=>refreshShortcuts('deleteShortcut',{name:a.name});
      row.append(run,remove);$('saved').append(row);
    }
    render();
  }
  async function refreshShortcuts(action='commandContext',data={}) {
    try {
      const response=await message(action,data);
      if (response?.aliases) showShortcuts(response);
      note('shortcutMessage',response?.error || '',!!response?.error);
      return !!response && !response.error;
    } catch {note('shortcutMessage','Could not load shortcuts. Try again.',true);return false;}
  }
  $('shortcutsBtn').onclick=()=>panel('shortcuts');
  $('savePage').onclick=()=>{
    $('aliasType').value=resource.type;$('aliasID').value=resource.id;panel('shortcuts');$('aliasName').focus();
  };
  $('createShortcut').onsubmit=async e=>{
    e.preventDefault();
    const name=$('aliasName').value.trim().toLowerCase().replace(/^\//,'');
    if (!C.validAlias(name)) return note('shortcutMessage','Use 2–24 characters, starting with a letter. Built-in names are reserved.',true);
    const parsed=C.parse('/'+$('aliasType').value+' '+$('aliasID').value.trim(),ctx);
    if (parsed.error) return note('shortcutMessage',parsed.error,true);
    if (await refreshShortcuts('saveShortcut',{alias:{name,type:parsed.type,id:parsed.id}})) {
      e.target.reset();note('shortcutMessage','Saved /'+name+' in this location.');
    }
  };

  let domainHost;
  function offerDomain(text,available) {
    $('domainText').textContent=text;
    $('enableDomain').hidden=!available;
    $('domainOffer').hidden=!text;
  }
  function showDomains(hosts) {
    $('domains').hidden=!hosts.length;
    $('domainList').replaceChildren(...hosts.map(host=>{
      const row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');
      row.className='saved-row';name.textContent=host;
      remove.type='button';remove.textContent='Turn off';remove.setAttribute('aria-label','Turn off '+host);
      remove.onclick=async()=>{
        try {
          await chrome.permissions.remove({origins:[GHLDomains.pattern(host)]});
          await message('syncDomains');
          await init();
          note('settingsMessage','Turned off for '+host+'. Refresh its open tabs.');
        } catch {note('settingsMessage','Could not turn off this domain. Try again.',true);}
      };
      row.append(name,remove);
      return row;
    }));
  }
  $('enableDomain').onclick=async()=>{
    note('error');
    try {
      // Chrome needs this call to come straight from the click. The popup may
      // close behind the prompt, so the service worker finishes the setup.
      const granted=await chrome.permissions.request({origins:[GHLDomains.pattern(domainHost)]});
      if (!granted) return;
      const host=domainHost;
      const response=await message('syncDomains');
      if (!response?.success) throw Error();
      await init();
      offerDomain('GHL Utils is on for '+host+'. Press / on the page to search.',false);
    } catch {note('error','Could not turn on this domain. Try again.');}
  };

  async function init() {
    let hosts;
    [settings,[tab],hosts]=await Promise.all([GHLSettings.get(prefs),chrome.tabs.query({active:true,currentWindow:true}),GHLDomains.load()]);
    showDomains(hosts);offerDomain('');
    active=C.context(tab?.url);resource=C.resource(tab?.url);
    identify();render();
    $('settingsBtn').disabled=false;
    $('analyzeWorkflow').hidden=resource?.type!=='workflow';
    if (tab?.url?.startsWith('https://')) {
      message('extractPageInfo').then(info=>{$('openPageBuilder').hidden=!info?.isGHLPage;}).catch(()=>{});
      const host=C.siteHost(tab.url);
      if (host && !C.allowedHost(host)) message('checkDomain').then(info=>{
        if (!info?.available) return;
        domainHost=info.host;
        offerDomain('Use GHL Utils on '+info.host+'?',true);
      }).catch(()=>{});
    }
    await refreshShortcuts();
  }
  $('settingsBtn').disabled=true;
  init().catch(()=>note('error','Could not load settings. Reopen the extension.'));
})();
