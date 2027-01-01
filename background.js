// MV3 service worker. All executable functions are bundled in the extension.
importScripts('commands.js', 'domains.js', 'domain-scripts.js', 'shortcuts.js', 'content-custom-domain.js', 'detect-ghl.js', 'inject.js');

const {menuTypes} = GHLDomainScripts;

function fail(error) {
  return {success: false, error};
}

async function openNextTo(tab, url) {
  await chrome.tabs.create({url, windowId: tab.windowId, index: tab.index + 1, active: true});
  return {success: true, url};
}

// An approved agency tab can be on its dashboard, sign-in or builder page
// without a /location/ path. Keep those links on the agency's own domain.
async function destinationHost(tab, fallbackId) {
  const current = GHLDomains.appHost(tab.url);
  if (current && !fallbackId) return current;
  const {locationHost, locationId} = await chrome.storage.sync.get(['locationHost', 'locationId']);
  // A different tab may have updated the synced fallback while the popup was open.
  if (fallbackId && locationId !== undefined &&
      (locationId !== fallbackId || (current && locationHost && current !== locationHost))) return null;
  if (current) return current;
  return GHLCommands.allowedHost(locationHost) ? locationHost : undefined;
}

async function handleNavigation(request, tab, fromPopup = false) {
  const current = GHLCommands.context(tab.url);
  // Never use another tab's synced location to service in-page requests.
  // The popup can supply its displayed fallback when opened outside GHL.
  const locationId = current.locationId || (fromPopup && request.locationId);
  if (!GHLCommands.validId(locationId)) return fail('Open a GoHighLevel location first.');
  if (request.locationId && request.locationId !== locationId) return fail('The active location changed. Try again.');
  const {type, id, contactId} = request;
  if (typeof type !== 'string') return fail('Invalid destination.');
  if (contactId != null && !GHLCommands.validId(contactId)) return fail('Invalid contact ID.');
  const host = await destinationHost(tab, current.locationId ? undefined : locationId);
  if (host === null || (fromPopup && request.sourceHost && request.sourceHost !== GHLCommands.locationHost(tab.url))) {
    return fail('The location or domain changed. Open the intended HighLevel location first.');
  }
  let url = type === 'section' ? GHLCommands.sectionUrl(request.command, locationId, host)
    : GHLCommands.buildUrl(type, id, locationId, host);
  if (!url) return fail('Choose a supported command and a valid ID.');
  if (contactId && type === 'workflow') url += '/status?contactId=' + contactId;
  return openNextTo(tab, url);
}

async function openPageBuilder(tab) {
  const page = await inspectBuilderTab(tab);
  if (!page.isGHLPage) return fail('No GoHighLevel page builder found on this tab.');
  const host = await destinationHost(tab) || 'app.gohighlevel.com';
  return openNextTo(tab, 'https://' + host + '/location/' + page.locationId + '/page-builder/' + page.pageId);
}

// A white-label domain that has not been turned on yet. This path is specific
// enough to offer the choice. It never grants access by itself.
function looksLikeHighLevel(url) {
  const host = GHLCommands.siteHost(url);
  if (!host || GHLCommands.allowedHost(host)) return false;
  const path = new URL(url).pathname;
  return /^\/v2\/location\/[a-zA-Z0-9_-]{1,128}(?:\/|$)/.test(path) ||
    /^\/location\/[a-zA-Z0-9_-]{1,128}\/(?:workflow|page-builder)\/[a-zA-Z0-9_-]{1,128}(?:\/|$)/.test(path);
}

async function checkDomain(tab) {
  const host = GHLCommands.siteHost(tab.url);
  if (!host || GHLCommands.allowedHost(host)) return {available: false};
  if (looksLikeHighLevel(tab.url)) return {available: true, host};
  const [frame] = await chrome.scripting.executeScript({
    target: {tabId: tab.id}, world: 'MAIN', func: findHighLevelApp
  });
  return {available: frame?.result === true, host};
}

// Only user-invoked shortcuts and context menus need a separate error surface.
// The popup and in-page palette receive structured failures instead.
async function showCommandError(tab, message) {
  if (!tab?.url?.startsWith('https://')) return;
  try {
    await chrome.scripting.executeScript({
      target: {tabId: tab.id},
      func: text => {
        const toast = document.createElement('div');
        toast.setAttribute('role', 'status');
        toast.textContent = text;
        toast.style.cssText = 'position:fixed;top:20px;right:20px;z-index:2147483647;background:#151513;color:white;border-radius:8px;padding:12px 16px;font:14px/1.5 system-ui,sans-serif';
        document.body.appendChild(toast);
        setTimeout(() => toast.remove(), 3500);
      },
      args: [message]
    });
  } catch { /* A restricted page or a closed tab is no longer available. */ }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const type = String(info.menuItemId).replace(/^ghl-open-/, '');
  if (!tab || !Object.hasOwn(menuTypes, type)) return;
  await GHLDomains.load();
  const {contactId} = GHLCommands.context(tab.url);
  const result = await handleNavigation({type, id: info.selectionText?.trim(), contactId}, tab)
    .catch(() => fail('Unable to open the resource.'));
  if (!result.success) await showCommandError(tab, result.error);
});

chrome.commands.onCommand.addListener(async (command, source) => {
  let tab = source;
  try {
    if (!tab?.url) [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab || (source && tab.id !== source.id)) return;
    await GHLDomains.load();
    if (command === 'open-command-palette') {
      if (GHLCommands.context(tab.url).locationId) {
        await chrome.tabs.sendMessage(tab.id, {action: 'toggleCommandPalette'});
      } else if (looksLikeHighLevel(tab.url)) {
        await showCommandError(tab, 'To use GHL Utils on this domain, click its toolbar icon and choose Turn on.');
      }
    } else if (command === 'open-page-builder') {
      const result = await openPageBuilder(tab);
      if (!result.success) await showCommandError(tab, result.error);
    }
  } catch {
    await showCommandError(tab, 'Reload this tab to use GHL Utils.');
  }
});

// Restrict authenticated traffic to the actions actually used by the packaged
// tools. The location and document come from Chrome, never from a page message.
function supportedRequest({method, endpoint, data}, locationId) {
  if (typeof endpoint !== 'string') return false;
  const path = endpoint.split('?', 1)[0];
  const contact = /^\/contacts\/[a-zA-Z0-9_-]{1,128}$/.test(path);
  switch (method) {
    case 'READY': return endpoint === '';
    case 'GET': {
      const workflow = path.match(/^\/workflow\/([a-zA-Z0-9_-]+)(?:\/[a-zA-Z0-9_-]{1,128})?$/);
      return contact || path === '/locations/' + locationId + '/customFields' || workflow?.[1] === locationId;
    }
    case 'POST': return endpoint === '/contacts/search/2' && data?.locationId === locationId;
    case 'PUT': return contact && endpoint === path && data && typeof data === 'object' && !Array.isArray(data);
    default: return false;
  }
}

async function requestRevex(request, sender) {
  const {locationId} = GHLCommands.context(sender.tab?.url);
  if (!locationId || locationId !== request.locationId || !sender.documentId ||
      sender.frameId !== 0 || !supportedRequest(request, locationId)) {
    return fail('Unsupported request or location changed. Refresh your GoHighLevel tab.');
  }
  const [frame] = await chrome.scripting.executeScript({
    target: {tabId: sender.tab.id, documentIds: [sender.documentId]},
    world: 'MAIN', func: runGhlRequest,
    args: [request.method, request.endpoint, request.data ?? null, locationId, GHLCommands.locationHost(sender.tab.url)]
  });
  return frame?.result || fail('Unable to reach the current GoHighLevel page.');
}

async function dispatch(request, sender) {
  await GHLDomains.load();
  if (request.action === 'requestRevex') return requestRevex(request, sender);
  const fromPopup = sender.url?.split(/[?#]/, 1)[0] === chrome.runtime.getURL('popup.html');
  let tab = sender.tab;
  if (fromPopup) {
    [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab || (request.tabId != null && request.tabId !== tab.id)) return fail('The active tab changed. Try again.');
  } else if (!tab || sender.frameId !== 0 || !GHLCommands.allowedHost(GHLCommands.siteHost(tab.url))) {
    return fail('Open a GoHighLevel tab first.');
  }
  if (request.action === 'checkDomain') return fromPopup ? checkDomain(tab) : fail('Open the GHL Utils popup.');
  if (request.action === 'syncDomains') {
    if (!fromPopup) return fail('Open the GHL Utils popup.');
    await GHLDomainScripts.sync();
    return {success: true};
  }
  if (request.action === 'navigate') return handleNavigation(request, tab, fromPopup);
  if (request.action === 'extractPageInfo') return inspectBuilderTab(tab);
  return openPageBuilder(tab);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !request ||
      !['navigate', 'openPageBuilder', 'extractPageInfo', 'requestRevex', 'checkDomain', 'syncDomains'].includes(request.action)) return;
  dispatch(request, sender).then(sendResponse, () => sendResponse(fail('Unable to complete this action. Reload the tab and try again.')));
  return true;
});
