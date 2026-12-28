/* The three shapes of the main window: normal, miniplayer (player and picture) and picture only. */
const { BrowserWindow, ipcMain, screen } = require('electron');

const TITLE_BAR_HEIGHT = 32;            // --bar in styles.css
const PICTURE_WIDTH = 384;              // when it is opened for the first time
const PICTURE_MIN_WIDTH = 100;
const DRAG_THRESHOLD = 4;               // pixels; the same in miniPlayer.js
const DRAG_INTERVAL_MS = 8;

let window = null;
let mode = 'normal';
let normal = null;                      // { bounds, maximized } to return to
let corner = null;                      // top right corner of the small window, kept while the app runs
let pictureWidth = PICTURE_WIDTH;
let miniWidth = { given: 0, chosen: 0 }; // chosen: when the user changed it; kept while the app runs
let dragTimer = null;

/** Moves the rectangle inside the screen it is mostly on. */
function onScreen({ x, y, width, height }) {
    const { workArea: area } = screen.getDisplayMatching({ x, y, width, height });
    return {
        x: Math.max(area.x, Math.min(x, area.x + area.width - width)),
        y: Math.max(area.y, Math.min(y, area.y + area.height - height)),
        width,
        height
    };
}

function rememberPlace() {
    const bounds = window.getBounds();
    if (mode === 'normal') {
        normal = { bounds: window.getNormalBounds(), maximized: window.isMaximized() };
        return;
    }
    corner = { right: bounds.x + bounds.width, top: bounds.y };
    if (mode === 'picture') pictureWidth = bounds.width;
    else if (bounds.width !== miniWidth.given) miniWidth.chosen = bounds.width;
}

function place(width, height) {
    const start = corner ?? { right: normal.bounds.x + width, top: normal.bounds.y + TITLE_BAR_HEIGHT };
    window.setBounds(onScreen({ x: start.right - width, y: start.top, width, height }));
}

/** `size`: { width, minWidth, height } of the miniplayer or { ratio } of the picture. */
function setMode(next, size) {
    if (next === 'normal' && mode === 'normal') return;
    stopDrag();
    rememberPlace();
    window.setAspectRatio(0);
    window.setMinimumSize(0, 0);
    window.setMaximumSize(0, 0);
    if (next === 'normal') {
        window.setMaximizable(true);
        window.setBounds(normal.bounds);
        if (normal.maximized) window.maximize();
    } else {
        if (window.isMaximized()) window.unmaximize();
        window.setMaximizable(false);
        if (next === 'mini') {
            const minWidth = Math.ceil(size.minWidth);
            const width = Math.max(minWidth, miniWidth.chosen || Math.ceil(size.width));
            const height = Math.ceil(size.height);
            miniWidth.given = width;
            place(width, height);
            window.setMinimumSize(minWidth, height);
            window.setMaximumSize(10000, height);
        } else {
            place(pictureWidth, Math.round(pictureWidth / size.ratio));
            window.setMinimumSize(PICTURE_MIN_WIDTH, Math.round(PICTURE_MIN_WIDTH / size.ratio));
            window.setAspectRatio(size.ratio);
        }
    }
    mode = next;
}

// The page cannot use Windows' own dragging, which would swallow the clicks on the picture.
function startDrag() {
    stopDrag();
    const from = screen.getCursorScreenPoint();
    const bounds = window.getBounds();
    let moving = false;
    dragTimer = setInterval(() => {
        if (window.isDestroyed()) return stopDrag();
        const to = screen.getCursorScreenPoint();
        const x = to.x - from.x;
        const y = to.y - from.y;
        moving ||= Math.hypot(x, y) >= DRAG_THRESHOLD;
        if (moving) window.setBounds({ ...bounds, x: bounds.x + x, y: bounds.y + y });
    }, DRAG_INTERVAL_MS);
}

function stopDrag() {
    clearInterval(dragTimer);
    dragTimer = null;
}

const fromWindow = event => window && !window.isDestroyed() && event.sender === window.webContents;

ipcMain.handle('window-mode', (event, { mode: next, size }) => { if (fromWindow(event)) setMode(next, size); });
ipcMain.on('window-drag', (event, active) => {
    if (!fromWindow(event)) return;
    if (active && mode !== 'normal') startDrag();
    else stopDrag();
});

ipcMain.on('window-button', (event, button) => {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (button === 'minimize') target.minimize();
    else if (button === 'close') target.close();
    else if (button === 'restore') target.unmaximize();
    else target.maximize();
});
ipcMain.on('window-color', (event, color) => { if (fromWindow(event)) window.setBackgroundColor(color); });

/** Tells the page, which draws the window's buttons, when Maximize becomes Restore. */
function attachWindowButtons(target) {
    target.on('maximize', () => target.webContents.send('maximized', true));
    target.on('unmaximize', () => target.webContents.send('maximized', false));
}

/** Connects a newly created main window. */
function attachWindowModes(mainWindow) {
    window = mainWindow;
    attachWindowButtons(mainWindow);
    mode = 'normal';
    normal = corner = null;
}

module.exports = { attachWindowButtons, attachWindowModes, onScreen };
