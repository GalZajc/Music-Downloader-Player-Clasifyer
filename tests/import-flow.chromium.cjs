const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { replacePlaylistFiles } = require('../playlistTransaction');

test('Public-only import asks before any request; Replace needs no duplicate confirmation and keeps a backup', async t => {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
    t.after(() => browser.close());
    const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'playlist-browser-'));
    t.after(() => fs.rm(fixture, { recursive: true, force: true }));
    const playlistDir = path.join(fixture, 'seznami predvajanja');
    await fs.mkdir(playlistDir);
    const oldFiles = {
        'playlists.csv': 'Playlist Id,Playlist Title\r\nOLD,Older backup\r\n',
        'playlist-Older backup.csv': 'Video Id,Playlist Video Creation Timestamp\r\nOLDaudio001,\r\n'
    };
    for (const [name, content] of Object.entries(oldFiles)) await fs.writeFile(path.join(playlistDir, name), content);

    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1200, height: 800 } });
    const errors = [];
    let replacements = 0;
    page.setDefaultTimeout(7500);
    page.on('pageerror', e => errors.push(e.message));
    await page.exposeFunction('fixtureRead', async file => fs.readFile(file === 'classification_config.json'
        ? path.resolve(__dirname, '../classification_config.json') : file, 'utf8').catch(() => null));
    await page.exposeFunction('fixtureList', async dir => fs.readdir(dir).catch(() => []));
    await page.exposeFunction('fixtureMkdir', async dir => { await fs.mkdir(dir, { recursive: true }); return true; });
    await page.exposeFunction('fixtureWrite', async (file, value) => { await fs.writeFile(file, value); return true; });
    await page.exposeFunction('fixtureReplace', files => {
        replacements++;
        return { success: true, ...replacePlaylistFiles(playlistDir, files) };
    });
    const settings = { yt_api_key: 'fixture-only', yt_channel: '@test' };
    await fs.mkdir(path.join(fixture, 'YouTube_Backup_Data'));
    await fs.writeFile(path.join(fixture, 'YouTube_Backup_Data', 'settings.json'), JSON.stringify(settings));
    await page.addInitScript(({ fixture }) => {
        const mk = (id, title) => ({ id, title, videoIds: ['FIXTURE0100'], addedAt: [''] });

        window.electronAPI = {
            loadConfig: async () => ({ musicDirectory: fixture + '/Audio', songDurations: { 'Existing.mp3': 1 }, songPeaks: { 'Existing.mp3': .4 } }),
            getAppPath: async () => fixture,
            onSearchRequest() {},
            fitWindowWidth: async () => {},
            setWindowColor() {},
            onMaximized() {},
            notifySearch() {},
            readFile: file => window.fixtureRead(file),
            readDir: dir => dir.endsWith('/Audio') ? Promise.resolve(['Existing.mp3']) : window.fixtureList(dir),
            readDirRecursive: async () => [],
            ensureDir: dir => window.fixtureMkdir(dir),
            writeFile: (file, data) => window.fixtureWrite(file, data),
            saveConfig: async () => true,
            getFileUrl: async () => null,
            readPlaylistData: async () => null,
            replacePlaylistFiles: files => window.fixtureReplace(files),
            isYtPlaylistSignedIn: async () => false,
            onYtApiProgress: () => () => {},
            fetchYtPlaylists: async () => {
                window.fixtureApiCalls = (window.fixtureApiCalls ?? 0) + 1;
                return { success: true, playlists: [mk('PUBLIC', 'Public only')] };
            }
        };
    }, { fixture });
    await page.goto(pathToFileURL(path.resolve(__dirname, '../index.html')).href);
    await page.click('#downloadMusicBtn');
    await page.waitForFunction(() => document.getElementById('backupStatus').textContent.startsWith('Loaded '));

    const dialog = page.locator('#appMessageDialog');
    const status = page.locator('#backupStatus');
    await page.click('#generateLinksOnlyBtn');
    await dialog.waitFor();
    assert.match(await page.locator('#appMessageDialogText').textContent(), /only public/);
    assert.equal(await page.evaluate(() => window.fixtureApiCalls ?? 0), 0);
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(replacements, 0);

    await page.click('#generateLinksOnlyBtn');
    await dialog.waitFor();
    assert.equal(await page.evaluate(() => window.fixtureApiCalls ?? 0), 0);
    await page.locator('#appMessageDialogAlternate').click();
    const key = await page.locator('#importModeChangeKeyBtn').boundingBox();
    const google = await page.locator('#googlePlaylistImportBtn').boundingBox();
    assert.ok(google.x > key.x, 'Sign in with Google is to the right of Change API key');
    await page.click('#importModeReplaceBtn');
    assert.equal(await dialog.isVisible(), false);
    await page.waitForFunction(() => document.getElementById('backupStatus').textContent.includes('Previous playlists backed up to:'));
    assert.equal(replacements, 1);
    assert.match(await status.textContent(), /Loaded 1 playlists/);
    assert.match(await page.locator('#backupPlaylistList').textContent(), /Public only/);
    const stage = (await fs.readdir(fixture)).find(dir => dir.startsWith('.playlist-replace-'));
    for (const [name, content] of Object.entries(oldFiles)) {
        assert.equal(await fs.readFile(path.join(fixture, stage, 'previous', name), 'utf8'), content);
    }
    assert.deepEqual(errors, []);
});
