const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('searchAPI', {
    loadTable: () => ipcRenderer.invoke('search-load'),
    save: (changes) => ipcRenderer.invoke('search-save', changes),
    replaceThumbnail: (id, image) => ipcRenderer.invoke('search-thumbnail', { id, image }),
    player: (type, payload) => ipcRenderer.send('search-player', { type, payload }),
    requestChannels: (ids) => ipcRenderer.send('search-channels', ids),
    setUnsaved: (value) => ipcRenderer.send('search-unsaved', value),
    answerClose: (close) => ipcRenderer.send('search-close', close),
    pressWindowButton: (button) => ipcRenderer.send('window-button', button),
    onMaximized: (callback) => ipcRenderer.on('maximized', (_event, maximized) => callback(maximized)),
    onEvent: (callback) => ipcRenderer.on('search-event', (_event, { type, payload }) => callback(type, payload))
});
