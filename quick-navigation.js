// One in-page palette for both the slash key and the browser shortcut.
(() => {
  const C = GHLCommands;
  const jumps = new Map(Object.entries({
    c: '/contacts', w: '/workflows', o: '/opportunities', v: '/conversations',
    a: '/calendars', f: '/funnels', d: '/dashboard', s: '/settings'
  }));
  let enabled = false;
  let palette = null;
  let waitingForJump = 0;
  const current = () => C.context(location.href);

  function setEnabled(value) {
    enabled = value !== false;
    waitingForJump = 0;
    if (!enabled) palette?.close();
  }

  chrome.storage.sync.get(['quickNavEnabled']).then(prefs => setEnabled(prefs.quickNavEnabled));
  function changed(changes, area) {
    if (area === 'sync' && changes.quickNavEnabled) setEnabled(changes.quickNavEnabled.newValue);
    if (area === 'local' && Object.keys(changes).some(key => key.startsWith('shortcuts:'))) {
      palette?.refreshAliases();
    }
  }
  chrome.storage.onChanged.addListener(changed);
  function receive(message, sender, respond) {
    if (sender.id !== chrome.runtime.id) return;
    if (message?.action === 'updateQuickNavSetting') {
      setEnabled(message.enabled);
      respond({success: true});
    } else if (message?.action === 'searchPalette') {
      const query = typeof message.text === 'string' && C.nameQuery(message.text);
      if (!enabled) return respond({success:false, error:'Turn on the in-page command palette in Settings.'});
      if (!current().locationId || message.locationId !== current().locationId ||
          message.host !== C.locationHost(location.href)) {
        return respond({success:false, error:'The location or domain changed. Reopen GHL Utils.'});
      }
      if (!query || query.length > 150 || /[<>]/.test(query)) return respond({success:false, error:'Check the name and try again.'});
      palette?.close();
      open(message.text);
      respond({success:true});
    } else if (message?.action === 'toggleCommandPalette') {
      if (!enabled) {
        window.ghlUtilsShowToast('Turn on the command palette in GHL Utils settings.', {type: 'info'});
        respond({success: false});
        return;
      }
      if (palette) palette.close();
      else open('');
      respond({success: true});
    }
  }
  chrome.runtime.onMessage.addListener(receive);

  function writing(event) {
    return document.designMode === 'on' || event.composedPath().some(el =>
      el.isContentEditable || el.matches?.('input, textarea, select, [contenteditable], [role="textbox"], [role="searchbox"], [role="combobox"], [role="spinbutton"]'));
  }

  function hotkey(event) {
    if (!enabled || palette || event.defaultPrevented || event.repeat || event.isComposing ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || writing(event)) {
      waitingForJump = 0;
      return;
    }
    const jump = performance.now() < waitingForJump && jumps.get(event.key);
    waitingForJump = 0;
    if (event.key === '/') {
      event.preventDefault();
      open('/');
    } else if (event.key === 'g') {
      waitingForJump = performance.now() + 1000;
    } else if (jump) {
      const url = C.sectionUrl(jump, current().locationId);
      if (url) {
        event.preventDefault();
        location.assign(url);
      }
    }
  }
  document.addEventListener('keydown', hotkey);

  // Avoid leaving an overlay or a pending search tied to the previous location.
  function routeChanged() { palette?.close(); }
  window.navigation?.addEventListener('currententrychange', routeChanged);
  window.addEventListener('popstate', routeChanged);

  function open(initial) {
    waitingForJump = 0;
    const ctx = {...current(), aliases: [], sections: true};
    const dialog = document.createElement('dialog');
    dialog.id = 'ghl-utils-quick-nav-overlay';
    dialog.setAttribute('aria-label', 'GHL Utils command palette');
    dialog.innerHTML = `
      <div class="ghl-bar">
        <span class="ghl-mark" aria-hidden="true">/</span><strong>GHL Utils <span class="ghl-by">by Vendrato</span></strong>
        <span class="ghl-location"></span>
        <button type="button" class="ghl-close" aria-label="Close palette">Esc</button>
      </div>
      <div class="ghl-entry">
        <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7.5"></circle><path d="m16 16 5 5"></path></svg>
        <input id="ghl-utils-quick-nav-input" type="text" placeholder="Search commands or paste a HighLevel ID or link"
          spellcheck="false" autocomplete="off" autocapitalize="off" maxlength="2048" autofocus
          role="combobox" aria-label="Command, ID or HighLevel link" aria-controls="ghl-utils-search-results-container"
          aria-expanded="true" aria-autocomplete="list" aria-describedby="ghl-command-status" />
      </div>
      <div id="ghl-command-status" role="status" aria-live="polite"></div>
      <div id="ghl-utils-search-results-container" role="listbox" aria-label="Suggestions"></div>
      <div class="ghl-hints">
        <span><kbd>↑</kbd><kbd>↓</kbd> Choose</span>
        <span><kbd>Tab</kbd> Complete</span>
        <span><kbd>Enter</kbd> Open</span>
        <span><kbd class="ghl-mod"></kbd><kbd>Enter</kbd> New tab</span>
      </div>
      <div class="ghl-actions" role="group" aria-label="Record actions" hidden></div>`;
    const input = dialog.querySelector('input');
    const results = dialog.querySelector('[role=listbox]');
    const status = dialog.querySelector('[role=status]');
    const menu = dialog.querySelector('.ghl-actions');
    const label = dialog.querySelector('.ghl-location');
    dialog.querySelector('.ghl-mod').textContent = /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl';
    label.textContent = ctx.locationId ? 'Location ' + ctx.locationId : 'No active location';
    label.title = label.textContent;
    const activeUrl = location.href;
    let rows = [], selected = 0, revision = 0, debounce, sending = false, loadingAliases = 0;
    const active = () => palette?.dialog === dialog && activeUrl === location.href;
    const currentSelection = () => rows[selected];

    function close() {
      clearTimeout(debounce);
      revision++;
      if (palette?.dialog === dialog) palette = null;
      dialog.close();
      dialog.remove();
    }

    function message(text = '', error = false) {
      status.textContent = text;
      status.classList.toggle('ghl-error', error);
    }

    function highlight(next, scroll = true) {
      if (!rows.length) return;
      results.children[selected]?.setAttribute('aria-selected', 'false');
      selected = (next + rows.length) % rows.length;
      const option = results.children[selected];
      option.setAttribute('aria-selected', 'true');
      input.setAttribute('aria-activedescendant', option.id);
      if (scroll) option.scrollIntoView({block: 'nearest'});
    }

    function draw(items, note = '', error = false) {
      rows = items;
      selected = 0;
      if (menu.contains(document.activeElement)) input.focus();
      menu.hidden = true;
      results.replaceChildren();
      message(note, error);
      input.removeAttribute('aria-activedescendant');
      input.setAttribute('aria-expanded', String(items.length > 0));
      for (const [index, row] of rows.entries()) {
        const option = document.createElement('div');
        option.id = 'ghl-utils-option-' + index;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.className = 'ghl-option';
        const command = document.createElement('code');
        command.textContent = row.title || row.command;
        const detail = document.createElement('span');
        detail.textContent = row.duplicate && row.detail !== row.id ? row.id + ' · ' + row.detail : row.detail || row.description;
        const shortcut = document.createElement('small');
        shortcut.textContent = row.duplicate ? 'Same name' : row.custom ? 'Saved' : row.title ? '↵' : row.aliases.join('  ');
        if (row.title) {
          option.classList.add('ghl-result');
          option.title = row.duplicate ? detail.textContent : row.id;
          option.addEventListener('contextmenu', e => {
            e.preventDefault();
            highlight(index, false);
            showActions(row, e.clientX, e.clientY);
          });
        }
        option.append(command, detail, shortcut);
        option.addEventListener('pointermove', () => { if (menu.hidden) highlight(index, false); });
        option.addEventListener('mousedown', e => e.preventDefault());
        option.addEventListener('click', e => choose(row, e.metaKey || e.ctrlKey));
        option.addEventListener('auxclick', e => { if (e.button === 1) choose(row, true); });
        results.append(option);
      }
      results.scrollTop = 0;
      highlight(0, false);
    }

    function showActions(row, x, y) {
      menu.replaceChildren();
      function action(text, fn) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = text;
        button.onclick = () => { menu.hidden = true; input.focus(); fn(); };
        menu.append(button);
      }
      action('Open', () => choose(row, false));
      action('Open in new tab', () => choose(row, true));
      if (row.type === 'contact' || row.type === 'audit') {
        const audit = row.type === 'contact';
        action(audit ? 'View audit logs' : 'Open contact', () => choose({...row, type: audit ? 'audit' : 'contact'}, false));
      }
      action('Copy link', async () => {
        const url = C.buildUrl(row.type, row.id, ctx.locationId);
        if (!url || !active()) return close();
        try {
          await navigator.clipboard.writeText(url);
          message('Link copied');
        } catch { message('Clipboard unavailable', true); }
      });
      action('Copy ID', async () => {
        try {
          await navigator.clipboard.writeText(row.id);
          message('ID copied');
        } catch { message('Clipboard unavailable', true); }
      });
      menu.hidden = false;
      const bounds = dialog.getBoundingClientRect();
      menu.style.left = Math.max(0, Math.min(x - bounds.left, bounds.width - menu.offsetWidth - 4)) + 'px';
      menu.style.top = Math.max(0, Math.min(y - bounds.top, bounds.height - menu.offsetHeight - 4)) + 'px';
      menu.firstElementChild.focus({preventScroll: true});
    }

    function render() {
      clearTimeout(debounce);
      const token = ++revision;
      const text = input.value.trim();
      const suggestions = C.suggest(text, ctx);
      const query = C.nameQuery(text);
      if (query !== null) {
        const type = suggestions[0]?.type;
        if (!ctx.locationId) return draw([], 'Open a HighLevel location to search.', true);
        if (!query) return draw([], 'Type a name between double quotes to search.');
        if (!type || query.length > 150 || /[<>]/.test(query)) return draw([], 'Enter a name up to 150 characters long.', true);
        draw([], type === 'workflow' ? 'Searching workflows…' : 'Searching contacts…');
        debounce = setTimeout(async () => {
          const stillCurrent = () => active() && token === revision;
          if (!stillCurrent()) return;
          try {
            const found = await searchByName(type, query, ctx.locationId, stillCurrent);
            if (!stillCurrent()) return;
            const warning = found.some(row => row.duplicate) ? 'Check IDs for repeated names. ' : '';
            draw(found, !found.length ? 'No matches here. Try another name or use # before an ID.'
              : warning + 'Right-click or press Shift+F10 for links and actions.');
          } catch {
            if (stillCurrent()) draw([], 'Search unavailable. Check your HighLevel sign-in or paste the full ID.', true);
          }
        }, 300);
        return;
      }
      if (!suggestions.length) {
        return draw([], C.parse(text, ctx).error || 'No matching commands.', true);
      }
      let hint = '';
      if (/^\/\S+\s+\S/.test(text) || text.includes('://')) {
        const parsed = C.parse(text, ctx);
        if (parsed.error) return draw([], parsed.error, true);
        if (['workflow', 'contact', 'audit'].includes(parsed.type) && !text.includes('://')) {
          hint = 'Open ID ' + parsed.id + '. To search by name, put the name in double quotes.';
        }
      }
      const presented = suggestions.map(row => {
        if (row.custom) return {...row, description: 'Open saved ' + row.type};
        if (row.type === 'workflow') return {...row, description: 'Find a workflow by name or ID'};
        if (row.type === 'contact') return {...row, description: 'Find a contact by name or ID'};
        if (row.type === 'audit' && ctx.contactId && /^\/(a|audit)$/i.test(text)) {
          return {...row, description: 'View audit logs for this contact'};
        }
        return row;
      });
      draw(presented, !ctx.locationId ? 'Open a HighLevel location to use navigation commands.' : hint);
    }

    async function refreshAliases() {
      if (!ctx.locationId) return;
      const attempt = ++loadingAliases;
      let updated;
      try {
        updated = await chrome.runtime.sendMessage({action: 'commandContext', locationId: ctx.locationId});
      } catch { /* Keep the built-in commands available. */ }
      if (!active() || attempt !== loadingAliases) return;
      const aliases = Array.isArray(updated?.aliases) ? updated.aliases : [];
      if (JSON.stringify(aliases) !== JSON.stringify(ctx.aliases)) {
        ctx.aliases = aliases;
        // Saved commands cannot change a running name search or its selection.
        if (C.nameQuery(input.value) === null) render();
      }
    }

    function fill(text) {
      input.value = text;
      input.focus();
      input.setSelectionRange(text.length, text.length);
      render();
    }

    async function choose(row, newTab) {
      if (!active()) return close();
      if (!row || sending) return;
      const text = row.title ? '' : C.complete(input.value, row);
      // Keep the original bare /w, /p, /f and /s jumps. A trailing space
      // explicitly starts a lookup. Clicking a partial suggestion completes it.
      const bare = !row.custom && [row.command, ...(row.aliases || [])].includes(input.value.toLowerCase());
      const jump = bare && ({workflow: '/workflows', page: '/funnels', form: '/funnels', survey: '/funnels'})[row.type];
      const command = row.title ? {type: row.type, id: row.id, locationId: ctx.locationId} : C.parse(jump || text, ctx);
      if (command.error) {
        if (text !== input.value) fill(text);
        if (ctx.locationId && ['workflow','contact','audit'].includes(row.type) && !text.trim().includes(' ')) {
          message(row.type === 'workflow' ? 'Enter a workflow name or ID.' : 'Enter a contact name or ID.');
          return;
        }
        message(command.error, true);
        return;
      }
      if (!newTab && command.type !== 'builder') {
        const url = command.type === 'section' ? C.sectionUrl(command.command, ctx.locationId) :
          C.buildUrl(command.type, command.id, ctx.locationId);
        if (!url) return message('Check the ID and location.', true);
        close();
        location.assign(url);
        return;
      }
      sending = true;
      try {
        const response = await chrome.runtime.sendMessage(command.type === 'builder' ?
          {action: 'openPageBuilder'} : {action: 'navigate', ...command});
        if (!response?.success) return message(response?.error || 'Could not open this destination.', true);
        if (!newTab || command.type === 'builder') close();
      } catch {
        message('Could not open a tab. Reload HighLevel and try again.', true);
      } finally {
        sending = false;
      }
    }

    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (menu.hidden) close();
      else { menu.hidden = true; input.focus(); }
    });
    dialog.querySelector('.ghl-close').addEventListener('click', close);
    dialog.addEventListener('focusin', event => {
      if (!menu.contains(event.target)) menu.hidden = true;
    });
    dialog.addEventListener('pointerdown', event => {
      if (!menu.contains(event.target)) menu.hidden = true;
      if (event.target === dialog) {
        const {left, right, top, bottom} = dialog.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
      }
    });
    dialog.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (!menu.hidden && menu.contains(event.target)) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          const next = event.key === 'ArrowDown' ? event.target.nextElementSibling || menu.firstElementChild
            : event.target.previousElementSibling || menu.lastElementChild;
          next.focus();
        }
        return;
      }
      if (event.target !== input) return;
      if (currentSelection()?.title && (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
        event.preventDefault();
        const bounds = results.children[selected].getBoundingClientRect();
        showActions(currentSelection(), bounds.left + 12, bounds.bottom);
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        highlight(selected + (event.key === 'ArrowDown' ? 1 : -1));
      } else if (event.key === 'Tab' && !event.shiftKey && currentSelection() && !currentSelection().title) {
        const next = C.complete(input.value, currentSelection());
        if (next !== input.value) { event.preventDefault(); fill(next); }
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (!event.repeat) choose(currentSelection(), event.metaKey || event.ctrlKey);
      }
    });
    input.addEventListener('paste', event => {
      if (input.value === '/' && event.clipboardData) {
        const text = event.clipboardData.getData('text/plain').trim();
        if (text.startsWith('/') || text.includes('://') || (C.validId(text) && text.length >= 16)) {
          event.preventDefault();
          fill(text.slice(0, input.maxLength));
        }
      }
    });
    input.addEventListener('input', render);
    palette = {dialog, close, refreshAliases};
    document.body.append(dialog);
    dialog.showModal();
    fill(initial);
    refreshAliases();
  }

  // Never render names, IDs or contact details as HTML. Do not send obsolete
  // searches if the location changes while HighLevel is initializing.
  async function searchByName(type, query, locationId, stillCurrent) {
    const api = window.ghlUtilsAPI;
    await api.waitForReady();
    if (!stillCurrent()) return [];
    const workflow = type === 'workflow';
    // A Private Integration Token only works with HighLevel's published API.
    const token = await api.usesToken();
    if (!stillCurrent()) return [];
    const response = token ? (workflow ?
      await api.get('/workflows/?locationId=' + locationId) :
      await api.post('/contacts/search', {locationId, page: 1, pageLimit: 20, query: query.slice(0, 75)})
    ) : workflow ?
      await api.get('/workflow/' + locationId + '/list?search=' + encodeURIComponent(query) +
        '&limit=50&offset=0&sortBy=name&sortOrder=asc&includeCustomObjects=true&includeObjectiveBuilder=true') :
      await api.post('/contacts/search/2', {
        locationId, page: 1, pageLimit: 20, sort: [],
        filters: [{group: 'OR', filters: [{group: 'AND', filters: [{
          id: crypto.randomUUID(), filterName: 'generic', filterName_lc: 'generic', extras: {},
          selectedOption: {filterName: 'generic', filterName_lc: 'generic', condition: 'is', firstValue: query, secondValue: ''}
        }]}]}]
      });
    if (response.status !== 200) throw Error('Search unavailable');
    let items = workflow ? (token ? response.data.workflows : response.data.rows) : response.data.contacts;
    if (!Array.isArray(items)) throw Error('Missing search results');
    // The published endpoint lists every workflow and has no name filter.
    if (token && workflow) {
      items = items.filter(item => String(item?.name || '').toLowerCase().includes(query.toLowerCase()));
    }
    const results = [];
    for (const item of items) {
      const id = workflow ? item?._id || item?.id : item?.id;
      if (!C.validId(id) || (item.locationId && item.locationId !== locationId)) continue;
      const name = workflow ? item.name : item.contactName || [item.firstName, item.lastName].filter(Boolean).join(' ');
      const detail = workflow ? id : [item.email, item.phone].filter(Boolean).join(' · ') || id;
      results.push({type, id, title: typeof name === 'string' && name.trim() || 'Untitled ' + (workflow ? 'workflow' : 'contact'), detail});
    }
    return C.rankResults(results, query).slice(0, 50);
  }
})();
