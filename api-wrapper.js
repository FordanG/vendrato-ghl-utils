// Requests from the inspector, searches, and bulk editor stay tied to their
// source location even while storage reads or API calls are pending.
(() => {
  const getLocationId = () => GHLCommands.context(window.location.href).locationId;
  const usePit = async () => (await chrome.storage.sync.get(['authMethod'])).authMethod === 'pit';

  async function request(method, endpoint, payload = null) {
    const locationId = getLocationId();
    const checkLocation = () => {
      if (!locationId || locationId !== getLocationId()) throw new Error('Location changed. Try again.');
    };
    const pit = await usePit();
    checkLocation();
    if (!pit) return window.ghlUtilsRevex[method.toLowerCase()](endpoint, payload);

    const {ghlApiKey} = await GHLSettings.get(['ghlApiKey']);
    if (!ghlApiKey) throw new Error('Private Integration Token not configured');
    checkLocation();
    const response = await fetch('https://services.leadconnectorhq.com' + endpoint, {
      method, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      headers: {
        'Authorization': 'Bearer ' + ghlApiKey,
        'Version': '2021-07-28',
        'Content-Type': 'application/json'
      },
      body: method === 'GET' ? undefined : JSON.stringify(payload)
    });
    if (!response.ok) throw new Error('API error: ' + response.status);
    const data = await response.json();
    checkLocation();
    return {data, status: response.status};
  }

  window.ghlUtilsAPI = {
    get: endpoint => request('GET', endpoint),
    post: (endpoint, data) => request('POST', endpoint, data),
    put: (endpoint, data) => request('PUT', endpoint, data),
    getLocationId,
    usesToken: usePit,
    waitForReady: async () => (await usePit()) || window.ghlUtilsRevex.waitForReady()
  };
})();
