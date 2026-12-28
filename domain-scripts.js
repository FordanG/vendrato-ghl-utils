// Keep content scripts and context menus in step with the approved domains.
// Runs on install and startup too, as Chrome drops registrations on update.
(() => {
  const id = 'custom-domains';
  const [group] = chrome.runtime.getManifest().content_scripts;

  const menuTypes = {
    workflow: 'Open workflow',
    page: 'Open page or funnel',
    form: 'Open form',
    survey: 'Open survey',
    contact: 'Open contact',
    audit: 'View contact audit logs'
  };

  async function apply() {
    const matches = (await GHLDomains.load()).map(GHLDomains.pattern);
    await new Promise(resolve => chrome.contextMenus.removeAll(resolve));
    for (const [type, title] of Object.entries(menuTypes)) {
      chrome.contextMenus.create({
        id: 'ghl-open-' + type, title: title + ' “%s”', contexts: ['selection'],
        documentUrlPatterns: [...group.matches, ...matches]
      });
    }
    const existing = await chrome.scripting.getRegisteredContentScripts({ids: [id]});
    if (matches.length) {
      const script = {id, matches, js: group.js, css: group.css, runAt: group.run_at};
      await chrome.scripting[existing.length ? 'updateContentScripts' : 'registerContentScripts']([script]);
    } else if (existing.length) {
      await chrome.scripting.unregisterContentScripts({ids: [id]});
    }
  }

  // Permission events and popup requests can arrive together.
  let queue = Promise.resolve();
  const sync = () => {
    const result = queue.then(apply);
    queue = result.catch(error => console.error('[GHL Utils] Could not update domains', error));
    return result;
  };

  // Tabs that are already open work without a refresh.
  async function inject(url) {
    const tabs = await chrome.tabs.query({url});
    await Promise.allSettled(tabs.filter(tab => !tab.discarded).map(async tab => {
      const target = {tabId: tab.id};
      const [frame] = await chrome.scripting.executeScript({target, func: () => Boolean(globalThis.GHLCommands)});
      if (!frame?.result) {
        await chrome.scripting.insertCSS({target, files: group.css});
        await chrome.scripting.executeScript({target, files: group.js});
      }
      // The popup closes behind Chrome's prompt, so confirm on the page.
      if (tab.active) await chrome.tabs.sendMessage(tab.id, {action: 'showToast', message: 'GHL Utils is on. Press / in a location to search.'});
    }));
  }

  const update = () => sync().catch(() => {});
  chrome.runtime.onInstalled.addListener(update);
  chrome.runtime.onStartup.addListener(update);
  chrome.permissions.onRemoved.addListener(update);
  chrome.permissions.onAdded.addListener(async ({origins = []}) => {
    await update();
    const approved = (await GHLDomains.load()).map(GHLDomains.pattern);
    for (const url of origins) if (approved.includes(url)) await inject(url);
  });

  globalThis.GHLDomainScripts = Object.freeze({menuTypes, sync});
})();
