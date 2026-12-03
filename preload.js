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
    writeFile: (filePath, content) => ipcRenderer.invoke('write-file', { filePath, content }),
    readDirRecursive: (dirPath) => ipcRenderer.invoke('read-dir-recursive', dirPath),
    deleteFile: (filePath) => ipcRenderer.invoke('delete-file', filePath),
    spawnYtDlp: (videoId, outputPath, baseFilename) => ipcRenderer.invoke('spawn-yt-dlp', { videoId, outputPath, baseFilename }),
    downloadThumbnail: (videoId, outputPath, baseFilename) => ipcRenderer.invoke('download-thumbnail', { videoId, outputPath, baseFilename }),
    getVideoInfo: (videoId) => ipcRenderer.invoke('get-video-info', videoId),
    fileExists: (filePath) => ipcRenderer.invoke('file-exists', filePath),
    getAppPath: () => ipcRenderer.invoke('get-app-path'),
    // Portable-app helpers
    ensureDir: (dirPath) => ipcRenderer.invoke('ensure-dir', dirPath),
    removeDir: (dirPath) => ipcRenderer.invoke('remove-dir', dirPath),
    listSubdirs: (dirPath) => ipcRenderer.invoke('list-subdirs', dirPath),
    copyFile: (src, dest, overwrite) => ipcRenderer.invoke('copy-file', { src, dest, overwrite }),
    copyIntoDir: (src, dir) => ipcRenderer.invoke('copy-into-dir', { src, dir }),
    selectFileInDir: (options) => ipcRenderer.invoke('select-file-in-dir', options),
    // YouTube Data API
    fetchYtPlaylists: (apiKey, channel) => ipcRenderer.invoke('yt-api-fetch-playlists', { apiKey, channel }),
    onYtApiProgress: (callback) => {
        const handler = (event, payload) => callback(payload);
        ipcRenderer.on('yt-api-progress', handler);
        return () => ipcRenderer.removeListener('yt-api-progress', handler);
    }
});

