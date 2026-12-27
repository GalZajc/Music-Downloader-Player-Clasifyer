// Runs the real app on a small generated library. Needs Playwright and FFmpeg:
// node --test tests/search-window.electron.cjs
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { _electron } = require('playwright');

const APP = path.resolve(__dirname, '..');
const APP_FILES = ['main.js', 'preload.js', 'app.js', 'appDialogs.js', 'songUtils.js', 'ytBackup.js', 'takeoutManager.js', 'youtubeOAuth.js',
    'playlistTransaction.js', 'searchWindow.js', 'songTable.js', 'thumbnails.js', 'audioChannels.js', 'searchPreload.js', 'search.js', 'index.html',
    'search.html', 'styles.css', 'search.css', 'classification_config.json', 'placeholder.png', 'package.json'];
const SONGS = [ // title, id, FFmpeg source
    ['Avril _ Runaway (Live)', 'AAAAAAAAAAA', 'sine=f=440:d=6'],
    ['Runaway (Studio)', 'BBBBBBBBBBB', 'aevalsrc=sin(2*PI*440*t)|sin(2*PI*660*t):d=6'],
    ['Žalostna pesem', 'CCCCCCCCCCC', 'sine=f=220:d=6']
];

// Keeps the test silent and in the background: no focus is taken and no yt-dlp update starts.
const LAUNCHER = `
const electron = require('electron');
const Module = require('module');
electron.app.commandLine.appendSwitch('mute-audio');
// Electron recognises its windows by this class name.
const QuietWindow = class BrowserWindow extends electron.BrowserWindow {
    constructor(options) {
        super({ ...options, show: false, webPreferences: { ...options.webPreferences, backgroundThrottling: false } });
        this.webContents.setAudioMuted(true);
        this.showInactive();
    }
    show() { this.showInactive(); }
    focus() {}
};
const quiet = new Proxy(electron, { get: (target, key) => key === 'BrowserWindow' ? QuietWindow : target[key] });
const load = Module._load;
Module._load = function (name, ...rest) { return name === 'electron' ? quiet : load.call(this, name, ...rest); };
require('./main.js');
`;

function createFixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'search-window-'));
    const app = path.join(root, 'app');
    const audio = path.join(root, 'Music', 'Backup', 'Audio');
    const stats = path.join(root, 'Music', 'Song Stats');
    const thumbs = path.join(root, 'Music', 'Backup', 'Thumbnails');
    const csv = path.join(app, 'Song Classifications', 'songs.csv');
    for (const dir of [audio, stats, thumbs, path.dirname(csv), path.join(app, 'YouTube_Backup_Data')]) fs.mkdirSync(dir, { recursive: true });
    for (const file of APP_FILES) fs.copyFileSync(path.join(APP, file), path.join(app, file));
    fs.writeFileSync(path.join(app, 'launcher.js'), LAUNCHER);
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'search-window-test', main: 'launcher.js' }));
    for (const [title, id, source] of SONGS) {
        execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', source, '-ac', '2', path.join(audio, `${title}-(${id}).mp3`)]);
    }
    fs.copyFileSync(path.join(APP, 'placeholder.png'), path.join(thumbs, 'Runaway (Studio)-(BBBBBBBBBBB).png'));
    fs.writeFileSync(csv, 'video_id,Category,Tier,Happyness,Version\nAAAAAAAAAAA,"Rock","S"," 0","Live - Good"\nBBBBBBBBBBB,"Rock","A","+1","Studio - Good"\n');
    fs.writeFileSync(path.join(stats, 'song_classifications_enriched.csv'),
        'video_id,Name,Artist,Original_Artist,Kind,Date,Original_Date,Published,Review,Check\r\n'
        + 'AAAAAAAAAAA,Runaway,Avril,Avril,original,,2002,2010-01-01,uncertain,\r\nBBBBBBBBBBB,Runaway,Avril,Avril,original,2002,2002,2010-01-01,supported,\r\n');
    fs.writeFileSync(path.join(app, 'YouTube_Backup_Data', 'playlist_data.json'), JSON.stringify({ P1: { title: 'Poletje', video_ids: ['BBBBBBBBBBB'] } }));
    fs.writeFileSync(path.join(app, 'Config.json'), JSON.stringify({ musicDirectory: audio.replace(/\\/g, '/'), lastCSVFile: csv }));
    return { root, app, stats, thumbs, csv };
}

test('Ctrl+F searches, edits, saves and controls the shared player', { timeout: 58000 }, async t => {
    const { root, app, stats, thumbs, csv } = createFixture(t);
    const ffmpegDir = path.dirname(execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0]);
    const electron = await _electron.launch({
        executablePath: require(path.join(APP, 'node_modules', 'electron')),
        args: ['.', `--user-data-dir=${path.join(root, 'profile')}`],
        cwd: app,
        env: { ...process.env, PATH: ffmpegDir, Path: ffmpegDir }
    });
    const child = electron.process();
    t.after(async () => {
        if (child.exitCode === null) {
            const exited = new Promise(done => child.once('exit', done));
            if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
            else child.kill('SIGKILL');
            await exited;
        }
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });
    electron.context().setDefaultTimeout(8000);

    const errors = [];
    const main = await electron.firstWindow();
    main.on('pageerror', error => errors.push(error.message));
    // The search window covers the main one, which then draws too rarely for Playwright's own way of waiting.
    const mainReaches = condition => main.waitForFunction(condition, null, { polling: 50 });
    await main.locator('#startupScanModal').waitFor({ state: 'hidden' });
    await main.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));

    // Playwright's keys skip Electron's own input events, so the shortcut is sent by Electron.
    const pressFind = () => electron.evaluate(({ BrowserWindow }) => {
        const window = BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('index.html'));
        window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] });
        window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] });
    });
    const openSearch = async () => {
        const [page] = await Promise.all([electron.waitForEvent('window', { timeout: 8000 }), pressFind()]);
        page.on('pageerror', error => errors.push(error.message));
        await page.locator('.song-row').first().waitFor();
        return page;
    };
    let page = await openSearch();
    const row = title => page.locator('.song-row', { hasText: title });
    const cell = async (title, label) => {
        const labels = await page.locator('#songTableHead .cell').allTextContents();
        const index = labels.findIndex(text => text.replace(/ [▴▾]$/, '') === label);
        assert.ok(index >= 0, `column ${label}`);
        await page.locator('#songTableHead .cell').nth(index).scrollIntoViewIfNeeded(); // columns out of view are not drawn
        return row(title).locator('.cell').nth(index);
    };
    const text = async (title, label) => (await cell(title, label)).textContent();
    const isPaused = () => main.evaluate(() => document.getElementById('audioPlayer').paused);

    const search = async query => {
        await page.locator('#songSearch').fill(query);
        await page.locator('#songTable[aria-busy="false"]').waitFor();
    };

    // Search and the contents of a row
    await search('avril ? run');
    assert.equal(await page.locator('.song-row').count(), 1);
    await search('runaway');
    assert.deepEqual(await page.locator('.song-row .title').allTextContents(), ['Avril _ Runaway (Live)', 'Runaway (Studio)']);
    assert.equal(await text('Studio', 'Tier'), 'A');
    assert.equal(await text('Studio', 'Playlists'), 'Poletje');
    assert.equal(await text('Live', 'Playlists'), '');
    assert.equal(await text('Studio', 'Duration'), '0:06');
    assert.match(await text('Studio', 'Max volume'), /^-?\d+\.\d dB$/);
    await page.waitForFunction(() => [...document.querySelectorAll('.song-row')].every(item => /Stereo|Mono/.test(item.textContent)));
    assert.equal(await text('Live', 'Stereo/Mono'), 'Mono');
    assert.equal(await text('Studio', 'Stereo/Mono'), 'Stereo');

    // The search field, the table and the timeline share both edges; the timeline follows the table
    const edges = await page.evaluate(() => Object.fromEntries(['songSearch', 'saveBtn', 'songTable', 'currentTime', 'duration']
        .map(id => [id, document.getElementById(id).getBoundingClientRect().toJSON()])));
    assert.equal(edges.songSearch.left, edges.songTable.left);
    assert.equal(edges.currentTime.left, edges.songTable.left);
    assert.equal(edges.saveBtn.right, edges.songTable.right);
    assert.equal(edges.duration.right, edges.songTable.right);
    assert.deepEqual([edges.saveBtn.top, edges.saveBtn.bottom], [edges.songSearch.top, edges.songSearch.bottom]);
    assert.ok(edges.currentTime.top - edges.songTable.bottom < 8);
    assert.ok(edges.songTable.height < 130);

    // Locked cells stay locked, dropdowns take listed and custom values
    await (await cell('Studio', 'Duration')).click();
    await (await cell('Studio', 'Published')).click();
    assert.equal(await page.locator('.cell input, #choiceMenu:not([hidden])').count(), 0);
    await (await cell('Live', 'Version')).click();
    await page.locator('.choice', { hasText: 'Duplicate' }).click();
    await (await cell('Live', 'Category')).click();
    await page.locator('#choiceCustom').fill('Punk, čisto "moj"');
    await page.locator('#choiceCustom').press('Enter');
    await (await cell('Studio', 'Artist')).click();
    await page.locator('.cell input').fill('Avril Š');
    await (await cell('Live', 'Version date')).click(); // leaving the field keeps it, and this click opens the next one
    await page.locator('.cell input').fill('2003-13');
    await page.locator('.cell input').press('Enter');
    assert.equal(await page.locator('.cell input.invalid').count(), 1);
    await page.locator('.cell input').fill('2003-07');
    await page.locator('.cell input').press('Enter');
    assert.equal(await page.locator('#saveBtn').textContent(), 'Save (4)');
    assert.equal(await page.locator('.cell.changed').count(), 4);

    // Saving reaches the classification CSV, the main window and Song Stats
    await page.locator('#saveBtn').click();
    await page.waitForFunction(() => document.getElementById('searchStatus').textContent === 'Saved');
    assert.equal(fs.readFileSync(csv, 'utf8'), 'video_id,Category,Tier,Happyness,Version\n'
        + 'AAAAAAAAAAA,"Punk, čisto ""moj""","S"," 0","Duplicate"\nBBBBBBBBBBB,"Rock","A","+1","Studio - Good"\n');
    const saved = fs.readFileSync(path.join(stats, 'song_classifications_enriched.csv'), 'utf8').split('\r\n');
    assert.match(saved[1], /^AAAAAAAAAAA,Runaway,Avril,Avril,original,2003-07,2002,2010-01-01,corrected,/);
    assert.match(saved[2], /^BBBBBBBBBBB,Runaway,Avril Š,/);
    assert.equal(fs.readFileSync(path.join(app, 'Song Stats', 'song_classifications_enriched.csv'), 'utf8'), saved.join('\r\n'));
    assert.equal(await page.locator('.cell.changed').count(), 0);
    assert.equal(await page.locator('#saveBtn').isDisabled(), true);

    // One player: thumbnail, space, arrows and the timeline act on the main window
    await row('Live').locator('.thumb').click();
    await mainReaches(() => document.getElementById('Category_other_input').value === 'Punk, čisto "moj"');
    await row('Studio').locator('.thumb').click();
    await page.locator('.song-row.playing', { hasText: 'Studio' }).waitFor();
    assert.match(await main.locator('#songInfoLeft').textContent(), /Runaway \(Studio\)/);
    await page.waitForFunction(() => document.getElementById('timeline').value > 0);
    await page.keyboard.press('Space');
    await mainReaches(() => document.getElementById('audioPlayer').paused);
    await main.evaluate(() => { document.getElementById('audioPlayer').currentTime = 0; });
    await page.keyboard.press('ArrowRight');
    await mainReaches(() => document.getElementById('audioPlayer').currentTime === 5);
    await page.waitForFunction(() => document.getElementById('currentTime').textContent === '0:05');
    await page.keyboard.press('ArrowLeft');
    await mainReaches(() => document.getElementById('audioPlayer').currentTime === 0);
    const bar = await page.locator('#timeline').boundingBox();
    await page.mouse.click(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await mainReaches(() => Math.abs(document.getElementById('audioPlayer').currentTime - 3) < 0.3);
    assert.ok(Math.abs(await main.evaluate(() => document.getElementById('timeline').value) - 50) < 5);
    await page.locator('#songSearch').click();
    await page.keyboard.press('Space');
    assert.equal(await isPaused(), true);
    await search('');

    // A new thumbnail from the clipboard, from a drop and from a file; the old ones stay as backups
    await main.locator('#createPermutationBtn').click(); // fills the sidebar of the main window
    await main.locator('#createPermutationSubmitBtn').click();
    await mainReaches(() => document.querySelectorAll('#thumbnailSidebar img').length === 3);
    if (!/Studio/.test(await main.locator('#songInfoLeft').textContent())) await row('Studio').locator('.thumb').click(); // the order is random
    await page.locator('#songTable.sounding .song-row.playing', { hasText: 'Studio' }).waitFor();
    await main.evaluate(() => document.getElementById('audioPlayer').pause());
    await page.locator('#songTable:not(.sounding)').waitFor();
    const picture = path.join(root, 'picture.jpg');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=1600x900', '-frames:v', '1', picture]);
    const openDialog = async title => {
        await row(title).locator('.thumb').hover();
        await row(title).locator('.thumb-edit').click();
        await page.locator('#thumbnailDialog[open]').waitFor();
    };
    const dialogClosed = () => page.locator('#thumbnailDialog').waitFor({ state: 'hidden' });
    const width = title => row(title).locator('img').evaluate(async image => { await image.decode(); return image.naturalWidth; });
    const studio = 'Runaway (Studio)-(BBBBBBBBBBB)';
    // Made-up events: the real clipboard belongs to whoever is using the computer
    const send = (kind, type, content) => page.evaluate(([event, mime, data]) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([Uint8Array.from(atob(data), char => char.charCodeAt(0))], 'picture', { type: mime }));
        const options = { bubbles: true, cancelable: true };
        document.activeElement.dispatchEvent(event === 'paste'
            ? new ClipboardEvent('paste', { ...options, clipboardData: transfer })
            : new DragEvent('drop', { ...options, dataTransfer: transfer }));
    }, [kind, type, content.toString('base64')]);
    await openDialog('Studio');
    await send('paste', 'image/jpeg', fs.readFileSync(picture));
    await dialogClosed();
    assert.equal(await width('Studio'), 1280);
    assert.deepEqual(fs.readdirSync(thumbs), [`${studio} (backup).png`, `${studio}.png`]);
    assert.ok(fs.readFileSync(path.join(thumbs, `${studio} (backup).png`)).equals(fs.readFileSync(path.join(APP, 'placeholder.png'))));
    await openDialog('Žalostna');
    await send('drop', 'text/plain', Buffer.from('text'));
    await page.locator('#thumbnailDrop.error').waitFor();
    await send('drop', 'image/jpeg', fs.readFileSync(picture));
    await dialogClosed();
    assert.equal(await width('Žalostna'), 1280);
    await openDialog('Studio');
    await page.locator('#thumbnailFile').setInputFiles(picture);
    await dialogClosed();
    assert.deepEqual(fs.readdirSync(thumbs).sort(), [`${studio} (backup 2).png`, `${studio} (backup).png`, `${studio}.png`, 'Žalostna pesem-(CCCCCCCCCCC).png']);
    await mainReaches(() => [...document.querySelectorAll('#thumbnailSidebar img')].filter(image => image.src.includes('?v=')).length === 2);
    assert.equal(await isPaused(), true);

    // A song classified in the main window appears here
    assert.equal(await page.locator('.song-row').count(), 3);
    await main.evaluate(() => document.activeElement?.blur());
    for (const [column, value] of [['Category', 'Jazz'], ['Tier', 'S++'], ['Happyness', '+2'], ['Version', 'Live - Bad']]) {
        await main.locator(`input[name="${column}"][value="${value}"]`).click();
    }
    await main.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.song-row')]
        .some(item => item.textContent.includes('Runaway (Studio)') && item.textContent.includes('Jazz')));

    // Unsaved changes hold both windows until there is an answer
    await (await cell('Žalostna', 'Tier')).click();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await text('Žalostna', 'Tier'), 'S++');
    const closeMain = () => electron.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('index.html')).close();
    });
    await closeMain();
    await page.locator('#appMessageDialog[open]').waitFor();
    await page.locator('#appMessageDialogCancel').click();
    assert.equal(electron.windows().length, 2);
    await Promise.all([
        page.waitForEvent('close'),
        electron.evaluate(({ BrowserWindow }) => {
            BrowserWindow.getAllWindows().find(item => item.webContents.getURL().endsWith('search.html')).close();
        }),
        page.locator('#appMessageDialogAlternate').click()
    ]);
    assert.equal(main.isClosed(), false);
    const windowCount = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    while (await windowCount() > 1) await new Promise(done => setTimeout(done, 50));

    // Reopened: the discarded change is gone; closing the main window with "Save" stores the new one
    page = await openSearch();
    assert.equal(await text('Žalostna', 'Tier'), '');
    assert.equal(await text('Live', 'Version date'), '2003-07');
    await (await cell('Žalostna', 'Tier')).click();
    await page.locator('.choice', { hasText: /^F$/ }).click();
    const closed = electron.waitForEvent('close');
    await closeMain();
    await page.locator('#appMessageDialogConfirm').click();
    await closed;
    assert.match(fs.readFileSync(csv, 'utf8'), /\nCCCCCCCCCCC,"","F","",""\n/);
    assert.deepEqual(errors, []);
});
