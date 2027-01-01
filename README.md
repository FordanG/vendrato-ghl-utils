# GHL Utils by Vendrato

A free, open-source Chrome extension for people who build and maintain GoHighLevel accounts. Find a workflow, inspect a contact and open its audit history from the keyboard. No signup, activation or paywall.

[Download the extension](https://github.com/vendratolab/vendrato-ghl-utils/releases/latest) · [Installation guide](https://ghlutils.com/install) · [Command reference](https://ghlutils.com/guide) · [Privacy](https://ghlutils.com/privacy)

![GHL Utils workflow search with synthetic data](docs/command-search.png)

## Install

Download the versioned ZIP from Releases and extract it to a permanent folder. On desktop Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and select the folder containing `manifest.json`. Refresh your HighLevel tabs. Manual installations need manual updates. Replace files in the same directory and select **Reload**.

## Try it

Press `/` outside an editor in a HighLevel location. The slash is already filled in. Use the arrows to choose a result, Tab to complete a command, Enter to open it and Escape to close. Ctrl or Command with Enter opens a new tab.

| Type | Action |
| --- | --- |
| `/w welcome` | Find workflows with “welcome” in the name |
| `/c alex` | Look up a contact |
| `/a` | Open the active contact’s audit log |
| `/a alex` | Find a contact to review their audit log |
| `/f ID`, `/s ID`, `/p ID` | Open a form, survey, or funnel by ID |
| `/builder` | Open the page builder where supported |
| `/workflows`, `/dashboard`, `/settings` | Jump to the corresponding section |

Open a workflow, click the extension icon and select **Save this page**. Save it as `onboard`. Type `/onboard` in that location to return to the workflow. The same shortcut can refer to a different workflow in each location. Shortcuts stay in this browser profile.

In the in-page palette, type `/c #ABC123` to open a short ID or `/w "NewClientWelcome"` to search for a long name. Repeated names are marked **Same name**. Right-click a result or press **Shift+F10** to copy a link or ID, or switch between a contact and its audit log.

In the toolbar popup, use double quotes around names to start a search in the current HighLevel tab. Single words without quotes still work as IDs. The popup also accepts supported links. Ctrl+Shift+K (Mac Command+Shift+K) opens the palette. Alt+Shift+E (Mac Option+Shift+B) checks for a page builder, including on custom HTTPS pages.

## White-label domains

If your agency uses HighLevel on its own domain, open that site, click the extension icon and choose **Turn on**. Chrome asks for access to that one domain. The palette, inspector and workflow tools then work there, and links stay on your domain. Open **Settings** in the popup to turn a domain off again.

## Permissions and limitations

The automatic tools run on HighLevel pages and on white-label domains you turn on. Opening the popup on another HTTPS page checks it for the HighLevel app and builder IDs. Nothing else runs there. Search and edits use the current HighLevel session or a configured Private Integration Token. Review bulk changes carefully. They update records. Chrome may sync preferences, the last location ID and its domain. Local extension storage holds any API keys you supply and is not an encrypted vault.

Optional OpenAI analysis is disabled by default. Enabling and running it can send workflow JSON to OpenAI and incur usage charges. Only enable it if you have permission to share the workflow contents. CSV exports may contain sensitive data.

HighLevel can change internal routes and screen layouts. The browser tests use synthetic pages and mocked responses. Live account behavior can differ.

## Development

Use Node 22+ and Python 3. The extension and ZIP builder have no external runtime dependencies.

```sh
node --test tests/*.test.cjs
node build-system/build.js
GHL_TEST_DIR=build-system/dist node --test tests/*.test.cjs
```

Load `build-system/dist` as an unpacked extension to test the packaged files. For the optional isolated browser test, install Playwright locally, run `npx playwright install chromium`, and run `node tests/browser.cjs`, `node tests/browser-editing.cjs` and `node tests/browser-domains.cjs`. They intercept HighLevel requests and use only sample records.

## Website

The static site source lives in [website/](website/README.md). Run `npm --prefix website test` to build the ZIP, render the site and check its links and metadata. Publishing is separate from merging source changes.

## Contribute

Issues and pull requests are welcome. Include browser and extension versions, steps to reproduce and a minimal synthetic example. Keep keys, personal records and real account identifiers out of public issues. Report sensitive problems through [support](https://ghlutils.com/support).

Created by [Vendrato](https://vendrato.com/). Inspired by the keyboard-driven workflow of [SN Utils](https://snutils.com/). Independent project with no HighLevel affiliation or endorsement. [MIT license](LICENSE). The Vendrato name and brand marks identify the original publisher. The license does not grant trademark rights.
