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
  // Keep existing single-token IDs working. Quotes make a one-word name
  // explicit, and a name with spaces can't be mistaken for an ID.
  function lookup(text) {
    const query=C.nameQuery(text);
    return query!==null && (/^\/\S+\s+"/.test(text) || /\s/.test(query)) ? query : null;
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
      const search=lookup(C.complete(input.value,item))!==null;
      el.append(name,document.createTextNode(search ? 'Search in HighLevel' : item.description));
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
      note('error',['workflow','contact','audit'].includes(item.type)
        ? 'Paste a link, enter an ID or put a name in double quotes.'
        : 'Paste a link or enter an ID.');
      return;
    }
    const query=lookup(str);
    if (query!==null) {
      if (!query || query.length>150 || /[<>]/.test(query)) return note('error','Enter a name of up to 150 characters between double quotes.');
      if (!active?.locationId) return note('error','Open the HighLevel location you want to search first.');
      try {
        const res=await chrome.tabs.sendMessage(tab.id, {
          action:'searchPalette', text:str, locationId:active.locationId, host:C.locationHost(tab.url)
        });
        if (res?.success) return window.close();
        note('error',res?.error || 'Unable to search this tab.');
      } catch {note('error','Refresh the HighLevel tab before searching.');}
      return;
    }
    const parsed=C.parse(str,ctx);
    if (parsed.error) return note('error',parsed.error);
    try {
      const response = parsed.type==='builder' ? await message('openPageBuilder') :
        await message('navigate',{...parsed,sourceHost:C.locationHost(tab?.url)});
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
      // Keep the ID and domain paired. Saving an unrelated toggle should not
      // overwrite the last location saved by another tab.
      if (data.locationId===(settings.locationId || '')) delete data.locationId;
      else data.locationHost=GHLDomains.appHost(tab?.url) || 'app.gohighlevel.com';
      await GHLSettings.set(data);
      settings={...settings,...data};
      identify();
      for (const [action,enabled] of [['updateQuickNavSetting',data.quickNavEnabled],['updateFieldInspectorSetting',data.fieldInspectorEnabled]]) {
        if (active.locationId) chrome.tabs.sendMessage(tab.id,{action,enabled}).catch(()=>{});
      }
      note('settingsMessage','Saved. Refresh HighLevel to apply all changes.');
      if ($('exportProgress').classList.contains('problem')) note('exportProgress');
      refreshShortcuts();
    } catch {note('settingsMessage','Unable to save. Please try again.',true);}
  };
  $('exportAllWorkflows').onclick=async()=>{
    if (!active.locationId) return note('settingsMessage','Open the HighLevel location to export first.',true);
    const includeAI=settings.aiAnalysisEnabled===true && settings.aiConsentVersion===1;
    if ($('aiAnalysisToggle').checked!==includeAI ||
        (includeAI && $('openaiApiKeyInput').value.trim()!==settings.openaiApiKey)) {
      return note('exportProgress','Save your AI settings before exporting workflows.',true);
    }
    if (includeAI &&
      !confirm('Send each workflow to OpenAI for analysis during export? Your API usage will be billed.')) return;
    $('exportAllWorkflows').disabled=true;
    note('exportProgress','Preparing export…');
    try {
      const res=await chrome.tabs.sendMessage(tab.id,{action:'exportAllWorkflows',includeAI,locationId:active.locationId});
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
        remove.disabled=true;
        note('settingsMessage');
        try {
          const removed=await chrome.permissions.remove({origins:[GHLDomains.pattern(host)]});
          const response=await message('syncDomains').catch(()=>null);
          const hosts=await init();
          if (!removed || hosts.includes(host)) throw Error();
          if (!response?.success) return note('settingsMessage','Access removed. Reload GHL Utils and refresh open tabs to finish updating.',true);
          note('settingsMessage','Turned off for '+host+'. Refresh its open tabs.');
        } catch {note('settingsMessage','Could not turn off this domain. Try again.',true);}
        finally {remove.disabled=false;}
      };
      row.append(name,remove);
      return row;
    }));
  }
  $('enableDomain').onclick=async()=>{
    note('error');
    const host=domainHost;
    $('enableDomain').disabled=true;
    try {
      // Chrome needs this call to come straight from the click. The popup may
      // close behind the prompt, so the service worker finishes the setup.
      const granted=await chrome.permissions.request({origins:[GHLDomains.pattern(host)]});
      if (!granted) return note('error','Access was not granted. Choose Turn on to try again.');
      const response=await message('syncDomains').catch(()=>null);
      const hosts=await init();
      if (!hosts.includes(host)) throw Error();
      if (!response?.success) return note('error','Access granted. Reload GHL Utils and refresh the page to finish updating.');
      offerDomain('GHL Utils is on for '+host+'. Press / on the page to search.',false);
    } catch {note('error','Could not turn on this domain. Try again.');}
    finally {$('enableDomain').disabled=false;}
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
    return hosts;
  }
  $('settingsBtn').disabled=true;
  init().catch(()=>note('error','Could not load settings. Reopen the extension.'));
})();
