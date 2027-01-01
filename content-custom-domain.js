// Imported by the service worker. No automatic scripts on customer sites.
async function inspectBuilderTab(tab) {
  const missing = {isGHLPage: false};
  if (!tab?.url?.startsWith('https://')) return missing;

  // Prefer the address of the current app tab over cached data from an SPA
  // or a different location. Only HighLevel and approved domains qualify for route parsing.
  const {locationId} = GHLCommands.context(tab.url);
  if (locationId) {
    const path = new URL(tab.url).pathname;
    const match = path.match(/^\/(?:v2\/)?location\/[^/]+\/(page-builder|funnels\/[^/]+\/(?:editor|preview)|websites\/[^/]+\/editor)\/([^/]+)\/?$/);
    if (match && GHLCommands.validId(match[2])) {
      const type = match[1].startsWith('funnels/') ? 'funnel' :
        match[1].startsWith('websites/') ? 'website' : 'page-builder';
      return {isGHLPage: true, type, locationId, pageId: match[2]};
    }
  }

  // A toolbar or shortcut gesture grants activeTab on a custom HTTPS page.
  // Treat page-provided values as untrusted, including on a white-label site.
  // They may form a builder link but must never change the last GHL location.
  try {
    const [frame] = await chrome.scripting.executeScript({
      target: {tabId: tab.id}, world: 'MAIN', func: readGhlBuilderIds
    });
    const data = frame?.result;
    if (!GHLCommands.validId(data?.pageId) || !GHLCommands.validId(data?.locationId)) return missing;
    if (locationId && locationId !== data.locationId) return missing;
    return {isGHLPage: true, type: 'custom-domain', locationId: data.locationId, pageId: data.pageId};
  } catch {
    // Restricted browser pages and tabs that navigated out of the grant.
    return missing;
  }
}
