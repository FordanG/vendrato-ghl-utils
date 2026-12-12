// The service worker serializes this function into the originating GHL
// document on demand. Keep it self-contained. The app's existing service
// applies its own session. Never read or broadcast login tokens.
async function runGhlRequest(method, endpoint, data, locationId) {
  const inLocation = () => location.protocol === 'https:' &&
    /^(?:[a-z0-9-]+\.)*gohighlevel\.com$/.test(location.hostname) &&
    location.pathname.match(/^\/(?:v2\/)?location\/([^/]+)(?:\/|$)/)?.[1] === locationId;

  try {
    // The user may switch sub-accounts while waiting for Vue to initialize.
    for (let attempt = 0; attempt < 50; attempt++) {
      if (!inLocation()) return {error: 'Location changed. Open the intended account and try again.'};
      const app = document.querySelector('#app')?.__vue_app__;
      const service = app?.config?.globalProperties?.revexBackendService;
      if (service) {
        if (method === 'READY') return {success: true};
        const url = 'https://backend.leadconnectorhq.com' + endpoint;
        let response;
        if (method === 'GET') response = await service.get(url);
        else if (method === 'POST') response = await service.post(url, data);
        else if (method === 'PUT') response = await service.put(url, data);
        else return {error: 'Unsupported request.'};
        if (!inLocation()) return {error: 'Location changed during the request.'};
        return {success: true, data: response.data, status: response.status};
      }
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return {error: 'GoHighLevel is still loading. Refresh the tab and try again.'};
  } catch (error) {
    const status = error?.response?.status;
    return {error: Number.isInteger(status) ? 'GoHighLevel request failed (' + status + ').' : 'GoHighLevel request failed.'};
  }
}
