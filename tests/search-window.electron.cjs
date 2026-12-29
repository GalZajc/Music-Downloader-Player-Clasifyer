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
    'playlistTransaction.js', 'searchWindow.js', 'songTable.js', 'videoDetails.js', 'thumbnails.js', 'audioChannels.js', 'searchPreload.js', 'search.js', 'i18n.js', 'shortcuts.js', 'settingsDialog.js', 'miniPlayer.js', 'windowModes.js', 'barWindows.js', 'scriptEditor.js', 'smartPermutation.js', 'itemMenu.js', 'sortings.js', 'sortingFiles.js', 'configPicker.js', 'songFacts.js', 'aiPrograms.js', 'index.html',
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
        if (options.show !== false) this.showInactive();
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
    fs.cpSync(path.join(APP, 'assets'), path.join(app, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(app, 'launcher.js'), LAUNCHER);
    fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'search-window-test', main: 'launcher.js' }));
    for (const [title, id, source] of SONGS) {
        execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', source, '-ac', '2', path.join(audio, `${title}-(${id}).mp3`)]);
    }
    fs.copyFileSync(path.join(APP, 'placeholder.png'), path.join(thumbs, 'Runaway (Studio)-(BBBBBBBBBBB).png'));
    fs.writeFileSync(csv, 'video_id,Category,Tier,Happyness,Version\nAAAAAAAAAAA,"Rock","S"," 0","Live - Good"\nBBBBBBBBBBB,"Rock","A","+1","Studio - Good"\n');
    fs.writeFileSync(path.join(stats, 'song_classifications_enriched.csv'),
        'video_id,Name,Artist,Original_Artist,Kind,Date,Original_Date,Published,Review,Check,Channel\r\n'
        + 'AAAAAAAAAAA,Runaway,Avril,Avril,original,,2002,2010-01-01,uncertain,,Avril TV\r\nBBBBBBBBBBB,Runaway,Avril,Avril,original,2002,2002,2010-01-01,supported,,Avril TV\r\n');
    fs.writeFileSync(path.join(app, 'YouTube_Backup_Data', 'playlist_data.json'), JSON.stringify({ P1: { title: 'Poletje', video_ids: ['BBBBBBBBBBB'] } }));
    fs.writeFileSync(path.join(app, 'Config.json'), JSON.stringify({ musicDirectory: audio.replace(/\\/g, '/'), lastCSVFile: csv, language: 'en' }));
    return { root, app, stats, thumbs, csv };
}

async function launch(t, { root, app, programs }) {
    const ffmpegDir = path.dirname(execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0]);
    const searchPath = [programs, ffmpegDir].filter(Boolean).join(path.delimiter);
    const electron = await _electron.launch({
        executablePath: require(path.join(APP, 'node_modules', 'electron')),
        args: ['.', `--user-data-dir=${path.join(root, 'profile')}`],
        cwd: app,
        env: { ...process.env, PATH: searchPath, Path: searchPath }
    });
    const child = electron.process();
    t.after(async () => {
        if (child.exitCode === null) {
            const exited = new Promise(done => child.once('exit', done));
            if (process.platform === 'win32') {
                try {
                    execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
                } catch { /* also reported when one of its helper processes ended by itself meanwhile */ }
            } else child.kill('SIGKILL');
            await exited;
        }
        for (let attempt = 0; ; attempt++) { // Windows lets go of the files of a stopped program with a delay
            try {
                return fs.rmSync(root, { recursive: true, force: true });
            } catch (error) {
                if (attempt === 20) throw error;
                await new Promise(done => setTimeout(done, 300));
            }
        }
    });
    electron.context().setDefaultTimeout(8000);
    return electron;
}

test('Ctrl+F searches, edits, saves and controls the shared player', { timeout: 58000 }, async t => {
    const fixture = createFixture(t);
    const { root, app, stats, thumbs, csv } = fixture;
    const electron = await launch(t, fixture);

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

    // Searching happens in the title bar, which stays free on the right; the timeline follows the table and has its width
    const edges = await page.evaluate(() => Object.fromEntries(['titlebar', 'songSearch', 'searchStatus', 'saveBtn', 'windowButtons', 'songTable', 'currentTime', 'duration']
        .map(id => [id, document.getElementById(id).getBoundingClientRect().toJSON()])));
    assert.deepEqual([edges.titlebar.top, edges.titlebar.left, edges.titlebar.height], [0, 0, 32]);
    assert.equal(edges.windowButtons.right, edges.titlebar.right);
    assert.ok(edges.saveBtn.bottom < 32 && edges.saveBtn.right < 600 && edges.windowButtons.left - edges.saveBtn.right > 300);
    assert.equal(edges.songSearch.left, edges.songTable.left);
    assert.ok(Math.abs(edges.songTable.top - edges.songSearch.bottom - edges.songSearch.top) <= 1);
    const sign = await page.locator('.window-sign').boundingBox(); // at the right end of the field, after the number of songs
    assert.ok(edges.searchStatus.left > edges.songSearch.left && edges.searchStatus.right <= sign.x && sign.x + sign.width < edges.songSearch.right);
    assert.equal(edges.currentTime.left, edges.songTable.left);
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
    assert.equal(await page.locator('#saveBtn').textContent(), 'Save changes (4)');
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
    for (const window of [main, page]) { // the coloured part ends at the dot
        await window.waitForFunction(() => {
            const { value, style } = document.getElementById('timeline');
            return Math.abs(value - 50) < 5 && Math.abs(parseFloat(style.getPropertyValue('--played')) - value) < 0.01;
        });
    }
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
    assert.equal(await page.locator('#appMessageDialogText').textContent(), 'Do you want to save 1 change?');
    await page.locator('#appMessageDialogCancel').click();
    // The window's own button asks too, and counts a value that was only typed
    await (await cell('Žalostna', 'Category')).click();
    await page.locator('#choiceCustom').fill('Polka');
    await page.locator('#closeWindowBtn').click();
    await page.locator('#appMessageDialog[open]').waitFor();
    assert.equal(await page.locator('#appMessageDialogText').textContent(), 'Do you want to save 2 changes?');
    assert.deepEqual(await page.locator('#appMessageDialog .modal-footer button').evaluateAll(items => items.map(item => [item.textContent, getComputedStyle(item).backgroundColor]).slice(0, 2)),
        [['Save changes', 'rgb(76, 175, 80)'], ['Discard', 'rgb(244, 67, 54)']]);
    await page.locator('#appMessageDialog').screenshot(process.env.SHOTS ? { path: path.join(process.env.SHOTS, 'close.png') } : {});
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

test('Main window keeps the keyboard free and describes songs in the sidebar', { timeout: 58000 }, async t => {
    const fixture = createFixture(t);
    const { app } = fixture;
    fs.writeFileSync(path.join(app, 'YouTube_Backup_Data', 'video_info.json'), JSON.stringify({ CCCCCCCCCCC: { channel: 'Žalost TV', published: '2020-02-02' } }));
    const electron = await launch(t, fixture);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });

    // The window is exactly as wide as its columns
    assert.deepEqual(await page.evaluate(() => {
        const area = document.querySelector('.classifications-container .horizontal-scroll');
        const last = document.getElementById('classificationsContent').lastElementChild.getBoundingClientRect();
        return [area.scrollWidth, Math.abs(area.getBoundingClientRect().right - last.right) < 2];
    }), [await page.evaluate(() => document.querySelector('.classifications-container .horizontal-scroll').clientWidth), true]);

    await page.locator('#autoNextCheck').uncheck();
    await page.locator('#createPermutationBtn').click();
    await page.locator('#createPermutationSubmitBtn').click();
    await page.waitForFunction(() => document.querySelectorAll('#thumbnailSidebar img').length === 3);
    const position = async () => Number((await page.locator('#songInfoLeft').textContent()).split('/')[0]);
    const focus = () => page.evaluate(() => document.activeElement.tagName);

    for (const id of ['nextBtn', 'prevBtn', 'playPauseBtn', 'centerSongBtn']) {
        await page.locator(`#${id}`).click();
        await page.waitForFunction(() => document.activeElement === document.body);
    }
    assert.equal(await position(), 1);
    await page.waitForFunction(() => document.getElementById('audioPlayer').paused);

    // Arrows move the song, never the chosen value
    for (let i = 0; i < 2; i++) await page.locator('label[for="Category_Rock"]').click();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#Category_Rock').isChecked(), true);

    // Enter confirms a custom value; pressed twice it does not skip a song
    for (const [column, value] of [['Tier', 'S'], ['Happyness', '+1'], ['Version', 'Live - Good']]) await page.locator(`[id="${column}_${value}"]`).check();
    const id = await page.locator('#songInfoLeft span').textContent();
    assert.equal(await page.locator('.other-input:visible').count(), 0);
    await page.locator('label[for="Category_Other"]').click();
    assert.equal(await focus(), 'INPUT');
    await page.keyboard.type('Moja zvrst');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('songInfoLeft').textContent.startsWith('2/'));
    assert.equal(await focus(), 'BODY');
    assert.match(fs.readFileSync(fixture.csv, 'utf8'), new RegExp(`${id.slice(1, -1)},"Moja zvrst","S","\\+1","Live - Good"`));
    await page.evaluate(() => {
        for (const column of ['Category', 'Tier', 'Happyness', 'Version']) document.getElementsByName(column)[0].checked = true;
        for (let i = 0; i < 2; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    });
    await page.waitForFunction(() => document.getElementById('songInfoLeft').textContent.startsWith('3/'));
    await page.waitForTimeout(300);
    assert.equal(await position(), 3);

    const describe = async title => {
        for (const item of await page.locator('.thumbnail-item').all()) {
            await item.hover();
            const text = await page.locator('#sidebarTooltip').textContent();
            if (!text.startsWith(`Name: ${title}`)) continue;
            await page.waitForFunction(() => !/Uploaded: -/.test(document.getElementById('sidebarTooltip').textContent));
            return page.locator('#sidebarTooltip').textContent();
        }
    };
    assert.match(await describe('Runaway (Studio)'), /Playlists: Poletje\nChannel: Avril TV\nUploaded: 2010-01-01/);
    assert.match(await describe('Žalostna pesem'), /Playlists: -\nChannel: Žalost TV\nUploaded: 2020-02-02/);

    assert.deepEqual(errors, []);
});

test('Title bar buttons, settings, shortcuts and both languages', { timeout: 58000 }, async t => {
    const fixture = createFixture(t);
    const electron = await launch(t, fixture);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });
    const button = action => page.locator(`#titlebar [data-action="${action}"]`);
    const config = async condition => {
        const file = path.join(fixture.app, 'Config.json');
        for (let i = 0; i < 60; i++) {
            try {
                if (condition(JSON.parse(fs.readFileSync(file, 'utf8')))) return;
            } catch { /* just being written */ }
            await page.waitForTimeout(50);
        }
        assert.fail(`Config.json never satisfied ${condition}`);
    };
    const closeModal = id => page.evaluate(name => { document.getElementById(name).style.display = 'none'; }, id);

    // As high as the bar, beside the window buttons
    const boxes = [];
    for (const action of ['download', 'permutation', 'search', 'settings']) boxes.push(await button(action).boundingBox());
    assert.ok(boxes.every((box, i) => box.y === 0 && box.width === 46 && box.height === 32 && box.x === boxes[0].x + i * 46));
    if (process.platform === 'win32') {
        assert.ok(Math.abs(await page.evaluate(() => innerWidth) - boxes[3].x - 4 * 46) <= 2);
    }
    assert.deepEqual(await page.locator('#titleButtons button').evaluateAll(items => items.map(item => item.title)),
        ['(Ctrl+D) Download music', '(Ctrl+P) Create permutation', '(Ctrl+F) Search songs', 'Settings']);

    // Shortcuts open the windows, but not one over the other; the title bar looks the same all the time
    await page.mouse.move(300, 400);
    // Windows may reach into it, but what is beside them does not change
    const barPicture = async () => {
        await page.waitForTimeout(250); // hover colours fade
        return (await page.screenshot({ clip: { x: 0, y: 0, width: 20, height: 32 } })).toString('base64');
    };
    const plainBar = await barPicture();
    const inBar = selector => page.locator(selector).evaluate(element => {
        const { top, bottom, right } = element.getBoundingClientRect();
        const close = element.querySelector('[class^="close"], #closeSettings').getBoundingClientRect();
        // Nothing of the title bar is seen through the window
        const covered = [...document.querySelectorAll('#titlebar button')].map(button => button.getBoundingClientRect())
            .filter(box => box.width && (box.left + box.right) / 2 < right)
            .every(box => element.contains(document.elementFromPoint((box.left + box.right) / 2, 16)));
        return { whole: top === 0 && bottom === innerHeight, covered, atEdge: right - close.right < 25 };
    });
    await page.keyboard.press('Control+d');
    await page.locator('#backupModal').waitFor();
    assert.ok(await barPicture() === plainBar, 'title bar with the download window');
    assert.deepEqual(await inBar('#backupModal .modal-content'), { whole: true, covered: true, atEdge: true });
    await page.waitForFunction(() => document.getElementById('backupStatus').textContent.startsWith('Loaded '));
    await page.keyboard.press('Control+p');
    assert.equal(await page.locator('#permutationModal').isVisible(), false);
    assert.equal(await button('permutation').evaluate(item => getComputedStyle(item).pointerEvents), 'none');
    await closeModal('backupModal');
    await page.keyboard.press('Control+p');
    await page.locator('#permutationModal').waitFor();
    assert.ok(await barPicture() === plainBar, 'title bar with the permutation window');
    await closeModal('permutationModal');

    // Settings
    await page.locator('label[for="Category_Rock"]').click();
    await button('settings').click();
    await page.mouse.move(300, 400);
    await shot(page, 'settings-bar');
    assert.ok(await barPicture() === plainBar, 'title bar with the settings');
    assert.deepEqual(await inBar('#settings'), { whole: true, covered: true, atEdge: true });
    assert.equal(await page.locator('#settings').evaluate(element => element.offsetWidth - element.clientWidth - 2), 3);
    await page.locator('#transportCheck').uncheck();
    await page.locator('#transportButtons').waitFor({ state: 'hidden' });
    await page.locator('#toolbarCheck').check();
    await config(saved => saved.showTransportButtons === false && saved.toolbarInWindow === true);
    const binding = name => page.locator('#shortcutRows tr', { hasText: name }).locator('.binding');
    await binding('Create permutation').click();
    await page.keyboard.press('Control+d');
    assert.match(await page.locator('#shortcutMessage').textContent(), /already used for: Download music/);
    await page.keyboard.press('Alt+n');
    assert.equal(await binding('Create permutation').textContent(), 'Alt+N');
    await binding('Forward').click();
    await page.keyboard.press('Escape'); // ends only the recording
    assert.equal(await page.locator('#settings').isVisible(), true);
    assert.equal(await binding('Forward').textContent(), '→');

    // Slovenian
    await page.locator('[data-language="sl"]').click();
    assert.equal(await binding('Nova permutacija').textContent(), 'Alt+N');
    await config(saved => saved.language === 'sl' && saved.shortcuts.permutation === 'Alt+KeyN');
    await page.locator('#closeSettings').click();
    assert.equal(await page.locator('#Category_Rock').isChecked(), true);
    assert.equal(await page.locator('#stats').textContent(), 'Klasificirano: 2/3');
    assert.equal(await page.locator('.category-title, #classificationsContent').first().textContent().then(text => /Izberi: Kategorija/.test(text)), true);

    // The frame has all five buttons with text; the bar keeps the search and the settings
    assert.equal(await page.locator('#toolbar button').count(), 5);
    assert.equal(await button('download').isVisible(), false);
    assert.equal(await button('search').getAttribute('title'), '(Ctrl+F) Iskanje pesmi');
    await page.locator('#toolbar [data-action="permutation"]').click();
    await page.locator('#permutationModal').waitFor();
    assert.match(await page.locator('#permutationModal').textContent(), /Neklasificirano[\s\S]*Rock/);
    await page.locator('#createPermutationSubmitBtn').click();
    await page.waitForFunction(() => /^1\//.test(document.getElementById('songInfoLeft').textContent));
    await page.keyboard.press('Alt+n');
    await page.locator('#permutationModal').waitFor();
    await closeModal('permutationModal');

    // The search window has the same language and shortcuts, also when they change while it is open
    await page.locator('label[for="Tier_Other"]').click(); // the shortcut works while a text field is used
    const [search] = await Promise.all([electron.waitForEvent('window'), page.keyboard.press('Control+f')]);
    search.on('pageerror', error => errors.push(error.message));
    await search.locator('.song-row').first().waitFor();
    assert.equal(await search.locator('#saveBtn').textContent(), 'Shrani spremembe');
    assert.match(await search.locator('#songTableHead').textContent(), /Sličica.*Ime.*Kategorija.*Trajanje/);
    const names = ['OK', 'Mono', 'Stereo/Mono', 'Album', 'Chrome', 'Firefox', '"Get cookies.txt LOCALLY"', '"Export AS TEXT"'];
    for (const window of [page, search]) {
        assert.deepEqual((await window.evaluate(() => [...i18n.missing])).filter(text => !names.includes(text)), [], 'every text has a translation');
    }
    await button('settings').click();
    await page.locator('[data-language="en"]').click();
    await search.waitForFunction(() => document.getElementById('saveBtn').textContent === 'Save changes');
    assert.match(await search.locator('#songTableHead').textContent(), /Thumbnail.*Name.*Category/);
    assert.equal(await search.locator('.song-row').count(), 3);
    assert.deepEqual(errors, []);
});

test('Miniplayer, picture only, fitting the width and the look of the columns', { timeout: 58000 }, async t => {
    const fixture = createFixture(t);
    const electron = await launch(t, fixture);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });
    const bounds = () => electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
    const rect = selector => page.locator(selector).first().boundingBox();
    const mode = async expected => {
        await page.waitForFunction(value => (document.body.dataset.mode ?? 'normal') === value, expected);
        await page.waitForTimeout(150); // the window follows
    };
    const right = box => box.x + box.width;

    // One level: button above the thumbnails and player; one width: player and columns
    const player = await rect('.player-group');
    assert.equal(player.y, (await rect('#centerSongBtn')).y);
    const columns = await page.locator('.classification-column').evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON()));
    assert.equal(columns[0].left, player.x);
    assert.equal(columns.at(-1).right, right(player));
    assert.equal(await page.evaluate(() => innerHeight) - columns[0].bottom, 5);
    assert.equal(await page.locator('#stats').isVisible(), false);

    // Shift+M changes only the width
    const start = await bounds();
    await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1100, 640));
    await page.waitForFunction(() => innerWidth === 1100);
    assert.equal(right(await rect('.player-group')), columns.at(-1).right);
    await page.keyboard.press('Shift+M');
    await page.waitForFunction(width => innerWidth === width, start.width);
    assert.deepEqual(await bounds(), { ...start, height: 640 });

    // The frame can be shown; the window follows when it was fitted
    await page.locator('#settingsBtn').click();
    await page.locator('#frameCheck').check();
    await page.locator('#customCheck').check();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#stats').isVisible(), true);
    assert.equal(await page.locator('.other-input:visible').count(), 4);
    await page.waitForFunction(width => innerWidth === width + 12, start.width);
    const frame = await rect('.classifications-section');
    const framed = await rect('.classification-column');
    assert.equal(frame.y + frame.height - framed.y - framed.height, framed.x - frame.x);
    await page.locator('#settingsBtn').click();
    await page.locator('#frameCheck').uncheck();
    await page.keyboard.press('Escape');
    await page.waitForFunction(width => innerWidth === width, start.width);

    // M only outside text fields
    await page.locator('#Tier_other_input').click();
    await page.keyboard.type('Mm');
    assert.equal(await page.locator('#Tier_other_input').inputValue(), 'Mm');
    await page.evaluate(() => document.activeElement.blur());
    await page.locator('#autoNextCheck').uncheck();
    await page.locator('#createPermutationBtn').click();
    await page.keyboard.press('m');
    assert.equal(await page.evaluate(() => document.body.dataset.mode), undefined);
    await page.locator('#createPermutationSubmitBtn').click();
    await page.waitForFunction(() => document.getElementById('audioPlayer').currentTime > 0);
    const paused = () => page.evaluate(() => document.getElementById('audioPlayer').paused);
    await page.locator('#playPauseBtn').click();

    const before = await bounds();
    await page.keyboard.press('m');
    await mode('mini');
    const mini = await bounds();
    const small = await rect('.player-group');
    const picture = await rect('#miniPicture');
    assert.deepEqual([small.width, small.height], [player.width, player.height - 8]); // without the box around it
    assert.deepEqual([picture.y, picture.height], [small.y, small.height]);
    assert.deepEqual([mini.width, mini.height], [right(picture) + 5, small.height + 10]);
    for (const hidden of ['#titlebar', '#centerSongBtn', '.classification-column']) assert.equal(await page.locator(hidden).first().isVisible(), false);
    assert.equal(await page.locator('#pictureTimeline').isVisible(), false);

    // The timeline follows the width of the window; the controls always fit; the width is remembered
    const resize = async width => {
        await electron.evaluate(({ BrowserWindow }, value) => {
            const [window] = BrowserWindow.getAllWindows();
            window.setSize(Math.max(value, window.getMinimumSize()[0]), window.getSize()[1]);
        }, width);
        await page.waitForTimeout(200);
    };
    for (const width of [900, 1]) {
        await resize(width);
        const [inside, clock, image, mono] = [await page.evaluate(() => innerWidth), await rect('#duration'), await rect('#miniPicture'), await rect('.checkbox-label:last-child')];
        assert.equal(right(image), inside - 5);
        assert.ok(Math.abs(image.x - 5 - right(clock)) <= 1, `${right(clock)} ${image.x}`);
        assert.ok(right(mono) <= image.x - 4 && mono.y + mono.height <= image.y + image.height + 1);
        await shot(page, `mini-${width}`);
    }
    await resize(700);
    await page.keyboard.press('m');
    await mode('normal');
    assert.deepEqual(await bounds(), before);
    await page.keyboard.press('m');
    await mode('mini');
    assert.equal((await bounds()).width, 700);
    await electron.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setBounds(value), mini);
    await page.waitForTimeout(150);

    // A click plays, a double click leaves the playing alone and shows only the picture
    await page.locator('#miniPicture').click();
    await page.waitForFunction(() => !document.getElementById('audioPlayer').paused);
    await page.waitForTimeout(600);
    await page.locator('#miniPicture').click();
    assert.equal(await paused(), true);
    await page.waitForTimeout(600);
    await page.locator('#miniPicture').dblclick();
    await mode('picture');
    assert.equal(await paused(), true);
    const only = await bounds();
    assert.equal(only.x + only.width, mini.x + mini.width);
    assert.deepEqual(await rect('#miniPicture'), { x: 0, y: 0, width: only.width, height: only.height });
    await page.mouse.move(-5, -5);
    await page.locator('#pictureTimeline').waitFor({ state: 'hidden' });
    await page.mouse.move(only.width / 2, only.height / 2);
    await page.locator('#pictureTimeline').waitFor();
    const line = await rect('#pictureTimeline');
    assert.ok(only.height - line.y - line.height >= 8, 'the edge stays free for resizing');
    await page.mouse.click(only.width / 2, line.y + line.height / 2);
    await page.waitForFunction(() => Math.abs(document.getElementById('audioPlayer').currentTime - 3) < 0.3);
    assert.equal(await paused(), true);

    // Dragging moves the window without a click. The real mouse pointer is left alone.
    const cursor = (x, y) => electron.evaluate(({ screen }, point) => { screen.getCursorScreenPoint = () => point; }, { x, y });
    await cursor(500, 500);
    await page.mouse.move(50, 50);
    await page.mouse.down();
    await page.waitForTimeout(60);
    await cursor(440, 530);
    await page.mouse.move(80, 90);
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForTimeout(100);
    assert.deepEqual(await bounds(), { ...only, x: only.x - 60, y: only.y + 30 });
    assert.equal(await paused(), true);
    await cursor(900, 900);
    await page.waitForTimeout(60);
    assert.equal((await bounds()).x, only.x - 60);

    await page.waitForTimeout(600);
    await page.locator('#miniPicture').dblclick({ position: { x: 60, y: 60 } });
    await mode('mini');
    assert.deepEqual([(await bounds()).width, (await bounds()).height], [mini.width, mini.height]);
    await page.keyboard.press('m');
    await mode('normal');
    assert.deepEqual(await bounds(), before);

    // A dialog brings the whole window back
    await page.keyboard.press('m');
    await mode('mini');
    await page.keyboard.press('Control+p');
    await mode('normal');
    assert.equal(await page.locator('#permutationModal').isVisible(), true);
    assert.deepEqual(await bounds(), before);
    assert.deepEqual(errors, []);
});

const SAME_IN_SLOVENIAN = ['OK', 'Mono', 'Album', 'Chrome', 'Firefox', '"Get cookies.txt LOCALLY"', '"Export AS TEXT"'];
const untranslated = async page => (await page.evaluate(() => [...i18n.missing])).filter(text => !SAME_IN_SLOVENIAN.includes(text));
/** The program may be writing the file just now; then there is nothing to read yet. */
const readConfig = fixture => {
    try {
        return JSON.parse(fs.readFileSync(path.join(fixture.app, 'Config.json'), 'utf8'));
    } catch {
        return {};
    }
};
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}.png`) }); };

test('Look of the window, fitting the height and the settings behind them', { timeout: 58000 }, async t => {
    const fixture = createFixture(t);
    const electron = await launch(t, fixture);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.stack));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });
    const setting = name => page.locator(`[data-setting="${name}"]`);
    const settings = async change => {
        await page.locator('#settingsBtn').click();
        await change();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
    };
    const color = (selector, property = 'backgroundColor') => page.locator(selector).first()
        .evaluate((element, name) => getComputedStyle(element)[name], property);
    const widths = () => page.locator('#classificationsContent .classification-column').evaluateAll(items => items.map(item => item.offsetWidth));
    const slack = () => page.locator('#classificationsContent .column-content').evaluateAll(items => Math.min(...items.map(item => {
        const last = [...item.children].findLast(child => child.offsetParent);
        return item.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom - 5;
    })));

    // Ctrl+Shift+M: the lower edge follows the longest column, down and up
    for (const height of [900, 420]) {
        const before = await electron.evaluate(({ BrowserWindow }, value) => {
            const [window] = BrowserWindow.getAllWindows();
            window.setBounds({ y: 0, height: value });
            return window.getBounds();
        }, height);
        await page.waitForTimeout(150);
        await page.keyboard.press('Control+Shift+M');
        await page.waitForTimeout(200);
        assert.ok(Math.abs(await slack()) <= 1, `slack ${await slack()}`);
        const after = await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
        assert.deepEqual({ ...after, height: 0 }, { ...before, height: 0 });
    }
    await shot(page, 'main');

    assert.equal(await color('.column-content'), 'rgb(26, 26, 26)');
    assert.deepEqual(new Set(await widths()), new Set([180]));
    assert.equal(await color('#downloadMusicBtn'), 'rgba(0, 0, 0, 0)');
    await settings(async () => {
        await setting('darkColumns').uncheck();
        await setting('fitColumnWidths').check();
        await setting('blueTitleButtons').check();
        await setting('miniPictureShape').selectOption('square');
        await shot(page, 'settings');
    });
    assert.equal(await color('.column-content'), 'rgba(0, 0, 0, 0)');
    assert.equal(await color('.classification-column'), 'rgb(51, 51, 51)');
    assert.equal(await color('#downloadMusicBtn'), 'rgb(0, 123, 255)');
    const fitted = await widths();
    assert.ok(new Set(fitted).size > 1 && fitted.every(width => width <= 260), String(fitted));
    await shot(page, 'fitted');
    const [ends, player] = await page.evaluate(() => ['.classification-column:last-child', '.player-group'].map(name => document.querySelector(name).getBoundingClientRect().right));
    assert.ok(Math.abs(ends - player) <= 1, `${ends} ${player} ${fitted} ${await page.evaluate(() => [innerWidth, document.body.style.cssText])}`);

    // The text stays readable on light colours; the search window has the same ones
    await settings(async () => {
        await setting('windowShade').fill('0.9');
        await setting('boxShade').fill('1');
    });
    assert.equal(await color('body'), 'rgb(230, 230, 230)');
    assert.equal(await color('.player-group', 'color'), 'rgb(26, 26, 26)');
    await shot(page, 'light');
    const [search] = await Promise.all([electron.waitForEvent('window'), page.keyboard.press('Control+f')]);
    await search.locator('.song-row').first().waitFor();
    assert.equal(await search.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(230, 230, 230)');
    await shot(search, 'search');
    // Square or 16:9 pictures, in both windows at once; the main window keeps fitting its columns
    const size = (window, selector) => window.locator(selector).first().evaluate(element => [element.clientWidth, element.clientHeight]);
    await page.keyboard.press('Control+p');
    await page.locator('#createPermutationSubmitBtn').click();
    await page.locator('.thumbnail-item').first().waitFor();
    assert.deepEqual([await size(page, '.thumbnail-item'), await size(search, '.song-row .thumb')], [[51, 51], [77, 43]]);
    const before = await page.evaluate(() => innerWidth);
    await settings(async () => {
        await setting('sidebarPictureShape').selectOption('wide');
        await setting('tablePictureShape').selectOption('square');
    });
    assert.deepEqual([await size(page, '.thumbnail-item'), await size(search, '.song-row .thumb'), await size(search, '.song-row .thumb img')], [[91, 51], [63, 43], [43, 43]]);
    const sides = await page.evaluate(() => ['#centerSongBtn', '.thumbnail-item'].map(name => { const { left, right } = document.querySelector(name).getBoundingClientRect(); return [left, right]; }));
    assert.deepEqual(sides[0], sides[1], 'the target button is as wide as the pictures');
    assert.ok(await search.locator('#songTableHead .thumb').evaluate(element => [element, element.firstElementChild ?? element].every(item => item.scrollWidth <= item.clientWidth)), 'the name of the column fits');
    assert.deepEqual(await search.evaluate(() => { const head = document.getElementById('songTableHead'); return [head.offsetWidth, head.lastElementChild.offsetLeft + head.lastElementChild.offsetWidth]; }).then(([a, b]) => a - b), 0);
    await page.waitForFunction(width => innerWidth === width + 40, before);
    await shot(page, 'pictures-main');
    await shot(search, 'pictures-search');
    await search.close();
    await settings(async () => {
        await setting('windowShade').fill('0.1');
        await setting('boxShade').fill('0.2');
    });
    const saved = JSON.parse(fs.readFileSync(path.join(fixture.app, 'Config.json'), 'utf8'));
    assert.deepEqual([saved.windowShade, saved.boxShade, saved.darkColumns, saved.miniPictureShape], [0.1, 0.2, false, 'square']);

    // Auto Next, Normalize and Mono start as chosen; the choice does not touch the present ones
    const starts = () => page.evaluate(() => ['autoNextCheck', 'normalizeCheck', 'monoCheck'].map(id => document.getElementById(id).checked));
    assert.deepEqual(await starts(), [true, true, false]);
    await settings(async () => {
        await setting('startAutoNext').uncheck();
        await setting('startNormalize').uncheck();
        await setting('startMono').check();
        await shot(page, 'settings-starts');
    });
    assert.deepEqual(await starts(), [true, true, false]);
    await page.waitForTimeout(300); // the file is written
    assert.equal(readConfig(fixture).startMono, true);
    await page.reload();
    await page.waitForFunction(() => document.getElementById('monoCheck').checked);
    assert.deepEqual(await starts(), [false, false, true]);
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });

    // The answers in all popups: first the green one, then the red one
    const answers = await page.evaluate(() => [...document.querySelectorAll('.modal-footer')]
        .map(footer => [...footer.querySelectorAll('button')].filter(button => button.matches('.accept-btn, .reject-btn')))
        .filter(buttons => buttons.length).map(buttons => buttons.map(button => getComputedStyle(button).backgroundColor)));
    assert.ok(answers.length >= 7);
    for (const colors of answers) assert.deepEqual([...colors].sort().reverse(), colors, String(colors));
    assert.deepEqual(new Set(answers.flat()), new Set(['rgb(76, 175, 80)', 'rgb(244, 67, 54)']));
    if (process.env.SHOTS) {
        for (const name of ['importModeModal', 'ytCredsModal', 'removeItem', 'copyConfigs']) {
            await page.evaluate(id => { const item = document.getElementById(id); item.showModal ? item.showModal() : (item.style.display = 'flex'); }, name);
            await shot(page, name);
            await page.evaluate(id => { const item = document.getElementById(id); item.close ? item.close() : (item.style.display = ''); }, name);
        }
        await page.evaluate(() => { void window.appDialogs.confirm('Replace?', { confirmLabel: 'Replace' }); });
        await shot(page, 'confirm');
        await page.keyboard.press('Escape');
    }

    // Miniplayer without a frame and with a square picture
    await page.keyboard.press('m');
    await page.waitForFunction(() => document.body.dataset.mode === 'mini');
    await page.waitForTimeout(150);
    const picture = await page.locator('#miniPicture').boundingBox();
    assert.equal(picture.width, picture.height);
    assert.equal(await color('.player-group'), 'rgba(0, 0, 0, 0)');
    await shot(page, 'mini');
    await page.locator('#miniPicture').dblclick();
    await page.waitForFunction(() => document.body.dataset.mode === 'picture' && innerWidth === innerHeight);
    await page.mouse.move(100, 100);
    await shot(page, 'picture');
    await page.keyboard.press('m');
    await page.waitForFunction(() => document.body.dataset.mode === 'normal');

    await page.keyboard.press('Control+d');
    await page.locator('#backupModal').waitFor();
    // One row of buttons; without room the red ones lose their text first, then the other one
    for (const language of ['en', 'sl']) {
        await page.evaluate(value => i18n.setLanguage(value), language);
        const steps = new Set();
        for (const width of [810, 700, 620, 560, 480]) {
            await electron.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(value, 600), width);
            await page.waitForFunction(value => innerWidth === value, width);
            await page.waitForTimeout(100);
            const look = await page.evaluate(() => {
                const box = element => element.getBoundingClientRect();
                const modal = document.querySelector('#backupModal .modal-content');
                const heading = modal.querySelector('h2');
                const buttons = [...modal.querySelectorAll('.header-buttons button')];
                return {
                    left: box(modal).left, right: innerWidth - box(modal).right,
                    rows: new Set(buttons.map(button => box(button).top)).size,
                    lower: new Set(['startDownloadBtn', 'generateLinksOnlyBtn'].map(id => box(document.getElementById(id)).top)).size,
                    cut: heading.scrollWidth > heading.clientWidth, overlap: box(heading).right > box(buttons[0]).left,
                    texts: buttons.map(button => button.querySelector('span').offsetWidth > 0).join(),
                    named: buttons.every(button => button.title.startsWith(button.querySelector('span').textContent)),
                    outside: [...modal.querySelectorAll('button, input, select')].filter(element => element.offsetParent && box(element).right > box(modal).right).map(element => element.id)
                };
            });
            steps.add(look.texts);
            assert.ok(look.left >= 20 && Math.abs(look.left - look.right) <= 1, `${width}: ${JSON.stringify(look)}`);
            assert.deepEqual({ ...look, left: 0, right: 0, texts: '' }, { left: 0, right: 0, rows: 1, lower: 1, cut: false, overlap: false, texts: '', named: true, outside: [] }, `${language} ${width}`);
            await shot(page, `download-${language}-${width}`);
        }
        assert.deepEqual([...steps], ['true,true,true', 'true,false,false', 'false,false,false'], language);
    }
    // The window buttons, also while the settings are open
    await page.evaluate(() => { document.getElementById('backupModal').style.display = 'none'; });
    const is = async (name, value) => {
        for (let i = 0; i < 60; i++) {
            if (await electron.evaluate(({ BrowserWindow }, ask) => BrowserWindow.getAllWindows()[0][ask](), name) === value) return;
            await page.waitForTimeout(50);
        }
        assert.fail(`${name} is not ${value}`);
    };
    await page.locator('[data-button="maximize"]').click();
    await is('isMaximized', true);
    await page.locator('[data-button="restore"]').click();
    await is('isMaximized', false);
    await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 600));
    await page.waitForFunction(() => innerWidth === 1000);
    await page.locator('#settingsBtn').click();
    const button = await page.locator('[data-button="maximize"]').boundingBox();
    await page.mouse.click(button.x + 20, 16);
    await is('isMaximized', true);
    assert.equal(await page.locator('#settings').isVisible(), true);
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
});

test('Permutations: everything chosen by default, scripts from an AI and the import menu', { timeout: 58000, skip: process.platform !== 'win32' }, async t => {
    const fixture = createFixture(t);
    // Stands in for Claude Code: signed in, and answers with the file beside it
    fixture.programs = path.join(fixture.root, 'programs');
    fs.mkdirSync(fixture.programs);
    fs.writeFileSync(path.join(fixture.programs, 'claude.cmd'), `@"${process.execPath}" "%~dp0claude.js" %*\r\n`);
    fs.writeFileSync(path.join(fixture.programs, 'claude.js'), `const fs = require('fs');
        if (process.argv[2] === 'auth') process.exit(0);
        fs.writeFileSync(__dirname + '/arguments.json', JSON.stringify(process.argv.slice(2)));
        fs.writeFileSync(__dirname + '/request.txt', fs.readFileSync(0));
        process.stdout.write(fs.readFileSync(__dirname + '/answer.json'));`);
    const answer = script => fs.writeFileSync(path.join(fixture.programs, 'answer.json'),
        JSON.stringify({ is_error: false, result: `Here it is:\n\`\`\`javascript\n${script}\n\`\`\`` }));
    const folder = path.join(fixture.app, 'Saved Permutation Configs');
    const elsewhere = path.join(fixture.root, 'elsewhere');
    for (const dir of [folder, elsewhere]) fs.mkdirSync(dir);
    const config = tier => JSON.stringify({ criteria: { Tier: [tier] }, selectedPlaylists: [], selectedSongs: [], minDuration: '', maxDuration: '' });
    fs.writeFileSync(path.join(folder, 'Only S.json'), config('S'));
    for (const name of ['First', 'Second', 'Third', 'Fourth']) fs.writeFileSync(path.join(elsewhere, `${name}.json`), config('A'));
    fs.writeFileSync(path.join(elsewhere, 'package.json'), '{"name":"something else"}');

    const electron = await launch(t, fixture);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });
    await page.locator('#autoNextCheck').uncheck();
    const open = async () => { await page.keyboard.press('Control+p'); await page.locator('#permutationModal').waitFor(); };
    const create = async count => {
        await page.locator('#createPermutationSubmitBtn').click();
        await page.waitForFunction(total => document.getElementById('songInfoLeft').textContent.includes(`/${total} `), count);
    };
    const change = async action => { // in the settings, which open only when no other window is
        await page.locator('#permutationModal .close').click();
        await page.locator('#settingsBtn').click();
        await action();
        await page.keyboard.press('Escape');
        await open();
    };
    const checked = list => page.locator(`#${list} input`).evaluateAll(boxes => boxes.map(box => box.checked));
    const status = text => page.waitForFunction(value => document.getElementById('smartStatus').textContent.includes(value), text);

    // Playlists and songs: all are checked at first
    await open();
    assert.deepEqual(await page.locator('#selectedPlaylistsCount, #selectedSongsCount').allTextContents(), ['All selected', 'All selected']);
    await shot(page, 'permutation');
    const height = (value, width = 810) => electron.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [width, value]);
    // Only the whole window scrolls, with one thin bar; nothing in it is cut off
    const scrolling = () => page.evaluate(() => {
        const body = document.querySelector('#permutationModal .modal-body');
        const cut = [...document.querySelectorAll('#permutationModal .modal-content *')].filter(element => element !== body && element.clientWidth
            && element.tagName !== 'INPUT' && element.id !== 'smartScript' && element.className !== 'modal-subtitle' && (element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1)
            && getComputedStyle(element).display !== 'inline');
        return { cut: cut.map(element => element.id || element.className || element.tagName), bar: body.offsetWidth - body.clientWidth,
            sideways: body.scrollWidth - body.clientWidth, inside: document.querySelector('#permutationModal .modal-footer').getBoundingClientRect().bottom <= innerHeight,
            top: document.querySelector('#permutationModal .modal-content').getBoundingClientRect().top };
    });
    const { top: standing, ...whole } = await scrolling();
    assert.deepEqual(whole, { cut: [], bar: 0, sideways: 0, inside: true });
    assert.ok(standing >= 32, String(standing));
    await height(480);
    await page.waitForFunction(() => innerHeight === 480);
    await page.waitForTimeout(100);
    await shot(page, 'low');
    assert.deepEqual(await scrolling(), { cut: [], bar: 3, sideways: 0, inside: true, top: 0 });
    await height(700, 600);
    await page.waitForFunction(() => innerWidth === 600);
    await page.locator('#smartCheck').check();
    await page.locator('#smartScript').fill('function select(songs) {\n' + '    // a line of the script\n'.repeat(30) + '    return songs;\n}');
    await page.waitForTimeout(100);
    await shot(page, 'narrow');
    assert.deepEqual(await scrolling(), { cut: [], bar: 3, sideways: 0, inside: true, top: 0 });
    const field = await page.locator('#smartScript').evaluate(element => [element.offsetHeight <= innerHeight * 0.31, element.scrollHeight > element.clientHeight, element.offsetWidth - element.clientWidth]);
    assert.deepEqual(field, [true, true, 5]); // its own bar of 3 pixels, and the borders
    await page.locator('#smartScript').fill('');
    await page.locator('#smartCheck').uncheck();
    // The window is below the title bar or reaches the top, never between
    const seen = new Set();
    for (let size = 860; size >= 560; size -= 20) {
        await height(size);
        await page.waitForFunction(value => innerHeight === value, size);
        await page.waitForTimeout(60);
        const { top, inside } = await scrolling();
        assert.ok(inside && (top === 0 || top >= 32), `${size}: ${top}`);
        seen.add(top === 0);
    }
    assert.equal(seen.size, 2);
    await height(800);
    await page.locator('#openPlaylistSelectorBtn').click();
    assert.deepEqual(await checked('playlistList'), [true, true, true]);
    assert.equal(await page.locator('#selectAllPlaylists').isChecked(), true);
    await page.locator('#selectAllPlaylists').uncheck();
    assert.deepEqual(await checked('playlistList'), [false, false, false]);
    assert.equal(await page.locator('#selectedPlaylistsCount').textContent(), 'None selected');
    await page.locator('#playlistList .playlist-item', { hasText: 'Poletje' }).click();
    await page.locator('#confirmPlaylistsBtn').click();
    assert.equal(await page.locator('#selectedPlaylistsCount').textContent(), '1 playlists selected');
    await create(1);
    await open();
    await page.locator('#openPlaylistSelectorBtn').click();
    await page.locator('#selectAllPlaylists').check();
    await page.locator('#confirmPlaylistsBtn').click();
    assert.equal(await page.locator('#selectedPlaylistsCount').textContent(), 'All selected');
    await page.locator('#openSongSelectorBtn').click();
    assert.deepEqual(await checked('songList'), [true, true, true]);
    await page.locator('#songList .playlist-item').first().click();
    await page.locator('#confirmSongsBtn').click();
    assert.equal(await page.locator('#selectedSongsCount').textContent(), '2 songs selected');
    await create(2);

    // The AI writes the script; the manual choices do not count meanwhile
    await open();
    await page.locator('#smartCheck').check();
    assert.equal(await page.locator('#manualFilters').evaluate(element => element.inert), true);
    await page.locator('#createPermutationSubmitBtn').click();
    assert.match(await page.locator('#appMessageDialogText').textContent(), /First let the AI write/);
    await page.locator('#appMessageDialogConfirm').click();
    const wish = page.locator('#smartWish');
    assert.equal(await wish.evaluate(element => element.spellcheck), false);
    // Text stays sharp: nothing moves the window by a part of a pixel
    assert.equal(await page.locator('#permutationModal .modal-content').evaluate(element => getComputedStyle(element).transform), 'none');
    const low = (await wish.boundingBox()).height;
    await wish.fill('Tier S ali karkoli s playliste Poletje\nšč\nna tri vrstice');
    assert.ok((await wish.boundingBox()).height > low + 15);
    answer('function select(songs) {\n    return songs.filter(song => song.Tier === "S" || song.Playlists.includes("Poletje"));\n}');
    await page.locator('#askAIBtn').click();
    await status('Claude Code (haiku): 2 of 3 songs match.');
    await shot(page, 'smart');
    const request = fs.readFileSync(path.join(fixture.programs, 'request.txt'), 'utf8');
    for (const part of ['šč', 'Poletje" (1)', 'Happyness', 'in its order: "", "PowerMetal", "PopPunk, PopRock", "Rock", ', 'values: ', 'Original_Date']) assert.ok(request.includes(part), part);
    assert.doesNotMatch(request, /Žalostna pesem|Manual_Choice/);
    const given = JSON.parse(fs.readFileSync(path.join(fixture.programs, 'arguments.json'), 'utf8'));
    assert.equal(given[given.indexOf('--tools') + 1], '');
    await create(2);

    // Scripts cannot reach the program, files or the network, and cannot hang it
    const run = (script, timeout) => page.evaluate(([code, limit]) => runSongScript(code, [{ ID: 'x' }], 'select', limit).then(ids => ids, error => error.message), [script, timeout]);
    assert.deepEqual(await run('const select = songs => songs;'), ['x']);
    assert.deepEqual(await run('function select() { return [typeof electronAPI, typeof require, typeof document, typeof parent]; }'), Array(4).fill('undefined'));
    assert.match(await run('function select() { const r = new XMLHttpRequest(); r.open("GET", "http://127.0.0.1:9/", false); r.send(); return []; }'), /Failed to|NetworkError|Refused/i);
    assert.match(await run('function select() { while (true); }', 700), /did not finish/);
    assert.match(await run('function select( {'), /Unexpected token/);
    assert.match(await run('function select() { return 5; }'), /did not return an array/);
    assert.equal(await page.locator('iframe').count(), 0);

    // An earlier script is marked; a pasted answer loses its frame
    await open();
    await wish.fill('something else');
    await status('earlier description');
    await page.locator('#smartScript').fill('```js\nfunction select(songs) { return songs.slice(0, 1); }\n```');
    assert.equal(await page.locator('#smartScript').inputValue(), 'function select(songs) { return songs.slice(0, 1); }');
    await page.locator('#smartScript').blur();
    await status('1 of 3 songs match.');

    // The manual choice (all but the first song) can be a part of the wish
    await page.locator('#smartManualCheck').check();
    assert.equal(await page.locator('#manualFilters').evaluate(element => element.inert), false);
    await page.locator('#smartScript').fill('function select(songs) { return songs.filter(song => Object.values(song.Manual_Choice).every(Boolean)); }');
    await page.locator('#smartScript').blur();
    await status('2 of 3 songs match.');
    await page.locator('[id="perm_Tier_A"]').uncheck();
    await status('1 of 3 songs match.');
    answer('function select(songs) { return songs.filter(song => song.Manual_Choice.Tier); }');
    await page.locator('#askAIBtn').click();
    await status('Claude Code (haiku): 2 of 3 songs match.');
    const withChoice = fs.readFileSync(path.join(fixture.programs, 'request.txt'), 'utf8');
    for (const part of ['Songs: 2 of 3, picked one by one', 'Category: all', 'Duration: any', 'Playlists: all']) assert.ok(withChoice.includes(`- ${part}`), part);
    assert.match(withChoice, /- Tier: "Unclassified", "S\+\+".*any value the user wrote/);
    assert.doesNotMatch(withChoice.split('manual choice in the program')[1], /"A"/);
    await shot(page, 'manual');

    // The copied prompt names the table or contains it. The system clipboard stays untouched.
    await page.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } }); });
    await page.locator('#copyRequestBtn').click();
    await status('Copied');
    const table = path.join(folder, 'AI', 'songs.csv');
    const copied = await page.evaluate(() => window.copied);
    assert.ok(copied.includes(table) && copied.includes('something else'));
    assert.match(fs.readFileSync(table, 'utf8'), /BBBBBBBBBBB.*Poletje|Poletje.*BBBBBBBBBBB/);
    await change(async () => {
        await page.locator('[data-setting="tableInPrompt"]').check();
        await page.locator('[data-setting="markSpelling"]').check();
    });
    assert.equal(await wish.evaluate(element => element.spellcheck), true);
    await page.locator('#copyRequestBtn').click();
    await page.waitForFunction(() => window.copied.includes('Žalostna pesem'));

    // Saved together with the manual choices
    await electron.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, path.join(folder, 'Smart.json'));
    await page.locator('#exportConfigBtn').click();
    for (let i = 0; i < 40 && !fs.existsSync(path.join(folder, 'Smart.json')); i++) await page.waitForTimeout(50);
    await page.waitForTimeout(100);
    const file = JSON.parse(fs.readFileSync(path.join(folder, 'Smart.json'), 'utf8'));
    assert.deepEqual(Object.keys(file).slice(-6), ['smartPermutation', 'manualChoiceInPrompt', 'prompt', 'script', 'random', 'sortings']);
    assert.equal(file.selectedSongs.length, 2);
    assert.deepEqual([file.random, file.sortings], [true, []]);

    // The menu lists the folder; an old file switches the script off again
    const menu = async () => { await page.locator('#importConfigBtn').click(); await page.locator('#configMenu').waitFor(); };
    await menu();
    assert.deepEqual(await page.locator('#configMenu button:not(.item-icon)').allTextContents(), ['Only S', 'Smart', 'Choose another file...']);
    await shot(page, 'menu');
    await page.locator('#importConfigBtn').click();
    await page.locator('#configMenu').waitFor({ state: 'hidden' });
    await menu();
    await page.locator('#configMenu button', { hasText: 'Only S' }).click();
    await page.locator('#smartPanel').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#selectedSongsCount').textContent(), 'All selected');
    assert.equal(await page.locator('#smartManualCheck').isChecked(), false);
    await menu();
    await page.locator('#configMenu button', { hasText: 'Smart' }).click();
    await page.locator('#smartPanel').waitFor();
    assert.equal(await wish.inputValue(), 'something else');
    assert.equal(await page.locator('#smartManualCheck').isChecked(), true);

    // A file from elsewhere: loaded, and offered for copying with the ones beside it
    const pick = name => electron.evaluate(({ dialog }, chosen) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [chosen] }); }, path.join(elsewhere, name));
    await pick('First.json');
    await menu();
    await page.locator('#configMenu button', { hasText: 'another' }).click();
    const rows = page.locator('#copyConfigsList .playlist-item');
    await rows.first().waitFor();
    assert.deepEqual(await rows.allTextContents(), ['First', 'Fourth', 'Second', 'Third']);
    assert.deepEqual(await checked('copyConfigsList'), [true, false, false, false]);
    await rows.nth(1).click();
    await rows.nth(3).click({ modifiers: ['Shift'] });
    assert.equal(await page.locator('#copyConfigsAll').isChecked(), true);
    await rows.nth(2).click();
    assert.equal(await page.locator('#copyConfigsAll').isChecked(), false);
    await shot(page, 'copy');
    await page.locator('#copyConfigs button', { hasText: /^Copy$/ }).click();
    for (let i = 0; ; i++) {
        const { lastPermutationFile } = readConfig(fixture);
        if (path.resolve(lastPermutationFile ?? '') === path.join(folder, 'First.json')) break;
        assert.ok(i < 60, `still ${lastPermutationFile}`);
        await page.waitForTimeout(50);
    }
    for (let i = 0; i < 40 && !fs.existsSync(path.join(folder, 'Third.json')); i++) await page.waitForTimeout(50);
    assert.deepEqual(fs.readdirSync(folder).filter(name => name.endsWith('.json')).sort(), ['First.json', 'Fourth.json', 'Only S.json', 'Smart.json', 'Third.json']);
    await create(1); // tier A

    await open();
    await change(() => page.locator('[data-language="sl"]').click());
    await page.locator('#smartCheck').check();
    await menu();
    assert.deepEqual(await untranslated(page), []);
    await shot(page, 'slovenian');
    assert.deepEqual(errors, []);
});

test('Sortings: own and general ones, the menus with their bins and what is only hidden', { timeout: 58000, skip: process.platform !== 'win32' }, async t => {
    const fixture = createFixture(t);
    fixture.programs = path.join(fixture.root, 'programs');
    fs.mkdirSync(fixture.programs);
    fs.writeFileSync(path.join(fixture.programs, 'claude.cmd'), `@"${process.execPath}" "%~dp0claude.js" %*\r\n`);
    fs.writeFileSync(path.join(fixture.programs, 'claude.js'), `const fs = require('fs');
        if (process.argv[2] === 'auth') process.exit(0);
        fs.writeFileSync(__dirname + '/request.txt', fs.readFileSync(0));
        process.stdout.write(fs.readFileSync(__dirname + '/answer.json'));`);
    const byTitle = direction => `function sort(songs) { return [...songs].sort((a, b) => ${direction} * a.Title.localeCompare(b.Title)); }`;
    const answer = script => fs.writeFileSync(path.join(fixture.programs, 'answer.json'), JSON.stringify({ is_error: false, result: '```js\n' + script + '\n```' }));
    const folder = path.join(fixture.app, 'Saved Permutation Configs');
    const general = path.join(folder, 'Sortings');
    fs.mkdirSync(folder);
    const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
    const empty = { criteria: { Tier: ['Unclassified', 'S', 'A'] }, selectedPlaylists: [], selectedSongs: [], minDuration: '', maxDuration: '' };
    fs.writeFileSync(path.join(folder, 'Other.json'), JSON.stringify(empty));

    const electron = await launch(t, fixture);
    const bin = path.join(fixture.root, 'bin'); // instead of the real Recycle Bin
    fs.mkdirSync(bin);
    await electron.evaluate(({ shell }, dir) => {
        shell.trashItem = async file => process.getBuiltinModule('fs').renameSync(file, `${dir}/${file.split(/[\\/]/).pop()}`);
    }, bin);
    const errors = [];
    const page = await electron.firstWindow();
    page.on('pageerror', error => errors.push(error.stack));
    await page.waitForFunction(() => document.getElementById('stats').textContent.includes('/3'));
    await page.locator('#startupScanModal').waitFor({ state: 'hidden' });
    await page.locator('#autoNextCheck').uncheck();
    const open = async () => { await page.keyboard.press('Control+p'); await page.locator('#permutationModal').waitFor(); };
    const status = text => page.waitForFunction(value => document.getElementById('sortStatus').textContent.includes(value), text);
    const plays = title => page.waitForFunction(value => document.getElementById('songInfoLeft').textContent.includes(` ${value}`), title, { timeout: 5000 });
    const until = async (check, what) => {
        for (let i = 0; ; i++) {
            if (await check()) return;
            assert.ok(i < 60, what);
            await page.waitForTimeout(50);
        }
    };
    const random = page.locator('#randomCheck');
    const button = page.locator('#sortingBtn');
    const menu = async (name = 'sorting') => {
        await page.locator(name === 'sorting' ? '#sortingBtn' : '#importConfigBtn').click();
        const element = page.locator(`#${name}Menu`);
        await element.waitFor();
        return element;
    };
    const texts = element => element.locator('button:not(.item-icon)').allTextContents();
    const removeRow = async (element, label) => {
        await element.locator('.item-row', { hasText: label }).locator('.item-icon').click();
        await page.locator('#removeItem').waitFor();
        return page.locator('#removeItemList label');
    };
    const accept = page.locator('#removeItem .accept-btn');
    const exportAs = async name => {
        const file = path.join(folder, name);
        fs.rmSync(file, { force: true });
        await electron.evaluate(({ dialog }, chosen) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: chosen }); }, file);
        await page.locator('#exportConfigBtn').click();
        await until(() => fs.existsSync(file) && readConfig(fixture).lastPermutationFile?.endsWith(name), name);
        return readJson(file);
    };
    const load = async name => {
        await (await menu('config')).locator('.item-row button:first-child', { hasText: name }).click({ timeout: 5000 });
        await until(() => readConfig(fixture).lastPermutationFile?.endsWith(`${name}.json`), `load ${name}`);
        await page.waitForTimeout(150);
    };

    // Random is the default; without it the first sorting is there to be described
    await open();
    assert.equal(await random.isChecked(), true);
    for (const hidden of ['#sortPanel', '#sortingBtn']) assert.equal(await page.locator(hidden).isVisible(), false);
    await random.uncheck();
    await page.locator('#sortPanel').waitFor();
    assert.equal(await button.textContent(), 'Sorting 1 ▾');
    await page.locator('#createPermutationSubmitBtn').click();
    assert.match(await page.locator('#appMessageDialogText').textContent(), /script for the sorting/);
    await page.locator('#appMessageDialogConfirm').click();

    // The AI writes it, also without the smart selection of songs
    await page.locator('#sortWish').fill('po naslovu');
    answer(byTitle(1));
    await page.locator('#askSortBtn').click();
    await status('Claude Code (haiku): 3 songs sorted, first: Avril');
    const request = fs.readFileSync(path.join(fixture.programs, 'request.txt'), 'utf8');
    for (const part of ['function sort(songs)', 'po naslovu', "wish for the order"]) assert.ok(request.includes(part), part);
    assert.doesNotMatch(request, /function select|already chosen/);
    await page.locator('#sortingName').fill('Naslov');
    await page.locator('#sortingName').blur();
    assert.equal(await button.textContent(), 'Naslov ▾');
    await shot(page, 'sorting');
    await page.locator('#createPermutationSubmitBtn').click();
    for (const title of ['Avril', 'Runaway', 'Žalostna']) {
        await plays(title);
        await page.locator('#nextBtn').click();
    }

    // A second one: pasted, incomplete (the left out song goes to the end) and general
    await open();
    await (await menu()).locator('button', { hasText: 'New sorting' }).click();
    assert.equal(await button.textContent(), 'Sorting 1 ▾');
    await page.locator('#sortingName').fill('naslov');
    await page.locator('#sortingName').blur();
    assert.equal(await button.textContent(), 'naslov 2 ▾', 'names stay different');
    await page.locator('#sortingName').fill('Obratno: Ž/A');
    await page.locator('#sortScript').fill('```js\nfunction sort(songs) { return songs.filter(song => !song.Title.startsWith("Avril")).sort((a, b) => b.Title.localeCompare(a.Title)); }\n```');
    await page.locator('#sortScript').blur();
    await status('3 songs sorted, first: Žalostna');
    await page.locator('#makeGeneralBtn').click();
    await until(() => fs.existsSync(path.join(general, 'Obratno_ Ž_A.json')), 'general file');
    assert.equal(await page.locator('#makeGeneralBtn').isVisible(), false);
    await page.locator('#sortingName').fill('Obratno');
    await page.locator('#sortWish').fill('od Ž do A');
    await page.locator('#sortWish').blur();
    await until(() => fs.readdirSync(general).join() === 'Obratno.json' && readJson(path.join(general, 'Obratno.json')).prompt === 'od Ž do A', 'renamed and changed');
    await page.locator('#createPermutationSubmitBtn').click();
    for (const title of ['Žalostna', 'Runaway', 'Avril']) {
        await plays(title);
        await page.locator('#nextBtn').click();
    }

    // Saved with the permutation; another permutation has only the general one
    await open();
    const saved = await exportAs('Mine.json');
    assert.equal(saved.random, false);
    assert.deepEqual(saved.sortings.map(({ name, id }) => [name, id === saved.sorting]), [['Naslov', false], ['Obratno', true]]);
    await load('Other');
    assert.equal(await random.isChecked(), true);
    await random.uncheck();
    assert.equal(await button.textContent(), 'Obratno ▾');
    let list = await menu();
    assert.deepEqual(await texts(list), ['Obratno', 'New sorting']);
    await page.keyboard.press('Escape');
    if (!await page.locator('#permutationModal').isVisible()) await open();
    // The general file counts where the permutation has only its copy
    await page.locator('#sortWish').fill('od zadnje do prve');
    await page.locator('#sortWish').blur();
    await until(() => readJson(path.join(general, 'Obratno.json')).prompt === 'od zadnje do prve', 'changed');
    await load('Mine');
    assert.equal(await random.isChecked(), false);
    assert.equal(await page.locator('#sortWish').inputValue(), 'od zadnje do prve');
    list = await menu();
    assert.deepEqual(await texts(list), ['Naslov', 'Obratno', 'New sorting']);
    assert.equal(await list.locator('.general').count(), 1);
    await shot(page, 'sorting-menu');

    // Removing: hiding is the default; it is needless when every copy is deleted
    let boxes = await removeRow(list, 'Obratno');
    assert.deepEqual(await boxes.allTextContents(), ['Delete it from the permutation "Mine"', 'Delete the general sorting (its file goes to the Recycle Bin)', 'Do not show it in the menu']);
    const state = () => page.locator('#removeItemList input').evaluateAll(items => items.map(item => `${item.checked}${item.disabled ? '!' : ''}`).join());
    assert.equal(await state(), 'false,false,true');
    await boxes.nth(2).click();
    assert.equal(await accept.isDisabled(), true);
    await boxes.nth(0).click();
    assert.equal(await state(), 'true,false,false');
    await boxes.nth(1).click();
    assert.equal(await state(), 'true,true,true!');
    await shot(page, 'remove');
    await boxes.nth(1).click();
    assert.equal(await state(), 'true,false,false');
    await boxes.nth(0).click();
    await boxes.nth(2).click();
    await accept.click();
    await until(() => readConfig(fixture).hiddenSortings?.length === 1, 'hidden');
    list = await menu();
    assert.deepEqual(await texts(list), ['Naslov', 'Show hidden (1)', 'New sorting']);
    await list.locator('button', { hasText: 'Show hidden' }).click();
    await list.locator('.hidden-item .item-icon').click();
    await page.waitForFunction(() => !document.querySelector('#sortingMenu .hidden-item'));
    assert.deepEqual(await texts(list), ['Naslov', 'Obratno', 'New sorting']);

    // Deleting both copies takes it from the file of the permutation too; the next one is chosen
    boxes = await removeRow(list, 'Obratno');
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await accept.click();
    await page.waitForFunction(() => document.getElementById('sortingBtn').textContent === 'Naslov ▾');
    assert.deepEqual([fs.readdirSync(general), fs.readdirSync(bin)], [[], ['Obratno.json']]);
    assert.deepEqual(readJson(path.join(folder, 'Mine.json')).sortings.map(({ name }) => name), ['Naslov']);
    boxes = await removeRow(await menu(), 'Naslov');
    assert.equal(await boxes.count(), 2);
    await boxes.nth(0).click();
    await accept.click();
    await page.waitForFunction(() => document.getElementById('randomCheck').checked);
    assert.equal(await page.locator('#sortPanel').isVisible(), false);
    assert.deepEqual(readJson(path.join(folder, 'Mine.json')).sortings, []);

    // The same for the permutations
    boxes = await removeRow(await menu('config'), 'Other');
    assert.equal(await boxes.count(), 2);
    await accept.click();
    await until(() => readConfig(fixture).hiddenPermutations?.join() === 'Other.json', 'hidden permutation');
    assert.deepEqual(await texts(list = await menu('config')), ['Mine', 'Show hidden (1)', 'Choose another file...']);
    assert.equal(fs.existsSync(path.join(folder, 'Other.json')), true);
    boxes = await removeRow(list, 'Mine');
    await boxes.nth(0).click();
    await accept.click();
    await until(() => !fs.existsSync(path.join(folder, 'Mine.json')), 'deleted permutation');
    assert.ok(fs.existsSync(path.join(bin, 'Mine.json')));
    await exportAs('Other.json'); // saved again: visible again
    assert.deepEqual(await texts(await menu('config')), ['Other', 'Choose another file...']);

    // In a low window everything can be reached; every text is translated
    await page.keyboard.press('Escape');
    await page.evaluate(() => i18n.setLanguage('sl'));
    if (!await page.locator('#permutationModal').isVisible()) await open();
    await random.uncheck();
    await page.locator('#smartCheck').check();
    await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(810, 560));
    await page.locator('#sortScript').scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await shot(page, 'low-both');
    const [script, footer] = [await page.locator('#sortScript').boundingBox(), await page.locator('#permutationModal .modal-footer').boundingBox()];
    assert.ok(script.y + script.height <= footer.y + 1 && footer.y + footer.height <= 560, `${JSON.stringify(script)} ${JSON.stringify(footer)}`);
    boxes = await removeRow(await menu(), 'Sortiranje 1');
    await shot(page, 'remove-sl');
    assert.deepEqual(await untranslated(page), []);
    await page.keyboard.press('Escape');

    // Files outside the folder are never deleted
    assert.match((await page.evaluate(file => window.electronAPI.trashConfig(file), path.join(fixture.app, 'Config.json'))).error, /does not belong/);
    assert.deepEqual(errors, []);
});

