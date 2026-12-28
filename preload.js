const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    selectDirectory: () => ipcRenderer.invoke('select-directory'),
    selectFile: (filters) => ipcRenderer.invoke('select-file', filters),
    readDir: (dirPath) => ipcRenderer.invoke('read-dir', dirPath),
    saveConfig: (config) => ipcRenderer.invoke('save-config', config),
    loadConfig: () => ipcRenderer.invoke('load-config'),
    saveCSV: (filePath, content) => ipcRenderer.invoke('save-csv', { filePath, content }),
    readFile: (filePath) => ipcRenderer.invoke('read-file', filePath),
    readPlaylistData: () => ipcRenderer.invoke('read-playlist-data'),
    getFileUrl: (filePath) => ipcRenderer.invoke('get-file-url', filePath),
    openPath: (filePath) => ipcRenderer.invoke('open-path', filePath),
    openExternal: (url) => ipcRenderer.invoke('open-external', url),
    showSaveDialog: (options) => ipcRenderer.invoke('show-save-dialog', options),
    resolveLnk: (lnkPath) => ipcRenderer.invoke('resolve-lnk', lnkPath),
    readPlaylists: (playlistDirPath) => ipcRenderer.invoke('read-playlists', playlistDirPath),
    getDuration: (filePath) => ipcRenderer.invoke('get-duration', filePath),
    getAudioPeak: (filePath) => ipcRenderer.invoke('get-audio-peak', filePath),
    // YouTube Backup APIs
    replacePlaylistFiles: (files) => ipcRenderer.invoke('replace-playlist-files', files),
    writeFile: (filePath, content) => ipcRenderer.invoke('write-file', { filePath, content }),
    readDirRecursive: (dirPath) => ipcRenderer.invoke('read-dir-recursive', dirPath),
    deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
    spawnYtDlp: (videoId, outputPath, baseFilename) => ipcRenderer.invoke('spawn-yt-dlp', { videoId, outputPath, baseFilename }),
    downloadThumbnail: (videoId, outputPath, baseFilename) => ipcRenderer.invoke('download-thumbnail', { videoId, outputPath, baseFilename }),
    getVideoInfo: (videoId) => ipcRenderer.invoke('get-video-info', videoId),
    getVideoDetails: (videoId, musicDirectory, lookUp) => ipcRenderer.invoke('get-video-details', { videoId, musicDirectory, lookUp }),
    fitWindowWidth: (width) => ipcRenderer.invoke('fit-window-width', width),
    fitWindowHeight: (height) => ipcRenderer.invoke('fit-window-height', height),
    setWindowColor: (color) => ipcRenderer.send('window-color', color),
    pressWindowButton: (button) => ipcRenderer.send('window-button', button),
    onMaximized: (callback) => ipcRenderer.on('maximized', (event, maximized) => callback(maximized)),
    setWindowMode: (mode, size) => ipcRenderer.invoke('window-mode', { mode, size }),
    dragWindow: (active) => ipcRenderer.send('window-drag', active),
    fileExists: (filePath) => ipcRenderer.invoke('file-exists', filePath),
    getAppPath: () => ipcRenderer.invoke('get-app-path'),
    // Portable-app helpers
    ensureDir: (dirPath) => ipcRenderer.invoke('ensure-dir', dirPath),
    removeDir: (dirPath) => ipcRenderer.invoke('remove-dir', dirPath),
    listSubdirs: (dirPath) => ipcRenderer.invoke('list-subdirs', dirPath),
    copyFile: (src, dest, overwrite) => ipcRenderer.invoke('copy-file', { src, dest, overwrite }),
    copyIntoDir: (src, dir) => ipcRenderer.invoke('copy-into-dir', { src, dir }),
    selectFileInDir: (options) => ipcRenderer.invoke('select-file-in-dir', options),
    // Saved and smart permutations
    listPermutationConfigs: (dir) => ipcRenderer.invoke('list-permutation-configs', dir),
    getSmartSongs: (library) => ipcRenderer.invoke('smart-songs', library),
    getSmartRequest: (request) => ipcRenderer.invoke('smart-request', request),
    listSortings: () => ipcRenderer.invoke('list-sortings'),
    saveSorting: (sorting) => ipcRenderer.invoke('save-sorting', sorting),
    trashConfig: (file) => ipcRenderer.invoke('trash-config', file),
    askAI: (program, request) => ipcRenderer.invoke('ai-ask', { program, request }),
    signInAI: (program) => ipcRenderer.invoke('ai-sign-in', program),
    cancelAI: () => ipcRenderer.send('ai-cancel'),
    // Search window
    openSearch: () => ipcRenderer.send('search-open'),
    notifySearch: (type, payload) => ipcRenderer.send('search-notify', { type, payload }),
    onSearchRequest: (handler) => ipcRenderer.on('search-request', async (event, { id, type, payload }) => {
        let reply;
        try {
            reply = { id, result: await handler(type, payload) };
        } catch (error) {
            reply = { id, error: error.message };
        }
        if (id) ipcRenderer.send('search-reply', reply); // player commands expect no answer
    }),
    // YouTube Data API
    fetchYtPlaylists: (apiKey, channel) => ipcRenderer.invoke('yt-api-fetch-playlists', { apiKey, channel }),
    isYtPlaylistSignedIn: () => ipcRenderer.invoke('yt-oauth-status'),
    signInYtPlaylistsWithGoogle: (chooseClient = false) => ipcRenderer.invoke('yt-oauth-import', { signInOnly: true, chooseClient }),
    fetchYtPlaylistsWithGoogle: () => ipcRenderer.invoke('yt-oauth-import'),
    cancelYtPlaylistSignIn: () => ipcRenderer.invoke('yt-oauth-cancel'),
    onYtApiProgress: (callback) => {
        const handler = (event, payload) => callback(payload);
        ipcRenderer.on('yt-api-progress', handler);
        return () => ipcRenderer.removeListener('yt-api-progress', handler);
    }
});

