/* Miniplayer: only the player and a picture, or, after a double click on the picture, only the picture. */
function createMiniPlayer({ getPictureUrl, getRatio, togglePlay, seek, onNormal }) {
    const DRAG_THRESHOLD = 4;           // pixels; the same in windowModes.js
    const FALLBACK = 'placeholder.png';

    const box = document.getElementById('miniPicture');
    const image = box.querySelector('img');
    const line = document.getElementById('pictureTimeline');
    const player = document.querySelector('.player-group');
    let mode = 'normal';
    let pictureRun = 0;

    async function loadPicture() {
        const run = ++pictureRun;
        const url = await getPictureUrl() ?? FALLBACK;
        for (const source of [url, FALLBACK]) {
            const next = new Image();
            next.src = source;
            try {
                await next.decode();
            } catch {
                continue; // missing or damaged
            }
            if (run !== pictureRun) return;
            image.src = next.src;
            return;
        }
    }

    async function setMode(next) {
        if (next === mode) return;
        mode = next;
        if (next === 'mini' && (document.body.dataset.mode ?? 'normal') === 'normal') miniSize = measure();
        if (next !== 'normal') await loadPicture();
        if (mode !== next) return; // changed again meanwhile

        document.body.dataset.mode = next;
        await window.electronAPI.setWindowMode(next, next === 'mini' ? miniSize : { ratio: getRatio() });
        if (next === 'normal') onNormal();
    }

    let miniSize;
    /** The player keeps its content without the box around it; the picture is as high as that. */
    function measure() {
        const { width, height: boxHeight } = player.getBoundingClientRect();
        const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = getComputedStyle(player);
        const height = [paddingTop, paddingBottom, borderTopWidth, borderBottomWidth].reduce((rest, edge) => rest - parseFloat(edge), boxHeight);
        const gap = parseFloat(getComputedStyle(document.querySelector('.app-layout')).columnGap);
        const columns = parseFloat(document.body.style.getPropertyValue('--columns-width')) || width;
        const pictureWidth = Math.round(height * getRatio());
        box.style.setProperty('--mini-picture-width', `${pictureWidth}px`);
        const around = pictureWidth + 3 * gap;
        const controls = player.querySelector('.control-section-inner');
        const controlsWidth = controls.lastElementChild.getBoundingClientRect().right - controls.getBoundingClientRect().left;
        return { width: Math.min(width, columns) + around, minWidth: controlsWidth + around, height: height + 2 * gap };
    }

    // Dragging moves the window, a click plays or pauses, a double click changes the shape
    let pressed = null;
    document.addEventListener('pointerdown', event => {
        if (mode === 'normal' || event.button !== 0 || event.target.closest('button, input, label')) return;
        pressed = { x: event.screenX, y: event.screenY, moved: false };
        event.target.setPointerCapture(event.pointerId);
        window.electronAPI.dragWindow(true);
    });
    document.addEventListener('pointermove', event => {
        if (pressed) pressed.moved ||= Math.hypot(event.screenX - pressed.x, event.screenY - pressed.y) >= DRAG_THRESHOLD;
    });
    for (const type of ['pointerup', 'pointercancel']) {
        document.addEventListener(type, () => { if (pressed) window.electronAPI.dragWindow(false); });
    }
    box.addEventListener('click', event => {
        const moved = pressed?.moved;
        pressed = null;
        if (moved || event.target === line) return;
        togglePlay(); // the second click of a double click undoes the first one
        if (event.detail === 2) void setMode(mode === 'picture' ? 'mini' : 'picture');
    });
    image.addEventListener('dragstart', event => event.preventDefault());

    line.addEventListener('input', () => {
        songUtils.showPosition(line, line.value);
        seek(line.value / 100);
    });
    line.addEventListener('change', () => line.blur());

    // Dialogs need the whole window
    new MutationObserver(() => {
        if (mode === 'normal') return;
        const open = document.querySelector('dialog[open]')
            || [...document.querySelectorAll('.modal')].some(modal => modal.style.display && modal.style.display !== 'none');
        if (open) void setMode('normal');
    }).observe(document.body, { subtree: true, attributeFilter: ['style', 'open'] });

    return {
        get active() { return mode !== 'normal'; },
        toggle: () => setMode(mode === 'normal' ? 'mini' : 'normal'),
        showTime(percent) {
            songUtils.showPosition(line, percent);
        },
        /** Another song or another picture of the same one. */
        refresh() {
            if (mode !== 'normal') void loadPicture();
        }
    };
}
