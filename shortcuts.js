// Store named destinations on this device, grouped by HighLevel location.
// Content scripts may read their own location. Only the popup can edit.
(() => {
  const catalog = globalThis.GHLCommands;
  async function dispatch(req, sender) {
    await GHLDomains.load();
    const popup = sender.url === chrome.runtime.getURL('popup.html');
    const ctx = catalog.context(sender.url);
    const id = req.locationId;
    if (!popup && !(req.action === 'commandContext' && ctx.locationId && ctx.locationId === id)) {
      return {error:'Open the GHL Utils popup to manage shortcuts.'};
    }
    if (!catalog.validId(id)) return {aliases:[]};
    const name = 'shortcuts:' + id;
    const data = await chrome.storage.local.get(name);
    let aliases = (Array.isArray(data[name]) ? data[name] : []).filter(a =>
      a?.locationId === id && catalog.validAlias(a.name) && catalog.buildUrl(a.type,a.id,id));
    if (req.action === 'saveShortcut') {
      const item = req.alias;
      if (!catalog.validAlias(item?.name) || !catalog.buildUrl(item.type,item.id,id))
        return {error:'Choose an unused command name and a valid resource ID.'};
      if (aliases.some(a => a.name === item.name)) return {error:'That shortcut already exists in this location.'};
      aliases.push({name:item.name, type:item.type, id:item.id, locationId:id});
      await chrome.storage.local.set({[name]:aliases});
    } else if (req.action === 'deleteShortcut') {
      aliases = aliases.filter(a => a.name !== req.name);
      await chrome.storage.local.set({[name]:aliases});
    }
    return {aliases};
  }

  // Serialize changes from simultaneous windows.
  let queue = Promise.resolve();
  chrome.runtime.onMessage.addListener((req,sender,reply) => {
    if (sender.id !== chrome.runtime.id ||
        !['commandContext','saveShortcut','deleteShortcut'].includes(req?.action)) return;
    queue = queue.then(() => dispatch(req,sender)).then(reply, () => reply({aliases:[],error:'Could not load shortcuts. Please try again.'}));
    return true;
  });
})();
