// Run with Playwright available: CHROMIUM_PATH=/usr/bin/chromium node --test tests/dialogs.chromium.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

test('dark centered app dialogs replace native alerts and queue safely', async () => {
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        args: ['--no-sandbox']
    });
    try {
        const page = await browser.newPage({ locale: 'en-US', viewport: { width: 900, height: 600 } });
        const errors = [];
        const nativeDialogs = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('dialog', async dialog => {
            nativeDialogs.push(dialog.message());
            await dialog.dismiss();
        });
        await page.addInitScript(() => {
            // No filesystem or device access; the empty library opens initial Setup.
            window.electronAPI = new Proxy({
                getAppPath: async () => '/fixture',
                readDir: async () => [],
                readFile: async () => null,
                getPaths: async () => ({})
            }, { get: (target, key) => target[key] ?? (() => Promise.resolve(null)) });
        });
        await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
        const dialog = page.locator('#appMessageDialog');
        const text = page.locator('#appMessageDialogText');
        const start = page.locator('#setupStartBtn');
        await start.click();
        await dialog.waitFor({ state: 'visible' });
        assert.match(await text.textContent(), /Please click "Browse"/);

        const appearance = await dialog.evaluate(el => {
            const rect = el.getBoundingClientRect();
            const style = getComputedStyle(el);
            return {
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
                width: window.innerWidth,
                height: window.innerHeight,
                fill: style.backgroundColor,
                modal: el.matches(':modal'),
                focus: document.activeElement.id
            };
        });
        assert.ok(Math.abs(appearance.x - appearance.width / 2) <= 1);
        assert.ok(Math.abs(appearance.y - appearance.height / 2) <= 1);
        assert.equal(appearance.fill, 'rgb(43, 43, 43)');
        assert.equal(appearance.modal, true);
        assert.equal(appearance.focus, 'appMessageDialogConfirm');
        await page.keyboard.press('Enter');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => document.activeElement.id), 'setupStartBtn');

        await page.evaluate(() => {
            window.results = [];
            window.appDialogs.confirm('<strong>One</strong>', {
                title: 'Replace playlists?',
                confirmLabel: 'Replace'
            }).then(result => window.results.push(result));
            window.appDialogs.confirm('Two').then(result => window.results.push(result));
            window.appDialogs.alert('Three').then(() => window.results.push('alert'));
        });
        await page.waitForFunction(() => document.querySelector('#appMessageDialogText').textContent === '<strong>One</strong>');
        assert.equal(await text.textContent(), '<strong>One</strong>');
        assert.equal(await text.locator('strong').count(), 0);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'appMessageDialogCancel');
        assert.equal(await page.locator('#appMessageDialogTitle').textContent(), 'Replace playlists?');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('#appMessageDialogText').textContent === 'Two');
        await page.locator('#appMessageDialogConfirm').click();
        await page.waitForFunction(() => document.querySelector('#appMessageDialogText').textContent === 'Three');
        assert.equal(await page.locator('#appMessageDialogCancel').isVisible(), false);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => window.results.length === 3);
        assert.deepEqual(await page.evaluate(() => window.results), [false, true, 'alert']);

        await page.evaluate(() => {
            window.appDialogs.confirm('Escape cancels').then(result => window.results.push(result));
        });
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.results.length === 4);
        assert.deepEqual(await page.evaluate(() => window.results), [false, true, 'alert', false]);
        assert.deepEqual(nativeDialogs, []);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
});
