import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const temporary = mkdtempSync(join(tmpdir(), 'seo-sensei-popup-timing-'));
const profile = join(temporary, 'profile');
const source = resolve(root, 'frontend');
const setup = resolve(root, 'tests/integration/prepare_extension_runtime.mjs');
const sampleCount = 21;
const popupFiles = ['popup.html', 'popup.css', 'api-client.js', 'popup.js'];
const packagedBytes = popupFiles.reduce((total, file) => total + statSync(join(source, file)).size, 0);
let context;
try {
  const { extensionDirectory, extensionId } = JSON.parse(
    execFileSync(process.execPath, [setup, source, join(temporary, 'unpacked')], { encoding: 'utf8' }),
  );
  mkdirSync(join(profile, 'Default'), { recursive: true });
  writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
    extensions: { pinned_extensions: [extensionId] },
  }));
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: false,
    args: [
      '--disable-extensions-except=' + extensionDirectory,
      '--load-extension=' + extensionDirectory,
    ],
  });
  const browser = context.browser();
  const session = await browser.newBrowserCDPSession();
  const { product } = await session.send('Browser.getVersion');
  const page = context.pages()[0];
  const origin = 'chrome-extension://' + extensionId;
  await page.goto(origin + '/options.html');
  await page.locator('#settingsForm[data-settings-ready=true]').waitFor();
  await page.evaluate(() => globalThis.SeoSenseiApi.saveConfig('http://127.0.0.1:1', 'disposable'));
  await page.bringToFront();
  const samples = [];
  for (let index = 0; index < sampleCount; index += 1) {
    samples.push(await page.evaluate(async () => {
      const { chrome } = globalThis;
      const { id: windowId } = await chrome.windows.getCurrent();
      await chrome.windows.update(windowId, { focused: true });
      const started = performance.now();
      await chrome.action.openPopup({ windowId });
      const popup = chrome.extension.getViews({ type: 'popup' })[0];
      if (!popup || popup.location.pathname !== '/popup.html') throw new Error('Native action view unavailable');
      const document = popup.document;
      const deadline = performance.now() + 5000;
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      while (document.readyState !== 'complete' || document.querySelector('#analyzeBtn')?.disabled !== false) {
        if (performance.now() >= deadline) throw new Error('Popup startup timed out');
        await wait(2);
      }
      const readyAt = performance.now();
      if (document.querySelector('#results').hidden !== true) throw new Error('Unexpected pre-audit result');
      while (!popup.performance.getEntriesByName('first-contentful-paint').length) {
        if (performance.now() >= deadline) throw new Error('Popup did not paint');
        await wait(2);
      }
      const paint = popup.performance.getEntriesByName('first-contentful-paint')[0];
      if (document.styleSheets.length !== 1 || document.styleSheets[0].cssRules.length === 0) {
        throw new Error('Popup stylesheet did not load');
      }
      const result = {
        actionCallToReadyMs: Math.round((readyAt - started) * 100) / 100,
        popupNavigationToPaintMs: Math.round(paint.startTime * 100) / 100,
      };
      popup.close();
      while (chrome.extension.getViews({ type: 'popup' }).length !== 0) {
        if (performance.now() >= deadline) throw new Error('Popup did not close');
        await wait(2);
      }
      return result;
    }));
  }
  console.log(JSON.stringify({
    browser: product, popupFiles, packagedBytes, firstOpen: samples[0], reopens: samples.slice(1),
  }, null, 2));
} finally {
  await context?.close();
  rmSync(temporary, { recursive: true, force: true });
}
