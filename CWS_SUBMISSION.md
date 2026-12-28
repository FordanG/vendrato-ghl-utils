# GHL Utils for the Chrome Web Store

GHL Utils is an independent, open-source extension from Vendrato. HighLevel does not sponsor or endorse it.

## Listing details

| Field | Value |
| --- | --- |
| Name | GHL Utils by Vendrato |
| Developer | Vendrato |
| Language | English |
| Suggested category | Workflow & Planning |
| Homepage | [GHL Utils](https://ghlutils.com/) |
| Support | [GHL Utils support](https://ghlutils.com/support.html) |
| Privacy | [Privacy policy](https://ghlutils.com/privacy.html) |
| Source | [FordanG/vendrato-ghl-utils](https://github.com/FordanG/vendrato-ghl-utils) |

### Short description

Free, open-source slash commands and custom shortcuts for GoHighLevel. Inspect contacts, review workflows and jump to resources.

### Detailed description

Press / in a GoHighLevel location to find a workflow, open a contact or check an audit log. Type /w onboarding to search for a workflow by name. Use the arrow keys to select a result, then press Enter to open it or Ctrl+Enter (Command+Enter on Mac) to open a new tab.

- Type /c and a name to find a contact. On a contact record, use /a to open its audit log.
- Paste a supported HighLevel link or ID. Right-click a selected ID to choose the resource to open.
- Save a shortcut like /onboard for a workflow you visit often. Each location has its own shortcuts on this device.
- Use HighLevel on your agency's own domain? Turn on GHL Utils for it from the popup.
- Inspect a contact's fields and copy values. The beta bulk editor can set or clear a field on selected contacts.
- Review workflow actions, conditions, messages and tags. Export workflow details to a CSV file.
- On a supported page, use the toolbar or Alt+Shift+E (Option+Shift+B on Mac) to open the page builder.

Use your existing HighLevel account and permissions. GHL Utils reads the current page, resource IDs and selected text to provide these tools. Searches and record edits use HighLevel services. Custom shortcuts and optional API keys stay in this browser profile. Chrome can sync preferences, the last location ID and its domain.

OpenAI analysis is off by default. If you enable it with your own key, analysis sends the workflow data, including embedded messages and other values, to OpenAI. Exports with AI require a separate confirmation. Only share data you have permission to send.

Built by Vendrato and released under the MIT license. The screenshots use sample records in a demonstration workspace.

## Purpose and permissions

GHL Utils helps people navigate and inspect the contacts and workflows in their GoHighLevel workspace.

| Permission | Use |
| --- | --- |
| `activeTab` | On toolbar or shortcut invocation, check the active page for HighLevel builder IDs or the HighLevel app, including on a custom HTTPS domain. |
| `storage` | Save preferences, the most recent location ID and its domain, local shortcuts and optional API keys. |
| `contextMenus` | Offer resource destinations when the user selects an ID on a HighLevel page. |
| `scripting` | Run bundled functions in the selected page to read builder IDs or call the signed-in app's service in the originating document. |
| `https://*.gohighlevel.com/*` | Run the command palette and inspection controls on HighLevel pages and resolve the active location. |
| `https://*/*` (optional) | Never requested as a whole. When the user chooses **Turn on** for a white-label HighLevel domain, request access to that exact domain so the same tools run there. Agencies choose their own domains, so they cannot be listed in advance. |

The extension bundles its executable code. It uses API responses as data and does not download executable scripts. Automatic page access is restricted to the HighLevel host pattern above and to white-label domains the user has approved.

## Data practices

- **Page content and activity.** The extension uses the active URL, selected IDs, keyboard commands and relevant page content to provide navigation and inspection. Custom-domain detection runs on demand.
- **Contacts and communications.** Searches, field inspection and workflow review can involve names, email addresses, phone numbers, postal addresses, message templates and other CRM fields. Edits change records in HighLevel. CSV exports are files on the user's device.
- **Authentication.** The default integration uses HighLevel's existing signed-in service. An optional Private Integration Token authorizes supported requests to HighLevel. An optional OpenAI key authorizes requests to OpenAI. Keys use local extension storage.
- **Optional analysis.** When enabled, workflow JSON goes directly to OpenAI. It can contain personal information, messages, webhook URLs and other values embedded in the workflow. Review those values before enabling this feature.
- **Browser storage.** Chrome may synchronize settings, the most recent location ID and its domain. Named shortcuts stay local to the profile and are separated by HighLevel location.

Compare the release with the [privacy policy](https://ghlutils.com/privacy.html) and [Chrome's privacy fields](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) before certifying the data disclosures. Include optional features when evaluating each data category.

## Build and review

With Node.js and Python 3 installed, run the following from the extension directory.

```sh
cd build-system
npm test
npm run build
```

Load `build-system/dist/` through **Load unpacked** in Chrome's extension manager. Use the versioned ZIP from `build-system/` for the store package. Verify that its root contains `manifest.json` and the version matches the intended release.

For a functional check, use a HighLevel workspace with sample records. Try a name search, open a contact's audit log, save a shortcut and switch locations to confirm it stays in the original location. Inspect a workflow and export a CSV with OpenAI disabled. If testing bulk edits, select only disposable records and confirm the intended field and selection before applying.

### Listing artwork

Use the 128 × 128 PNG icon and at least one full-size screenshot. The suggested sequence shows the in-page palette, workflow search and workflow analysis in a demo workspace.

| File | Dimensions |
| --- | --- |
| `icon128.png` | 128 × 128 |
| `chrome-commands.png` | 1280 × 800 |
| `chrome-workflow-search.png` | 1280 × 800 |
| `chrome-analysis.png` | 1280 × 800 |
| `promo-440x280.png` | 440 × 280 |
| `promo-1400x560.png` | 1400 × 560 |

Chrome accepts up to five screenshots. Both promotional tiles are optional. See the [store listing guide](https://developer.chrome.com/docs/webstore/cws-dashboard-listing) and [image specifications](https://developer.chrome.com/docs/webstore/images).
