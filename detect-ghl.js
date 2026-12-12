// Serialized by chrome.scripting for a one-time, top-frame MAIN world read.
// Return only builder IDs. No script tag, listener, auth data, or storage.
function readGhlBuilderIds() {
  function ids(data) {
    if (!data) return null;
    const pageId = data.pageId || data.page_id || data.id;
    const locationId = data.locationId || data.location_id;
    if (typeof pageId !== 'string' || typeof locationId !== 'string') return null;
    return {pageId, locationId};
  }
  try {
    if (typeof useNuxtApp === 'function') {
      const result = ids(useNuxtApp()?.payload?.data?.pageData);
      if (result) return result;
    }
  } catch { /* Some Nuxt pages expose this function only inside a component. */ }
  try {
    const nuxt = window.__NUXT__;
    return ids(nuxt?.data?.[0]?.pageData) || ids(nuxt?.data?.pageData) || ids(nuxt?.pageData);
  } catch {
    return null;
  }
}
