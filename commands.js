// Shared by the popup, service worker and in-page palette. Treat input as data
// only. Even pasted links and saved commands can only select these destinations.
(() => {
  const destinations = {
    workflow: 'workflow',
    page: 'funnels-websites/funnels',
    form: 'form-builder-v2',
    survey: 'survey-builder-v2',
    contact: 'contacts/detail',
    audit: 'settings/audit/logs'
  };
  const builtins = [
    ['workflow', ['/w'], 'Open a workflow'],
    ['page', ['/p'], 'Open a funnel or page'],
    ['form', ['/f'], 'Open a form'],
    ['survey', ['/s'], 'Open a survey'],
    ['contact', ['/c'], 'Open a contact'],
    ['audit', ['/a'], 'View contact audit logs'],
    ['builder', ['/b', '/pb'], 'Edit this page in the builder']
  ].map(([type, aliases, description]) => ({type, aliases, description, command: '/' + type}));

  const sections = [
    ['contacts', [], 'contacts', 'Contacts'],
    ['workflows', [], 'automation/workflows', 'Workflows'],
    ['opportunities', ['/o'], 'opportunities', 'Opportunities'],
    ['conversations', ['/v'], 'conversations', 'Conversations'],
    ['calendars', ['/calendar'], 'calendars', 'Calendars'],
    ['funnels', [], 'funnels-websites', 'Funnels and websites'],
    ['dashboard', ['/d'], 'dashboard', 'Dashboard'],
    ['settings', [], 'settings', 'Settings']
  ].map(([name, aliases, path, label]) => ({
    type: 'section', command: '/' + name, aliases, path, description: 'Go to ' + label
  }));
  const names = item => [item.command, ...item.aliases];
  const reserved = new Set([...builtins, ...sections].flatMap(names));
  const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
  const validAlias = name => typeof name === 'string' && /^[a-z][a-z0-9_-]{1,23}$/.test(name) && !reserved.has('/' + name);

  // HighLevel sign-ins belong to one domain, so links stay on the domain in use.
  // Content scripts only run on HighLevel or on a domain the user turned on.
  // Elsewhere, approved white-label domains are supplied by GHLDomains.
  const defaultHost = 'app.gohighlevel.com';
  const pageHost = globalThis.location?.protocol === 'https:' ? globalThis.location.hostname : null;
  let customHosts = new Set();
  const validHost = host => typeof host === 'string' && host.length <= 253 &&
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])$/.test(host);
  const officialHost = host => typeof host === 'string' && /^(?:[a-z0-9-]+\.)*gohighlevel\.com$/.test(host);
  const allowedHost = host => officialHost(host) || (validHost(host) && (host === pageHost || customHosts.has(host)));
  const setCustomHosts = hosts => { customHosts = new Set(hosts.filter(validHost)); };

  // The domain of any plain HTTPS page, whether or not it is approved.
  function siteHost(input) {
    let url;
    try { url = new URL(input); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return validHost(url.hostname) ? url.hostname : null;
  }

  function route(input) {
    if (typeof input !== 'string' || !/^https:\/\//i.test(input) || /[\\\s]/.test(input)) return null;
    // Reject dot segments before URL() silently normalizes them.
    if (/\/(?:\.|%2e){1,2}(?=\/|[?#]|$)/i.test(input)) return null;
    let url;
    try { url = new URL(input); } catch { return null; }
    const host = siteHost(input);
    if (!host || !allowedHost(host)) return null;
    const match = url.pathname.match(/^\/(?:v2\/)?location\/([^/]+)(?:\/(.*))?$/);
    if (!match || !validId(match[1])) return null;
    return {host, locationId: match[1], path: (match[2] || '').replace(/\/$/, ''), query: url.searchParams};
  }

  function context(input) {
    const current = route(input);
    if (!current) return {locationId: null, contactId: null};
    const {locationId, path, query} = current;
    let id = path.match(/^contacts\/detail\/([^/]+)(?:\/|$)/)?.[1];
    if (path === destinations.audit) id = query.get('documentId') || query.get('id');
    id ||= query.get('contactId');
    return {locationId, contactId: validId(id) ? id : null};
  }

  const locationHost = input => route(input)?.host || null;

  function resource(input) {
    const current = route(input);
    if (!current) return null;
    const {query, locationId} = current;
    // HighLevel's Automation editor and older direct links refer to the
    // same workflow. Normalize just this known route before matching IDs.
    const path = current.path.replace(/^automation\/workflow\//, 'workflow/');
    for (const [type, prefix] of Object.entries(destinations)) {
      if (type === 'audit' ? path !== prefix : !path.startsWith(prefix + '/')) continue;
      let id = path.slice(prefix.length + 1);
      if (type === 'audit') id = query.get('documentId') || query.get('id');
      if (type === 'workflow') {
        id = id.replace(/\/status$/, '');
        if (id === 'list') return null;
      }
      if (validId(id)) return {type, id, locationId};
    }
    return null;
  }

  function buildUrl(type, id, locationId, host = pageHost || defaultHost) {
    if (typeof type !== 'string' || !Object.hasOwn(destinations, type) || !validId(id) || !validId(locationId) || !allowedHost(host)) return null;
    const base = 'https://' + host + (type === 'workflow' ? '' : '/v2');
    const suffix = type === 'audit' ? '?documentId=' + id : '/' + id;
    return base + '/location/' + locationId + '/' + destinations[type] + suffix;
  }

  function sectionUrl(command, locationId, host = pageHost || defaultHost) {
    const section = sections.find(item => names(item).includes(command));
    if (!section || !validId(locationId) || !allowedHost(host)) return null;
    return 'https://' + host + '/v2/location/' + locationId + '/' + section.path;
  }

  function commands(ctx) {
    const result = [...builtins];
    if (ctx.sections) result.push(...sections);
    if (!validId(ctx.locationId) || !Array.isArray(ctx.aliases)) return result;
    for (const item of ctx.aliases) {
      if (!item || item.locationId !== ctx.locationId || !validAlias(item.name) ||
          !buildUrl(item.type, item.id, item.locationId)) continue;
      result.push({
        command: '/' + item.name, aliases: [], type: item.type, id: item.id,
        description: 'Saved ' + item.type, custom: true
      });
    }
    return result;
  }

  function parse(text, ctx = {}) {
    const input = typeof text === 'string' ? text.trim() : '';
    if (!input) return {error: 'Enter a command, an ID or a HighLevel link.'};
    let arg = input;
    let item;
    if (input.startsWith('/')) {
      const key = input.split(/\s/, 1)[0].toLowerCase();
      item = commands(ctx).find(row => names(row).includes(key));
      if (!item) return {error: 'Unknown command. Type / to see available commands.'};
      arg = input.slice(key.length).trim();
      if ((item.custom || ['builder', 'section'].includes(item.type)) && arg) {
        return {error: 'Use ' + item.command + ' on its own.'};
      }
      if (item.type === 'builder') return {type: 'builder'};
    }
    const {locationId} = ctx;
    if (!validId(locationId)) return {error: 'Open a HighLevel location first.'};
    if (item?.type === 'section') return {type: 'section', command: item.command, locationId};
    if (item?.custom) return {type: item.type, id: item.id, custom: true, locationId};
    if (item?.type === 'audit' && !arg && validId(ctx.contactId)) arg = ctx.contactId;
    if (!arg) return {error: 'Add an ID after ' + item.command + '.'};
    if (arg.includes('://')) {
      const link = resource(arg);
      if (!link) return {error: 'Paste a supported HighLevel link or just its ID.'};
      if (link.locationId !== locationId) return {error: 'This link belongs to a different location. Switch locations first.'};
      if (item && link.type !== item.type) return {error: 'This link does not match ' + item.command + '.'};
      return link;
    }
    // A # disambiguates a short record ID from a name in the palette.
    if (item && arg.startsWith('#')) arg = arg.slice(1);
    if (!validId(arg)) return {error: 'IDs can contain letters, numbers, hyphens and underscores.'};
    return {type: item?.type || 'workflow', id: arg, locationId};
  }

  // null means a direct command. Quoting a long, ID-like name forces lookup.
  // Wait for the closing quote instead of searching for a partial name.
  function nameQuery(text) {
    const arg = text.trim().match(/^\/(?:workflow|w|contact|c|audit|a)\s+(.+)$/i)?.[1];
    if (!arg || arg.includes('://') || arg.startsWith('#')) return null;
    if (arg.startsWith('"')) return arg.endsWith('"') ? arg.slice(1, -1).trim() : '';
    return validId(arg) && arg.length >= 16 ? null : arg;
  }

  // Preserve the argument when cycling destinations for a pasted ID.
  function suggest(text, ctx = {}) {
    const input = text.trim();
    const rows = commands(ctx);
    if (!input || input === '/') return rows;
    const key = input.split(/\s/, 1)[0].toLowerCase();
    if (input.startsWith('/')) {
      if (/\s/.test(input)) return rows.filter(item => names(item).includes(key));
      return rows.filter(item => names(item).some(name => name.startsWith(key)))
        .sort((a, b) => Number(names(b).includes(key)) - Number(names(a).includes(key)));
    }
    if (input.includes('://')) {
      const link = resource(input);
      return link ? builtins.filter(item => item.type === link.type) : [];
    }
    const query = input.toLowerCase();
    const hits = rows.filter(item => item.command.includes(query) || item.description.toLowerCase().includes(query));
    if (hits.length || !validId(input)) return hits;
    return builtins.filter(item => item.type !== 'builder');
  }

  function complete(text, item) {
    if (!item) return text;
    const input = text.trim();
    if (item.custom || item.type === 'section' || item.type === 'builder') {
      const key = input.split(/\s/, 1)[0].toLowerCase();
      return names(item).includes(key) && input.length > key.length ? input : item.command;
    }
    const arg = input.startsWith('/') ? input.replace(/^\S+\s*/, '') :
      (input.includes('://') || (validId(input) && !item.command.includes(input.toLowerCase()) &&
        !item.description.toLowerCase().includes(input.toLowerCase())) ? input : '');
    return item.command + ' ' + arg;
  }

  // Rank only the server's location-filtered results. Preserve server order for ties.
  function rankResults(rows, query) {
    const normalize = value => String(value).trim().replace(/\s+/g, ' ').toLowerCase();
    const key = normalize(query);
    const counts = new Map();
    const groups = [[], [], []];
    for (const row of rows) {
      const title = normalize(row.title);
      counts.set(title, (counts.get(title) || 0) + 1);
      groups[title === key ? 0 : title.startsWith(key) ? 1 : 2].push({row, title});
    }
    return groups.flat().map(({row, title}) => counts.get(title) > 1 ? {...row, duplicate: true} : row);
  }

  globalThis.GHLCommands = Object.freeze({
    builtins, sections, validId, validAlias, validHost, officialHost, allowedHost, setCustomHosts, siteHost, locationHost, context, resource, buildUrl, sectionUrl, parse, suggest, complete, rankResults, nameQuery
  });
})();
