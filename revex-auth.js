// Keep Revex operations in the tab that requested them. No page listeners,
// DOM script tags, raw tokens, or postMessage payloads are needed.
(() => {
  let ready = false;
  const getLocationId = () => GHLCommands.context(window.location.href).locationId;

  async function request(method, endpoint = '', data = null) {
    const locationId = getLocationId();
    if (!locationId) throw new Error('Open a GoHighLevel location first.');
    let timer;
    try {
      const response = await Promise.race([
        chrome.runtime.sendMessage({action: 'requestRevex', method, endpoint, data, locationId}),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('GoHighLevel request timed out.')), method === 'READY' ? 15000 : 30000);
        })
      ]);
      if (!response?.success) throw new Error(response?.error || 'Unable to reach GoHighLevel.');
      if (getLocationId() !== locationId) throw new Error('The active location changed.');
      ready = true;
      return method === 'READY' ? true : {data: response.data, status: response.status};
    } catch (error) {
      ready = false;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  window.ghlUtilsRevex = {
    get: endpoint => request('GET', endpoint),
    post: (endpoint, data) => request('POST', endpoint, data),
    put: (endpoint, data) => request('PUT', endpoint, data),
    getLocationId,
    waitForReady: () => request('READY'),
    isReady: () => ready
  };
})();
