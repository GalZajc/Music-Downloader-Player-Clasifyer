/* Search window (Ctrl+F). The audio player and the classifications stay in the main window;
   this module opens the window and passes messages between the two. */
const path = require('path');
const { BrowserWindow, ipcMain, screen } = require('electron');
const { ChannelAnalyzer } = require('./audioChannels');
const { statsFolders, loadSongTable, saveSongStats } = require('./songTable');
const { replaceThumbnail } = require('./thumbnails');

const WINDOW_SHARE = 0.92;          // part of the screen the window covers when it opens
const PLAYER_TIMEOUT_MS = 20000;

const appDir = __dirname;
let player = null;                  // main window
let search = null;
let icon;
let unsaved = false;
let closePlayerNext = false;        // the main window waits for the unsaved-changes answer
let songPaths = new Map();
let thumbnailDir = null;
let folders = null;                 // where the Song Stats tables are
let analyzer = null;

const waiting = new Map();
let lastRequest = 0;

const tellPlayer = message => {
    if (player && !player.isDestroyed()) player.webContents.send('search-request', message);
};
const tellSearch = (type, payload) => {
    if (search && !search.isDestroyed()) search.webContents.send('search-event', { type, payload });
};

/** Asks the main window for something and waits for its answer. */
function askPlayer(type, payload) {
    return new Promise((resolve, reject) => {
        const id = ++lastRequest;
        const timer = setTimeout(() => {
            waiting.delete(id);
            reject(new Error('The main window did not answer.'));
        }, PLAYER_TIMEOUT_MS);
        waiting.set(id, { resolve, reject, timer });
        tellPlayer({ id, type, payload });
    });
}

function openSearch() {
    if (search) {
        if (search.isMinimized()) search.restore();
        search.focus();
        tellSearch('focus');
        return;
    }
    const area = screen.getDisplayMatching(player.getBounds()).workArea;
    const width = Math.round(area.width * WINDOW_SHARE);
    const height = Math.round(area.height * WINDOW_SHARE);
    search = new BrowserWindow({
        width,
        height,
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round((area.height - height) / 2),
        backgroundColor: '#1a1a1a',
        icon,
        webPreferences: {
            preload: path.join(appDir, 'searchPreload.js'),
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    search.loadFile('search.html');

    search.on('close', event => {
        if (!unsaved) return;
        event.preventDefault();
        search.show();
        tellSearch('confirm-close');
    });
    search.webContents.on('render-process-gone', () => { unsaved = false; });
    search.on('closed', () => {
        search = null;
        unsaved = false;
        analyzer?.stop();
        if (closePlayerNext) player?.close();
    });
}

/** Connects a newly created main window. */
function attachSearch(mainWindow, options) {
    player = mainWindow;
    icon = options.icon;

    player.webContents.on('before-input-event', (event, input) => {
        const modifier = process.platform === 'darwin' ? input.meta : input.control;
        if (input.type !== 'keyDown' || !modifier || input.shift || input.alt || input.key.toLowerCase() !== 'f') return;
        event.preventDefault();
        openSearch();
    });
    player.on('close', event => {
        if (!search || !unsaved) return;
        event.preventDefault();
        closePlayerNext = true;
        search.close();
    });
    player.on('closed', () => {
        player = null;
        search?.destroy();
    });
}

// ------------------------------------------------------------------ messages from the main window
const fromPlayer = event => player && event.sender === player.webContents;
const fromSearch = event => search && event.sender === search.webContents;

ipcMain.on('search-reply', (event, { id, result, error }) => {
    const request = fromPlayer(event) && waiting.get(id);
    if (!request) return;
    waiting.delete(id);
    clearTimeout(request.timer);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
});
ipcMain.on('search-notify', (event, { type, payload }) => {
    if (fromPlayer(event)) tellSearch(type, payload);
});

// ------------------------------------------------------------------ messages from the search window
ipcMain.handle('search-load', async event => {
    if (!fromSearch(event)) return null;
    const library = JSON.parse(await askPlayer('library'));
    analyzer ??= new ChannelAnalyzer(path.join(appDir, 'audio_channels.json'),
        (id, channels) => tellSearch('channels', { id, channels }));
    songPaths = new Map(library.songs.map(song => [song.id, song.path]));
    thumbnailDir = library.thumbnailDirectory;
    folders = statsFolders(library.musicDirectory, appDir);
    return JSON.stringify(loadSongTable({
        library,
        folders,
        playlistFile: path.join(appDir, 'YouTube_Backup_Data', 'playlist_data.json'),
        channels: id => analyzer.known(id)
    }));
});

// Classifications belong to the CSV that is open in the main window and are also copied to the Song Stats tables.
ipcMain.handle('search-save', async (event, { classification, stats }) => {
    if (!fromSearch(event)) return null;
    const attempt = async save => {
        try {
            return { ok: true, result: await save() };
        } catch (error) {
            console.error('[Search] Save failed:', error);
            return { ok: false, error: error.message };
        }
    };
    const classified = Object.keys(classification).length ? await attempt(() => askPlayer('classify', classification)) : { ok: true };
    const stored = await attempt(() => saveSongStats(folders, { stats, classification: classified.ok ? classification : {} }));
    // A classification that did not reach every file stays marked as unsaved, so Save can be repeated.
    return { classification: classified.ok && !stored.ok ? stored : classified, stats: stored };
});

ipcMain.handle('search-thumbnail', (event, { id, image }) => {
    if (!fromSearch(event) || !songPaths.has(id) || !thumbnailDir) return { error: 'This song is not in the library.' };
    try {
        const file = replaceThumbnail(thumbnailDir, id, path.basename(songPaths.get(id)), image);
        tellPlayer({ type: 'thumbnail', payload: id });
        return { file };
    } catch (error) {
        console.error('[Search] Thumbnail not replaced:', error);
        return { error: error.message };
    }
});

ipcMain.on('search-player', (event, { type, payload }) => {
    if (fromSearch(event)) tellPlayer({ type, payload });
});
ipcMain.on('search-channels', (event, ids) => {
    if (fromSearch(event)) analyzer?.request(ids.filter(id => songPaths.has(id)).map(id => ({ id, path: songPaths.get(id) })));
});
ipcMain.on('search-unsaved', (event, value) => {
    if (fromSearch(event)) unsaved = !!value;
});
ipcMain.on('search-close', (event, close) => {
    if (!fromSearch(event)) return;
    if (close) search.close();
    else closePlayerNext = false;
});

module.exports = { attachSearch };
