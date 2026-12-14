# Chrome extension

Click the icon on any public page to see its most important SEO problems, why they matter and how to fix them. The full report and whole-website check open in the SEO Sensei app.

## Install

1. Open `chrome://extensions` in Chrome, Edge or another Chromium browser, version 111 or later.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the `frontend/` folder.
4. Pin SEO Sensei, open a page and click the icon, or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>.

There is nothing to configure for local use: the two app buttons open `http://localhost:5173`, where `npm run studio` runs. If your app is elsewhere, open **Settings** in the popup and enter its address. It must use HTTPS unless it is on your own computer.

## What it does

- **Problems** lists what to fix on this page, most important first. Reload and check again after a change and it shows what was fixed.
- **Previews** shows roughly how the page looks as a search result and when shared.
- **Contents** lists headings, links and images, and can outline the faulty ones on the page.
- **Open full report** opens the page's saved report if the app has one. Otherwise it fills in the address for you to start the check.
- **Check whole website** does the same for the site.

It also asks the website for the same page once more without your cookies. That shows what a signed-out search engine receives, such as an error, a redirect or a page that stays empty until scripts run.

## Privacy and permissions

| Permission | Why |
| --- | --- |
| `activeTab`, `scripting` | Read the open page, only after you click the icon on it |
| `storage` | Remember the app's address, and this session's last result for each page |

There is no host permission, background script or content script, so Chrome shows no "read your data on all websites" warning. The popup never calls the SEO Sensei API and holds no token. Version 1 stored an API token; version 2 erases it.

Nothing about a page reaches SEO Sensei until you press one of the two app buttons, and then only its address. Those buttons are unavailable for private and local addresses, because the server refuses to fetch them.

## Limits

- Chrome does not let extensions read its own pages, the Chrome Web Store or some PDF viewers. The popup says so.
- The popup checks the live page, after scripts. The full report reads the HTML the server sends. They can differ, and the popup points out the important differences.
- Titles, thresholds and wording are copied from the server in `frontend/rules.js`. `tests/test_extension_static.py` fails if they drift.

## Checks

```bash
python -m pytest tests/test_extension_static.py
cd web && npm run test:extension
```

The second command installs the folder in a temporary Chromium profile and clicks the toolbar icon through the DevTools protocol, with a local test site and a stand-in for the app.
