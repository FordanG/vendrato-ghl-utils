// White-label domains the user has turned on. Chrome's own permission list is
// the only record, so removing access in Chrome's settings also works here.
(() => {
  const C = GHLCommands;
  const pattern = host => 'https://' + host + '/*';

  async function load() {
    const {origins = []} = await chrome.permissions.getAll();
    // Ignore wildcards. Only an exact, approved domain counts as HighLevel.
    const hosts = origins.map(origin => origin.match(/^https:\/\/([^/*:]+)\/\*$/)?.[1])
      .filter(host => C.validHost(host) && !C.officialHost(host)).sort();
    C.setCustomHosts(hosts);
    return hosts;
  }

  globalThis.GHLDomains = Object.freeze({pattern, load});
})();
