const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const YTBackup = require('../ytBackup.js');

function fixture() {
    const status = {};
    const popup = { style: { display: 'none' } };
    const elements = {
        backupStatus: status,
        maxDownloads: { value: '1000' },
        startupScanModal: popup,
        startupProgressBar: { style: {} },
        startupProgressText: {},
        startupStatus: {},
    };
    const document = {
        addEventListener() {},
        getElementById: id => elements[id] || null,
        querySelectorAll: selector => selector.includes('perm_Genre_')
            ? [{ id: 'perm_Genre_Unclassified', dataset: { value: 'Unclassified' } }] : [],
    };
    const window = {
        appDialogs: { alert() { throw new Error('Unexpected alert'); } },
        electronAPI: {},
    };
    const audio = new Set();
    const attempts = new Map();
    const analysis = [];
    global.document = document;
    global.window = window;
    const silentConsole = { log() {}, warn() {}, error() {} };

    const backup = new YTBackup('/app');
    backup.settings.delay_between_downloads = '0';
    backup.syncDownloadsWithDisk = async () => {};
    backup.detectManuallyDeletedFiles = async () => {};
    backup.checkExistingAudio = async ids => Object.fromEntries(ids.map(id => [id, { has_audio: false }]));
    backup.saveTrackingData = async () => {};
    const playlistDataRef = { current: null };
    backup.generatePlaylistData = async playlists => { playlistDataRef.current = playlists; };
    Object.assign(window.electronAPI, {
        notifySearch() {},
        getVideoInfo: async id => ({ success: true, title: id }),
        spawnYtDlp: async (id, dir, base) => {
            const count = (attempts.get(id) || 0) + 1;
            attempts.set(id, count);
            if (id === 'always_fail' || (id === 'heals_later' && count < 4)) return { success: false };
            audio.add(base + '.mp3');
            return { success: true };
        },
        downloadThumbnail: async () => ({ success: true }),
        readDir: async dir => dir === '/test/Music' ? [...audio] : [],
        readPlaylistData: async () => playlistDataRef.current,
        getDuration: async file => {
            assert.equal(popup.style.display, 'block');
            analysis.push(['duration', file]);
            return 93;
        },
        getAudioPeak: async file => {
            assert.equal(popup.style.display, 'block');
            analysis.push(['peak', file]);
            return 0.75;
        },
        saveConfig: async () => {},
    });

    const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
    const Player = vm.runInNewContext(source + '\nMP3CategoryPlayer', { window, document, console: silentConsole, t: text => text, setText: (element, ...parts) => { element.textContent = parts.join(' '); } });
    const app = Object.assign(Object.create(Player.prototype), {
        musicDirectory: '/test/Music',
        allSongNames: [],
        allPlaylists: [],
        classificationColumns: [{ name: 'Genre', values: ['Jazz'] }],
        classifiedSongs: {},
        songDurations: {},
        songPeaks: {},
        config: {},
        selectedPlaylists: null,
        selectedSongs: null,
        smartPermutation: { enabled: false },
        sortings: { random: true },
        updateStats() {},
        closePermutationModal() {},
        playCurrentSong() { this.playCount = (this.playCount || 0) + 1; },
    });

    return { backup, app, attempts, audio, analysis, window, status, popup };
}

test('retries only new failures and makes the recovered audio immediately usable in an unclassified playlist permutation', async () => {
    const { backup, app, attempts, analysis, status, popup } = fixture();
    backup.unavailableVideos.add('old_failure');
    const playlists = { pl: { title: 'Test', video_ids: ['heals_later', 'always_fail', 'old_failure'] } };
    backup.playlists = { ...playlists, unselected: { title: 'Private fixture', video_ids: [] } };
    const result = await app.runBackupDownload(backup, playlists);
    assert.deepEqual(Object.keys(await window.electronAPI.readPlaylistData()).sort(), ['pl', 'unselected']);

    assert.equal(result.completed, 1);
    assert.equal(result.failed, 1);
    assert.equal(result.skipped, 1);
    assert.deepEqual([...attempts], [['heals_later', 4], ['always_fail', 4]]);
    assert.deepEqual([...backup.unavailableVideos], ['old_failure', 'always_fail']);
    assert.deepEqual(analysis, [
        ['duration', '/test/Music/heals_later-(heals_later).mp3'],
        ['peak', '/test/Music/heals_later-(heals_later).mp3'],
    ]);
    assert.equal(popup.style.display, 'none');
    assert.match(status.textContent, /^Complete!/);
    assert.equal(app.songDurations.heals_later, 93);
    assert.equal(app.songPeaks.heals_later, 0.75);
    assert.equal(app.classifiedSongs.heals_later, undefined);
    assert.equal(app.unclassifiedSongs[0], 'heals_later-(heals_later).mp3');
    assert.equal(app.playCount, undefined);

    app.selectedPlaylists = new Set(['pl']);
    await app.createPermutation();
    assert.equal(app.songPermutation[0], 'heals_later-(heals_later).mp3');
});

test('manual retry is preserved and retries only the thumbnail if audio is on disk', async () => {
    const { backup, app, attempts, window, analysis } = fixture();
    backup.unavailableVideos.add('manual_test');
    let thumbnails = 0;
    window.electronAPI.downloadThumbnail = async () => ({ success: ++thumbnails === 3 });

    const result = await app.runBackupDownload(backup, ['manual_test'], true);
    assert.equal(result.completed, 1);
    assert.equal(attempts.get('manual_test'), 1);
    assert.equal(thumbnails, 3);
    assert.equal(backup.unavailableVideos.has('manual_test'), false);
    assert.equal(analysis.length, 2);
});

test('stopping after an attempted item stops retries and does not mark unattempted items unavailable', async () => {
    const { backup, app, attempts, window, analysis } = fixture();
    window.electronAPI.spawnYtDlp = async id => {
        attempts.set(id, 1);
        backup.stopDownload();
        return { success: false };
    };

    const result = await app.runBackupDownload(backup, ['first_test1', 'unattempted'], true);
    assert.equal(result.stopped, true);
    assert.deepEqual([...attempts], [['first_test1', 1]]);
    assert.equal(backup.unavailableVideos.size, 0);
    assert.equal(analysis.length, 0);
});

test('Retry Selected for an earlier thumbnail-only failure preserves the existing audio file', async () => {
    const { backup, app, attempts, audio, window } = fixture();
    audio.add('Existing title-(manual_test).mp3');
    backup.unavailableVideos.add('manual_test');
    delete backup.checkExistingAudio; // Use the real disk inspection entry point.
    window.electronAPI.readDirRecursive = async dir => dir === '/test/Music'
        ? ['C:\\Test\\Music\\Existing title-(manual_test).mp3'] : [];
    window.electronAPI.downloadThumbnail = async (_id, _folder, baseFilename) => {
        assert.equal(baseFilename, 'Existing title-(manual_test)');
        return { success: true };
    };
    const result = await app.runBackupDownload(backup, ['manual_test'], true);
    assert.equal(result.completed, 1);
    assert.equal(attempts.size, 0);
    assert.equal(backup.unavailableVideos.has('manual_test'), false);
});

test('the cookie assistant can resume the current item after upload', async () => {
    const { backup, app, window } = fixture();
    const modal = { style: { display: 'none' } };
    const getElement = document.getElementById;
    document.getElementById = id => id === 'cookieModal' ? modal : getElement(id);
    let loggedIn = false;
    window.electronAPI.getVideoInfo = async () => loggedIn
        ? { success: true, title: 'Test' } : { success: false, error: 'Confirm your age' };
    const promise = app.runBackupDownload(backup, ['cookie_test'], true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(backup.pauseRequested, true);
    assert.equal(modal.style.display, 'flex');
    loggedIn = true;
    backup.finishCookiePrompt(true);
    const result = await promise;
    assert.equal(result.completed, 1);
    assert.equal(backup.pauseRequested, false);
    assert.equal(modal.style.display, 'none');
});
