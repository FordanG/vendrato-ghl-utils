// User credentials stay on this device, separate from synchronized preferences.
// Local storage is not encryption or a defense against a compromised device.
(() => {
  const secrets = ['ghlApiKey', 'openaiApiKey'];
  let migration;
  function migrate() {
    if (!migration) migration = (async () => {
      const [local, synced] = await Promise.all([chrome.storage.local.get(secrets), chrome.storage.sync.get(secrets)]);
      const missing = {};
      for (const key of secrets) if (!(key in local) && typeof synced[key] === 'string') missing[key] = synced[key];
      if (Object.keys(missing).length) await chrome.storage.local.set(missing);
      // Only remove the old copies once local persistence has succeeded.
      await chrome.storage.sync.remove(secrets);
    })().catch(error => { migration = null; throw error; });
    return migration;
  }
  window.GHLSettings = {
    async get(keys, callback) {
      await migrate();
      const [preferences, credentials] = await Promise.all([
        chrome.storage.sync.get(keys.filter(k => !secrets.includes(k))),
        chrome.storage.local.get(keys.filter(k => secrets.includes(k)))
      ]);
      const result = {...preferences, ...credentials};
      if (callback) callback(result);
      return result;
    },
    async set(values, callback) {
      await migrate();
      const credentials = {}, preferences = {};
      for (const [key,value] of Object.entries(values)) (secrets.includes(key) ? credentials : preferences)[key] = value;
      await chrome.storage.local.set(credentials);
      await chrome.storage.sync.set(preferences);
      if (callback) callback();
    }
  };
})();
