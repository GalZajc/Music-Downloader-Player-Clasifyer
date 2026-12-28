/* Keyboard shortcuts of the main window and the search window. A binding looks like "Ctrl+KeyF". */
(() => {
    const ACTIONS = { // name: [description, default binding]
        search: ['Search songs', 'Ctrl+KeyF'],
        confirm: ['Confirm classification', 'Enter'],
        playPause: ['Play / Pause', 'Space'],
        seekBack: ['Back 5 seconds', 'ArrowLeft'],
        seekForward: ['Forward 5 seconds', 'ArrowRight'],
        previous: ['Previous song', ''],
        next: ['Next song', ''],
        download: ['Download music', 'Ctrl+KeyD'],
        permutation: ['Create permutation', 'Ctrl+KeyP'],
        mini: ['Miniplayer', 'KeyM'],
        fit: ['Fit the window to the columns', 'Shift+KeyM'],
        fitHeight: ['Fit the height to the longest column', 'Ctrl+Shift+KeyM']
    };
    const SIGNS = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Comma: ',', Period: '.' };
    const defaults = Object.fromEntries(Object.entries(ACTIONS).map(([name, [, binding]]) => [name, binding]));
    let bindings = { ...defaults };

    /** The pressed combination; an empty text while only Ctrl, Alt, Shift or Win is held. */
    function read(event) {
        if (/^(Control|Shift|Alt|Meta)/.test(event.code) || !event.code) return '';
        const key = /^[a-z]$/i.test(event.key) ? `Key${event.key.toUpperCase()}` : event.code.replace('NumpadEnter', 'Enter');
        return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key].filter(Boolean).join('+');
    }

    window.shortcuts = {
        ACTIONS,
        read,
        get all() { return { ...bindings }; },
        set(saved) {
            bindings = { ...defaults };
            for (const name of Object.keys(ACTIONS)) {
                if (typeof saved?.[name] === 'string') bindings[name] = saved[name];
            }
        },
        actionOf(event) {
            const binding = read(event);
            return binding && Object.keys(bindings).find(name => bindings[name] === binding);
        },
        /** While a text field is used, only combinations with Ctrl, Alt or Win are shortcuts. */
        allowedWhileTyping: event => event.ctrlKey || event.altKey || event.metaKey,
        label(name) {
            return bindings[name].split('+').map(part => part === 'Space' ? t('Space') : SIGNS[part] ?? part.replace(/^(Key|Digit)/, '')).join('+');
        }
    };
})();
