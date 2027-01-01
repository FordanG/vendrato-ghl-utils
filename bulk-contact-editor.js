// GHL Utils - Bulk Contact Field Editor
// Allows users to bulk edit contact fields without Excel export/import

(() => {
// State management
let bulkEditorState = {
  selectedContacts: [],
  locationId: null,
  customFields: [],
  run: null
};

// Watch one contacts list at a time. Never carry a selection, modal or
// custom fields into another sub-account after an SPA navigation.
function listLocation() {
  const {locationId} = GHLCommands.context(location.href);
  return locationId && /\/contacts(?:\/|$)/.test(location.pathname) &&
    !location.pathname.includes('/contacts/detail/') ? locationId : null;
}

function initBulkContactEditor() {
  let lastSelectedCount = 0;
  const checkSelection = () => {
    const locationId = listLocation();
    if (locationId !== bulkEditorState.locationId) {
      bulkEditorState.locationId = locationId;
      bulkEditorState.selectedContacts = [];
      bulkEditorState.customFields = [];
      lastSelectedCount = 0;
      hideBulkEditButton();
      leaveBulkEditModal();
    }
    if (!locationId) return;

    // Find all checked checkboxes, but ONLY those that are in actual contact rows
    const allCheckedBoxes = Array.from(document.querySelectorAll('input[type="checkbox"]:checked:not([disabled])'));

    // Filter to only checkboxes that are in actual table rows or contact cards
    const selectedCheckboxes = allCheckedBoxes.filter(cb => {
      // Must have a parent row
      const hasParentRow = cb.closest('tr, [role="row"], [class*="row"]') !== null;

      // Exclude checkboxes in headers
      const isInHeader = cb.closest('thead, [role="columnheader"]') !== null;

      // Exclude filter/search checkboxes (typically have specific IDs like "name", "email", etc.)
      const hasFilterId = ['name', 'email', 'phone', 'tags', 'status'].includes(cb.id);

      // Exclude "select all" checkboxes
      const isSelectAll =
        cb.getAttribute('aria-label')?.toLowerCase().includes('select all') ||
        cb.id?.toLowerCase().includes('select-all') ||
        cb.id?.toLowerCase().includes('selectall');

      return hasParentRow && !isInHeader && !hasFilterId && !isSelectAll;
    });

    // Extract contact IDs from selected rows
    const selectedContacts = [];
    selectedCheckboxes.forEach((checkbox) => {
      // Try to find contact ID from various sources
      let contactId =
        checkbox.getAttribute('data-contact-id') ||
        checkbox.getAttribute('data-id') ||
        checkbox.getAttribute('value') ||
        checkbox.getAttribute('id') ||
        findContactIdFromRow(checkbox);

      // Clean up the ID (remove any prefixes like "contact-")
      if (contactId) {
        contactId = contactId.replace(/^(contact-|id-|row-)/, '');
      }

      if (GHLCommands.validId(contactId) && contactId.length >= 16 && contactId.length <= 32) {
        selectedContacts.push(contactId);
      }
    });

    // Remove duplicates
    bulkEditorState.selectedContacts = [...new Set(selectedContacts)];

    // Show/hide bulk edit button based on selection
    if (bulkEditorState.selectedContacts.length > 0 && bulkEditorState.selectedContacts.length !== lastSelectedCount) {
      showBulkEditButton();
      lastSelectedCount = bulkEditorState.selectedContacts.length;
    } else if (bulkEditorState.selectedContacts.length === 0 && lastSelectedCount > 0) {
      hideBulkEditButton();
      lastSelectedCount = 0;
    }
  };

  let pending = false;
  const schedule = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; checkSelection(); });
  };
  checkSelection();
  new MutationObserver(schedule).observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['checked', 'aria-checked']
  });
  document.addEventListener('change', e => { if (e.target.type === 'checkbox') schedule(); }, true);
  window.navigation?.addEventListener('currententrychange', schedule);
  window.addEventListener('popstate', schedule);
}

// Find contact ID from checkbox's parent row
function findContactIdFromRow(checkbox) {
  // Try multiple row detection strategies
  let row = checkbox.closest('tr') ||
            checkbox.closest('[role="row"]') ||
            checkbox.closest('[class*="row"]') ||
            checkbox.closest('[class*="Row"]') ||
            checkbox.closest('[class*="item"]') ||
            checkbox.closest('[class*="Item"]');

  if (!row) {
    return null;
  }

  // Strategy 1: Check row's data attributes
  const dataAttributes = ['data-contact-id', 'data-id', 'data-row-id', 'data-key', 'data-record-id'];
  for (const attr of dataAttributes) {
    const value = row.getAttribute(attr);
    if (value && value.length >= 16 && value.length <= 32) {
      return value;
    }
  }

  // Strategy 2: Look for ID in row's child elements (links, buttons, etc.)
  const links = row.querySelectorAll('a[href*="/contacts/detail/"]');
  if (links.length > 0) {
    const match = links[0].href.match(/\/contacts\/detail\/([A-Za-z0-9_-]{16,32})/);
    if (match) {
      return match[1];
    }
  }

  // Strategy 3: Check for any child elements with data-id attributes
  const elementsWithId = row.querySelectorAll('[data-id], [data-contact-id], [data-key]');
  for (const elem of elementsWithId) {
    const id = elem.getAttribute('data-id') ||
               elem.getAttribute('data-contact-id') ||
               elem.getAttribute('data-key');
    if (id && id.length >= 16 && id.length <= 32) {
      return id;
    }
  }

  // Do not infer a contact ID from arbitrary CRM text or unrelated attributes.
  return null;
}

// Show bulk edit button
function showBulkEditButton() {
  // Remove existing button if any
  hideBulkEditButton();

  const button = document.createElement('button');
  button.id = 'ghl-utils-bulk-edit-btn';
  button.innerHTML = `
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style="margin-right: 6px;">
      <path d="M12.854 1.146a.5.5 0 0 0-.707 0L10.5 2.793 13.207 5.5l1.647-1.646a.5.5 0 0 0 0-.708l-2-2zm.646 3.854l-2.707-2.707L3.5 9.586V12h2.414l7.293-7.293z"/>
      <path d="M1 13.5A1.5 1.5 0 0 0 2.5 15h11a1.5 1.5 0 0 0 1.5-1.5v-6a.5.5 0 0 0-1 0v6a.5.5 0 0 1-.5.5h-11a.5.5 0 0 1-.5-.5v-11a.5.5 0 0 1 .5-.5H9a.5.5 0 0 0 0-1H2.5A1.5 1.5 0 0 0 1 2.5v11z"/>
    </svg>
    <span style="display: flex; align-items: center; gap: 6px;">
      Bulk Edit (${bulkEditorState.selectedContacts.length})
      <span style="
        background: rgba(255, 255, 255, 0.25);
        padding: 2px 6px;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.5px;
      ">BETA</span>
    </span>
  `;
  button.style.cssText = `
    position: fixed;
    bottom: 20px;
    right: 80px;
    background: #151513;
    color: white;
    padding: 14px 24px;
    border: none;
    border-radius: 8px;
    font-size: 14px;
    font-weight: 600;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    cursor: pointer;
    z-index: 99999998;
    box-shadow: 0 4px 16px rgba(160, 55, 16, 0.4);
    display: flex;
    align-items: center;
    transition: all 0.3s ease;
    animation: slideInUp 0.3s ease-out;
  `;

  button.addEventListener('mouseenter', () => {
    button.style.transform = 'translateY(-2px)';
    button.style.boxShadow = '0 6px 20px rgba(160, 55, 16, 0.5)';
  });

  button.addEventListener('mouseleave', () => {
    button.style.transform = 'translateY(0)';
    button.style.boxShadow = '0 4px 16px rgba(160, 55, 16, 0.4)';
  });

  button.addEventListener('click', () => {
    openBulkEditModal();
  });

  document.body.appendChild(button);
}

// Hide bulk edit button
function hideBulkEditButton() {
  const button = document.getElementById('ghl-utils-bulk-edit-btn');
  if (button) {
    button.remove();
  }
}

// Open bulk edit modal
async function openBulkEditModal() {
  const locationId = listLocation();
  const selected = [...bulkEditorState.selectedContacts];
  if (!locationId || bulkEditorState.locationId !== locationId || !selected.length) return;
  if (document.getElementById('ghl-utils-bulk-edit-modal')) return;

  // Fetch custom fields if not already loaded
  if (bulkEditorState.customFields.length === 0) {
    showToast('Loading custom fields...', 2000);
    await fetchCustomFields(locationId);
  }

  if (locationId !== listLocation() || document.getElementById('ghl-utils-bulk-edit-modal')) return;
  bulkEditorState.run = null;
  // Create modal overlay
  const overlay = document.createElement('div');
  overlay.id = 'ghl-utils-bulk-edit-modal';
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background: rgba(0, 0, 0, 0.6);
    backdrop-filter: blur(4px);
    z-index: 999999999;
    display: flex;
    align-items: center;
    justify-content: center;
    animation: fadeIn 0.2s ease-out;
  `;

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) {
      closeBulkEditModal();
    }
  });

  // Create modal
  const modal = document.createElement('div');
  modal.style.cssText = `
    background: white;
    border-radius: 12px;
    width: 90%;
    max-width: 600px;
    max-height: 80vh;
    overflow-y: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
    animation: slideInDown 0.3s ease-out;
  `;

  modal.innerHTML = `
    <div style="padding: 24px; border-bottom: 1px solid #e5e7eb;">
      <div style="display: flex; justify-content: space-between; align-items: center;">
        <h2 style="margin: 0; font-size: 20px; font-weight: 600; color: #111827; display: flex; align-items: center; gap: 10px;">
          <span>Bulk edit ${countContacts(selected.length)}</span>
          <span style="
            background: #151513;
            color: white;
            padding: 3px 8px;
            border-radius: 4px;
            font-size: 11px;
            font-weight: 700;
            letter-spacing: 0.5px;
          ">BETA</span>
        </h2>
        <button id="ghl-utils-close-modal" style="
          background: none;
          border: none;
          font-size: 24px;
          color: #6b7280;
          cursor: pointer;
          padding: 0;
          width: 32px;
          height: 32px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 4px;
          transition: all 0.2s;
        ">&times;</button>
      </div>
    </div>

    <div style="padding: 24px;">
      <div style="margin-bottom: 20px;">
        <label style="display: block; margin-bottom: 8px; font-weight: 500; color: #374151;">
          Select Field to Edit
        </label>
        <select id="ghl-utils-field-select" style="
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #d1d5db;
          border-radius: 6px;
          font-size: 14px;
          color: #111827;
          background: white;
          cursor: pointer;
        ">
          <option value="">Choose a field...</option>
          <optgroup label="Standard Fields">
            <option value="firstName">First Name</option>
            <option value="lastName">Last Name</option>
            <option value="email">Email</option>
            <option value="phone">Phone</option>
            <option value="address1">Address Line 1</option>
            <option value="city">City</option>
            <option value="state">State</option>
            <option value="postalCode">Postal Code</option>
            <option value="country">Country</option>
            <option value="companyName">Company Name</option>
            <option value="website">Website</option>
            <option value="tags">Tags (comma-separated)</option>
          </optgroup>
        </select>
      </div>

      <div style="margin-bottom: 20px;">
        <label style="display: block; margin-bottom: 8px; font-weight: 500; color: #374151;">
          Update Action
        </label>
        <select id="ghl-utils-action-select" style="
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #d1d5db;
          border-radius: 6px;
          font-size: 14px;
          color: #111827;
          background: white;
          cursor: pointer;
        ">
          <option value="set">Set to value</option>
            <option value="add" hidden disabled>Add tags, keep existing ones</option>
            <option value="clear">Clear field</option>
        </select>
      </div>

      <div id="ghl-utils-value-container" style="margin-bottom: 20px;">
        <label style="display: block; margin-bottom: 8px; font-weight: 500; color: #374151;">
          New Value
        </label>
        <input type="text" id="ghl-utils-new-value" placeholder="Enter new value..." style="
          box-sizing: border-box;
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #d1d5db;
          border-radius: 6px;
          font-size: 14px;
          color: #111827;
        "/>
        <p id="ghl-utils-tag-note" hidden style="margin: 8px 0 0; font-size: 12px; color: #6b7280;">
          Separate tags with commas. "Set to value" replaces every existing tag.
        </p>
      </div>

      <div style="
        background: #f9fafb;
        border: 1px solid #e5e7eb;
        border-radius: 6px;
        padding: 12px;
        margin-bottom: 20px;
      ">
        <p style="margin: 0; font-size: 13px; color: #6b7280;">
          This change will update ${countContacts(selected.length)} in location <strong>${locationId}</strong>.
        </p>
      </div>

      <div id="ghl-utils-confirm" role="alert" hidden style="
        border: 1px solid #a3340d;
        border-radius: 6px;
        padding: 12px;
        margin-bottom: 20px;
        font-size: 14px;
        color: #111827;
        overflow-wrap: anywhere;
      "></div>

      <div style="display: flex; gap: 12px; justify-content: flex-end;">
        <button id="ghl-utils-cancel-btn" style="
          padding: 10px 20px;
          border: 1px solid #d1d5db;
          background: white;
          color: #374151;
          border-radius: 6px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        ">Cancel</button>
        <button id="ghl-utils-apply-btn" style="
          padding: 10px 20px;
          border: none;
          background: #151513;
          color: white;
          border-radius: 6px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        ">Review changes</button>
      </div>

      <div id="ghl-utils-progress-container" style="display: none; margin-top: 20px;">
        <div style="
          background: #f3f4f6;
          border-radius: 8px;
          height: 8px;
          overflow: hidden;
        ">
          <div id="ghl-utils-progress-bar" style="
            height: 100%;
            background: #151513;
            width: 0%;
            transition: width 0.3s ease;
          "></div>
        </div>
        <p id="ghl-utils-progress-text" style="
          margin: 8px 0 0;
          text-align: center;
          font-size: 13px;
          color: #6b7280;
        ">Processing...</p>
      </div>
      <div id="ghl-utils-results" role="status" style="margin-top: 16px; font-size: 14px; color: #111827;"></div>
    </div>
  `;

  const fields = modal.querySelector('#ghl-utils-field-select');
  if (bulkEditorState.customFields.length) {
    const group = document.createElement('optgroup');
    group.label = 'Custom Fields';
    for (const field of bulkEditorState.customFields) {
      if (GHLCommands.validId(field.id)) group.append(new Option(field.name, 'customField.' + field.id));
    }
    fields.append(group);
  }
  overlay.appendChild(modal);
  document.body.appendChild(overlay);

  setupBulkEditControls({overlay, modal, locationId, selected});
}

// Edit, then review, then run. The results stay open until dismissed.
function setupBulkEditControls({overlay, modal, locationId, selected}) {
  const $ = id => modal.querySelector('#ghl-utils-' + id);
  const field = $('field-select'), action = $('action-select'), value = $('new-value');
  const cancel = $('cancel-btn'), apply = $('apply-btn'), confirmation = $('confirm');
  const addOption = action.querySelector('[value="add"]');
  let change = null;

  function syncControls() {
    const tags = field.value === 'tags';
    addOption.hidden = addOption.disabled = !tags;
    if (!tags && action.value === 'add') action.value = 'set';
    $('value-container').style.display = action.value === 'clear' ? 'none' : 'block';
    $('tag-note').hidden = !tags;
  }
  field.addEventListener('change', () => {
    // Adding is the choice that cannot remove anything.
    if (field.value === 'tags') { addOption.disabled = false; action.value = 'add'; }
    syncControls();
  });
  action.addEventListener('change', syncControls);

  function review(next) {
    change = next;
    for (const control of [field, action, value]) control.disabled = !!change;
    confirmation.hidden = !change;
    confirmation.textContent = change ? describeChange(change, selected.length) : '';
    cancel.textContent = change ? 'Back' : 'Cancel';
    apply.textContent = change ? 'Update ' + countContacts(selected.length) : 'Review changes';
  }

  $('close-modal').addEventListener('click', closeBulkEditModal);
  cancel.addEventListener('click', () => {
    if (change && !bulkEditorState.run) review(null);
    else closeBulkEditModal();
  });
  apply.addEventListener('click', event => {
    if (!event.isTrusted || bulkEditorState.run) return;
    if (locationId !== listLocation() || selected.join() !== bulkEditorState.selectedContacts.join()) {
      closeBulkEditModal();
      showToast('The selection changed. Review it and reopen bulk edit.', 4000, 'warning');
      return;
    }
    if (change) {
      confirmation.hidden = true;
      apply.style.display = 'none';
      applyBulkEdit({overlay, modal, locationId, selected, change});
      return;
    }
    if (!field.value) return showToast('Select a field to edit.', 3000, 'warning');
    const tags = field.value === 'tags' ? parseTags(value.value) : null;
    if (action.value !== 'clear' && !(tags ? tags.length : value.value.trim())) {
      return showToast('Enter a new value.', 3000, 'warning');
    }
    review({
      field: field.value, label: field.selectedOptions[0].textContent.replace(' (comma-separated)', ''),
      action: action.value, value: tags || value.value
    });
  });
}

const countContacts = count => count + (count === 1 ? ' contact' : ' contacts');
const parseTags = text => text.split(',').map(tag => tag.trim()).filter(Boolean);

function describeChange({field, label, action, value}, count) {
  const people = countContacts(count) + '?';
  const who = ' on ' + people;
  if (field === 'tags') {
    if (action === 'add') return 'Add the tags ' + value.join(', ') + ' to ' + people + ' Existing tags stay.';
    if (action === 'set') return 'Replace every existing tag with ' + value.join(', ') + who;
    return 'Remove every tag' + who;
  }
  return action === 'clear' ? 'Clear ' + label + who : 'Set ' + label + ' to “' + value + '”' + who;
}

// Closing during an update stops it after the current batch and keeps the
// results visible. Closing at any other time dismisses the dialog.
function closeBulkEditModal() {
  const {run} = bulkEditorState;
  if (run?.active) {
    run.stopped = true;
    updateProgress(null, 'Stopping after the current batch...');
    return;
  }
  document.getElementById('ghl-utils-bulk-edit-modal')?.remove();
  bulkEditorState.run = null;
}

// The person moved to another page. Keep the results of a started update.
function leaveBulkEditModal() {
  if (!bulkEditorState.run || bulkEditorState.run.active) closeBulkEditModal();
}

window.addEventListener('beforeunload', event => {
  if (bulkEditorState.run?.active) event.preventDefault();
});

// Fetch custom fields from GHL API
async function fetchCustomFields(locationId) {
  try {
    // Check if API is available
    if (!window.ghlUtilsAPI) {
      console.error('[Bulk Editor] API not available!');
      throw new Error('API not initialized');
    }

    // Wait for API to be ready
    GHLLog.debug('[Bulk Editor] Waiting for API to be ready...');
    await window.ghlUtilsAPI.waitForReady();
    GHLLog.debug('[Bulk Editor] API is ready!');

    if (locationId !== listLocation()) return;
    const response = await window.ghlUtilsAPI.get(`/locations/${locationId}/customFields`);
    if (locationId !== listLocation()) return;

    if (response.status !== 200) {
      throw new Error(`API error: ${response.status}`);
    }

    GHLLog.debug('[Bulk Editor] Custom fields response:', response.data);

    // Handle different response structures
    if (response.data.customFields) {
      bulkEditorState.customFields = response.data.customFields;
    } else if (Array.isArray(response.data)) {
      bulkEditorState.customFields = response.data;
    } else {
      bulkEditorState.customFields = [];
    }

    GHLLog.debug('[Bulk Editor] Custom fields loaded:', bulkEditorState.customFields.length, bulkEditorState.customFields);
  } catch (error) {
    console.error('[Bulk Editor] Error fetching custom fields:', error);
    if (error.message.includes('not available')) {
      showToast('⚠️ Please refresh the page and try again.', 4000, 'error');
    } else {
      showToast('⚠️ Error loading custom fields. Please try again.', 4000, 'error');
    }
  }
}

// Apply bulk edit
async function applyBulkEdit({overlay, modal, locationId, selected, change}) {
  const cancel = modal.querySelector('#ghl-utils-cancel-btn');
  const progress = modal.querySelector('#ghl-utils-progress-container');
  const run = bulkEditorState.run = {active: false, stopped: false, overlay, locationId};

  async function execute(items, work, verb) {
    run.active = true;
    run.stopped = false;
    cancel.textContent = 'Stop';
    progress.style.display = 'block';
    updateProgress(0, verb + ' 0 of ' + items.length + ' contacts...');
    try {
      return await processInBatches(items, work, run, verb);
    } finally {
      run.active = false;
      progress.style.display = 'none';
      cancel.textContent = 'Close';
    }
  }

  const results = await execute(selected.map(contactId => ({contactId})),
    ({contactId}) => updateContact(contactId, change, locationId), 'Updated');

  let undone = [];
  const undo = async () => {
    const pending = results.filter(result => result.status === 'updated');
    const restored = await execute(pending, async result => {
      await putField(result.contactId, change.field, result.previous);
      return {contactId: result.contactId, status: 'restored'};
    }, 'Restored');
    undone = restored;
    for (const {contactId, status} of restored) {
      if (status === 'restored') results.find(result => result.contactId === contactId).status = 'restored';
    }
    show();
  };
  const show = () => showBulkResults({modal, results, undone, locationId, undo});
  show();
}

// Five contacts at a time with a pause, to stay within HighLevel's rate limits.
async function processInBatches(items, work, run, verb) {
  const batchSize = 5;
  const results = [];
  for (let i = 0; i < items.length; i += batchSize) {
    if (i) await new Promise(resolve => setTimeout(resolve, 1000));
    if (run.stopped || !run.overlay.isConnected || window.ghlUtilsAPI.getLocationId() !== run.locationId) break;
    results.push(...await Promise.all(items.slice(i, i + batchSize).map(async item => {
      try {
        return await work(item);
      } catch (error) {
        return {contactId: item.contactId, status: 'failed', error: error.message};
      }
    })));
    updateProgress(Math.round(results.length / items.length * 100),
      verb + ' ' + results.length + ' of ' + items.length + ' contacts...');
  }
  for (const {contactId} of items.slice(results.length)) results.push({contactId, status: 'skipped'});
  return results;
}

// Read the current value first. It is needed for undo, and to add tags
// without losing any. A contact that cannot be read is left unchanged.
async function updateContact(contactId, change, locationId) {
  const {data} = await window.ghlUtilsAPI.get('/contacts/' + contactId);
  const contact = data?.contact || data;
  if (!contact || contact.id !== contactId || (contact.locationId && contact.locationId !== locationId)) {
    throw new Error('Could not read the contact. It was not changed.');
  }
  const previous = readField(contact, change.field);
  let value = change.action === 'clear' ? (change.field === 'tags' ? [] : '') : change.value;
  if (change.action === 'add') {
    const known = new Set(previous.map(tag => String(tag).toLowerCase()));
    const added = value.filter(tag => !known.has(tag.toLowerCase()));
    if (!added.length) return {contactId, status: 'unchanged'};
    value = [...previous, ...added];
  }
  await putField(contactId, change.field, value);
  return {contactId, status: 'updated', previous};
}

function readField(contact, field) {
  if (field === 'tags') {
    if (contact.tags != null && !Array.isArray(contact.tags)) throw new Error('Could not read existing tags. The contact was not changed.');
    return contact.tags || [];
  }
  if (!field.startsWith('customField.')) return contact[field] ?? '';
  const id = field.slice('customField.'.length);
  const entry = Array.isArray(contact.customFields) ? contact.customFields.find(item => item?.id === id) : null;
  return entry?.value ?? entry?.fieldValue ?? entry?.field_value ?? contact.customField?.[id] ?? '';
}

async function putField(contactId, field, value) {
  let payload = {[field]: value};
  if (field.startsWith('customField.')) {
    // The published API names this property differently from the app's own.
    const key = await window.ghlUtilsAPI.usesToken() ? 'fieldValue' : 'value';
    payload = {customFields: [{id: field.slice('customField.'.length), [key]: value}]};
  }
  const response = await window.ghlUtilsAPI.put('/contacts/' + contactId, payload);
  if (response.status !== 200) throw new Error('API error ' + response.status);
}

// List what happened to every contact, with a link to check each one.
function showBulkResults({modal, results, undone, locationId, undo}) {
  const container = modal.querySelector('#ghl-utils-results');
  container.replaceChildren();
  const failedUndo = undone.filter(result => result.status === 'failed');
  const groups = [
    ['Updated', results.filter(result => result.status === 'updated')],
    ['Restored', results.filter(result => result.status === 'restored')],
    ['Already had these tags', results.filter(result => result.status === 'unchanged')],
    ['Failed, check these', results.filter(result => result.status === 'failed'), true],
    ['Could not be restored', failedUndo, true],
    ['Not started', results.filter(result => result.status === 'skipped'), true]
  ];
  for (const [title, items, open] of groups) {
    if (!items.length) continue;
    const details = document.createElement('details');
    details.open = !!open;
    const summary = document.createElement('summary');
    summary.textContent = title + ': ' + items.length;
    details.append(summary);
    for (const {contactId, error} of items) {
      const row = document.createElement('div');
      const link = document.createElement('a');
      link.href = GHLCommands.buildUrl('contact', contactId, locationId);
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = contactId;
      row.append(link, error ? ' ' + error : '');
      details.append(row);
    }
    container.append(details);
  }
  if (!results.some(result => result.status === 'updated')) return;
  const button = document.createElement('button');
  button.id = 'ghl-utils-undo-btn';
  button.type = 'button';
  button.textContent = 'Undo these updates';
  button.style.cssText = 'margin-top: 12px; padding: 10px 20px; border: 1px solid #a3340d; background: white; color: #a3340d; border-radius: 6px; font-size: 14px; cursor: pointer;';
  button.addEventListener('click', event => {
    if (!event.isTrusted) return;
    if (window.ghlUtilsAPI.getLocationId() !== locationId) {
      showToast('Return to the original location to undo.', 4000, 'warning');
      return;
    }
    button.disabled = true;
    undo();
  });
  container.append(button);
}

// Update progress bar
function updateProgress(percent, text) {
  const progressBar = document.getElementById('ghl-utils-progress-bar');
  const progressText = document.getElementById('ghl-utils-progress-text');

  if (progressBar && percent !== null) {
    progressBar.style.width = `${percent}%`;
  }

  if (progressText) {
    progressText.textContent = text;
  }
}

// Show toast notification (reuse from main content.js if available, otherwise create inline)
// Delegates to the shared implementation in utils.js. Note the historical
// argument order (message, duration, type) is preserved by the shared fn.
function showToast(message, duration = 3000, type = 'info') {
  return window.ghlUtilsShowToast(message, duration, type);
}

// Initialize when content script loads
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initBulkContactEditor);
} else {
  initBulkContactEditor();
}

})();
