// MV3 service worker. All executable functions are bundled in the extension.
importScripts('commands.js', 'shortcuts.js', 'content-custom-domain.js', 'detect-ghl.js', 'inject.js');

const menuTypes = {
  workflow: 'Open workflow',
  page: 'Open page or funnel',
  form: 'Open form',
  survey: 'Open survey',
  contact: 'Open contact',
  audit: 'View contact audit logs'
};

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const [type, title] of Object.entries(menuTypes)) {
      chrome.contextMenus.create({
        id: 'ghl-open-' + type, title: title + ' “%s”', contexts: ['selection'],
        documentUrlPatterns: ['https://*.gohighlevel.com/*']
      });
    }
  });
});

function fail(error) {
  return {success: false, error};
}

async function openNextTo(tab, url) {
  await chrome.tabs.create({url, windowId: tab.windowId, index: tab.index + 1, active: true});
  return {success: true, url};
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
  let url = type === 'section' ? GHLCommands.sectionUrl(request.command, locationId)
    : GHLCommands.buildUrl(type, id, locationId);
  if (!url) return fail('Choose a supported command and a valid ID.');
  if (contactId && type === 'workflow') url += '/status?contactId=' + contactId;
  return openNextTo(tab, url);
}

async function openPageBuilder(tab) {
  const page = await inspectBuilderTab(tab);
  if (!page.isGHLPage) return fail('No GoHighLevel page builder found on this tab.');
  return openNextTo(tab, 'https://app.gohighlevel.com/location/' + page.locationId + '/page-builder/' + page.pageId);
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
    if (command === 'open-command-palette') {
      if (GHLCommands.context(tab.url).locationId) {
        await chrome.tabs.sendMessage(tab.id, {action: 'toggleCommandPalette'});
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
    args: [request.method, request.endpoint, request.data ?? null, locationId]
  });
  return frame?.result || fail('Unable to reach the current GoHighLevel page.');
}

async function dispatch(request, sender) {
  if (request.action === 'requestRevex') return requestRevex(request, sender);
  const fromPopup = sender.url?.split(/[?#]/, 1)[0] === chrome.runtime.getURL('popup.html');
  let tab = sender.tab;
  if (fromPopup) {
    [tab] = await chrome.tabs.query({active: true, currentWindow: true});
    if (!tab || (request.tabId != null && request.tabId !== tab.id)) return fail('The active tab changed. Try again.');
  } else if (!tab || sender.frameId !== 0 || !/^https:\/\/(?:[a-z0-9-]+\.)*gohighlevel\.com\//i.test(tab.url)) {
    return fail('Open a GoHighLevel tab first.');
  }
  if (request.action === 'navigate') return handleNavigation(request, tab, fromPopup);
  if (request.action === 'extractPageInfo') return inspectBuilderTab(tab);
  return openPageBuilder(tab);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !request ||
      !['navigate', 'openPageBuilder', 'extractPageInfo', 'requestRevex'].includes(request.action)) return;
  dispatch(request, sender).then(sendResponse, () => sendResponse(fail('Unable to complete this action. Reload the tab and try again.')));
  return true;
});
