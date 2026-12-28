// Location and contact context always come from the page being acted on.
(() => {
  let currentLocationId = null;
  const {context, validId, builtins} = GHLCommands;
  const selectors = [
    '.hr-ellipsis', '.hr-data-table__body-cell', 'table td', '[class*="table"]',
    '[class*="list"]', '[class*="grid"]', 'pre', 'code'
  ].join(',');
  const ignore = [
    'a', 'button', 'input', 'textarea', 'select', 'style', 'script', 'noscript',
    '[contenteditable]', '[role=textbox]', '[role=combobox]', '[data-ghl-utils]', '[id^="ghl-utils-"]'
  ].join(',');
  const idPattern = /\b(?:[A-Za-z0-9]{8,}(?:-[A-Za-z0-9]{4,}){3}-[A-Za-z0-9]{8,}|[A-Za-z0-9]{16,32})\b/g;

  function detectType(element) {
    for (let depth = 0; depth < 5 && element && element !== document.body; depth++, element = element.parentElement) {
      const text = element.textContent.toLowerCase();
      if (text.includes('workflow')) return 'workflow';
      if (text.includes('survey')) return 'survey';
      if (text.includes('form')) return 'form';
      if (text.includes('funnel') || text.includes('page')) return 'page';
      if (text.includes('contact')) return 'contact';
    }
    return 'workflow';
  }

  async function openResource(type, id, sourceLocation) {
    const {locationId, contactId} = context(location.href);
    if (!locationId || sourceLocation !== locationId) {
      window.ghlUtilsShowToast('Location changed. Refresh this page before opening the ID.', {type: 'warning'});
      return;
    }
    try {
      const result = await chrome.runtime.sendMessage({
        action: 'navigate', type, id, locationId,
        contactId: type === 'workflow' ? contactId : null
      });
      if (!result?.success) throw Error();
    } catch {
      window.ghlUtilsShowToast('Could not open the resource. Reload HighLevel and try again.', {type: 'error'});
    }
  }

  let closeMenu;
  function showIdMenu(event, id, sourceLocation) {
    event.preventDefault();
    closeMenu?.();
    const menu = document.createElement('div');
    menu.id = 'ghl-utils-id-context';
    function add(label, run) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.onclick = () => { closeMenu(); run(); };
      menu.append(button);
    }
    for (const {type, description} of builtins) {
      if (type !== 'builder') add(description, () => openResource(type, id, sourceLocation));
    }
    add('Copy ID', async () => {
      try {
        await navigator.clipboard.writeText(id);
        window.ghlUtilsShowToast('ID copied');
      } catch {
        window.ghlUtilsShowToast('Clipboard unavailable', {type: 'error'});
      }
    });
    document.body.append(menu);
    menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + 'px';
    const handlers = new AbortController();
    closeMenu = () => { handlers.abort(); menu.remove(); closeMenu = null; };
    document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) closeMenu(); }, {signal: handlers.signal});
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); }, {signal: handlers.signal});
  }

  // Frameworks keep a reference to their text nodes and update them in place.
  // Leave the original node where it is, emptied, and show the links beside
  // it. Then a later update can be seen and the links rebuilt from it.
  const linked = new WeakMap();
  const wrappers = new WeakMap();
  const textObserver = new MutationObserver(records => {
    const updated = new Set();
    for (const {target} of records) {
      const state = linked.get(target);
      // The first record for a linked node is our own emptying of it.
      if (state?.emptying) state.emptying = false;
      else updated.add(target);
    }
    for (const node of updated) {
      unlink(node);
      linkify(node);
    }
  });

  function unlink(node, restore = false) {
    const state = linked.get(node);
    if (!state) return;
    linked.delete(node);
    state.wrapper.remove();
    if (restore && !node.data) node.data = state.text;
  }

  // The page removed, moved or inserted something next to a linked node.
  function repairLinks({addedNodes, removedNodes}) {
    for (const node of removedNodes) {
      const source = linked.has(node) ? node : wrappers.get(node);
      if (source && linked.has(source) && (source === node || linked.get(source).wrapper === node)) unlink(source, true);
    }
    for (const node of addedNodes) {
      const source = node.previousSibling;
      const wrapper = source && linked.get(source)?.wrapper;
      if (wrapper && wrapper !== node) source.after(wrapper);
    }
  }

  function linkify(node) {
    const text = node.textContent;
    if (!text || text.length < 16 || !node.parentElement || node.parentElement.closest(ignore) || !node.parentElement.closest(selectors)) return;
    let offset = 0;
    const fragment = document.createDocumentFragment();
    const sourceLocation = currentLocationId;
    for (const {0: id, index} of text.matchAll(idPattern)) {
      if (/^\d+$/.test(id) || !validId(id)) continue;
      fragment.append(text.slice(offset, index));
      const type = detectType(node.parentElement);
      const link = document.createElement('a');
      link.className = 'ghl-utils-id-link';
      link.textContent = id;
      link.title = 'Open ' + type + ' · Right-click for more options';
      link.href = GHLCommands.buildUrl(type, id, sourceLocation);
      link.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        openResource(type, id, sourceLocation);
      });
      link.addEventListener('contextmenu', e => showIdMenu(e, id, sourceLocation));
      fragment.append(link);
      offset = index + id.length;
    }
    if (offset) {
      fragment.append(text.slice(offset));
      const wrapper = document.createElement('span');
      wrapper.setAttribute('data-ghl-utils', 'id-links');
      wrapper.append(fragment);
      linked.set(node, {wrapper, text, emptying: true});
      wrappers.set(wrapper, node);
      textObserver.observe(node, {characterData: true});
      node.data = '';
      node.after(wrapper);
    }
  }

  function scan(root) {
    if (!root.isConnected || !currentLocationId) return;
    if (root.nodeType === Node.TEXT_NODE) return linkify(root);
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(ignore)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      if (walker.currentNode.length >= 16) nodes.push(walker.currentNode);
    }
    for (const node of nodes) linkify(node);
  }

  let lastUrl, auditTimer;
  function syncRoute() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    closeMenu?.();
    clearTimeout(auditTimer);
    document.getElementById('ghl-utils-audit-btn')?.remove();
    document.getElementById('ghl-utils-contact-filter-indicator')?.remove();
    const {locationId, contactId} = context(lastUrl);
    const changed = currentLocationId !== locationId;
    currentLocationId = locationId;
    if (!locationId) return;
    if (changed) {
      chrome.storage.sync.set({locationId, locationHost: location.hostname}).catch(() => {});
      scan(document.body);
    }
    if (!contactId) return;
    if (location.pathname.includes('/settings/audit/logs')) {
      const indicator = document.createElement('button');
      indicator.type = 'button';
      indicator.id = 'ghl-utils-contact-filter-indicator';
      indicator.textContent = 'Workflow links filter by contact · ' + contactId.slice(0, 8) + '…';
      indicator.title = 'Dismiss filter reminder';
      indicator.onclick = () => indicator.remove();
      document.body.append(indicator);
    }
    if (!location.pathname.includes('/contacts/detail/')) return;
    auditTimer = setTimeout(() => {
      if (lastUrl !== location.href) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'ghl-utils-audit-btn';
      button.textContent = 'View audit logs';
      button.onclick = () => {
        const ctx = context(location.href);
        if (ctx.contactId === contactId) openResource('audit', contactId, locationId);
        else syncRoute();
      };
      const header = document.querySelector('.contact-detail-header, .contact-header, [class*="contact"][class*="header"]');
      if (!header) button.className = 'ghl-floating';
      (header || document.body).append(button);
    }, 800);
  }

  function receive(request, sender, respond) {
    if (sender.id !== chrome.runtime.id) return;
    if (request?.action === 'getLocationId') respond({locationId: context(location.href).locationId});
    if (request?.action === 'getContactId') respond({contactId: context(location.href).contactId});
    if (request?.action === 'showToast') {
      window.ghlUtilsShowToast(request.message);
      respond({success: true});
    }
  }
  chrome.runtime.onMessage.addListener(receive);

  // Observe just the changed subtrees. Rewalking the entire CRM after every
  // keystroke is expensive and also risks touching the extension's own UI.
  const pending = new Set();
  let frame = null;
  const observer = new MutationObserver(changes => {
    syncRoute();
    for (const change of changes) {
      repairLinks(change);
      if (change.target.closest?.(ignore)) continue;
      for (const node of change.addedNodes) pending.add(node);
    }
    if (!currentLocationId) return pending.clear();
    if (frame === null && pending.size) frame = requestAnimationFrame(() => {
      frame = null;
      for (const node of pending) scan(node);
      pending.clear();
    });
  });
  observer.observe(document.body, {childList: true, subtree: true});
  window.navigation?.addEventListener('currententrychange', syncRoute);
  window.addEventListener('popstate', syncRoute);
  document.addEventListener('visibilitychange', syncRoute);
  syncRoute();
})();
