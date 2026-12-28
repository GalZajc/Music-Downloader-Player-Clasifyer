/* Helpers shared by the main window and the search window. */
(() => {
    // Bidirectional wildcard search: "_" in the query OR in the target matches any character.
    function bidirectionalMatch(query, target) {
        if (!query) return true;
        if (!target) return false;
        const q = query.toLowerCase();
        const t = target.toLowerCase();

        for (let o = 0; o <= t.length - q.length; o++) {
            let i = 0;
            while (i < q.length && (q[i] === '_' || t[o + i] === '_' || q[i] === t[o + i])) i++;
            if (i === q.length) return true;
        }
        return false;
    }

    function formatTime(seconds) {
        if (isNaN(seconds)) return '0:00';
        const mins = Math.floor(seconds / 60);
        const secs = Math.floor(seconds % 60);
        return `${mins}:${secs.toString().padStart(2, '0')}`;
    }

    /** Pictures replaced in the search window stay next to the new ones as "... (backup).png". */
    const isThumbnail = file => /\.(png|jpe?g|webp)$/i.test(file) && !/ \(backup( \d+)?\)\.[^.]+$/i.test(file);

    /** A control clicked with the mouse gives the keyboard back, so shortcuts keep working and no focus ring stays on it. */
    function releaseFocusAfterClick() {
        document.addEventListener('click', event => {
            if (!event.detail) return; // pressed with the keyboard
            const clicked = event.target.closest('button, input, label');
            const control = clicked?.control ?? clicked;
            setTimeout(() => { // a label focuses its control after the click
                if (control && control === document.activeElement && control.matches('button, [type="checkbox"], [type="radio"]')) control.blur();
            });
        }, true);
    }

    /** Shades from 0 (black) to 1 (white) of the window and of the boxes on it. Returns them as colours. */
    function applyShades(window, box) {
        const colors = {};
        for (const [name, shade] of Object.entries({ window, box })) {
            const channel = Math.round(shade * 255).toString(16).padStart(2, '0');
            colors[name] = `#${channel.repeat(3)}`;
            colors[`on-${name}`] = shade < 0.45 ? '#e0e0e0' : '#1a1a1a'; // text on it
        }
        for (const [name, color] of Object.entries(colors)) document.documentElement.style.setProperty(`--${name}`, color);
        document.documentElement.classList.toggle('light-window', window >= 0.45);
        return colors;
    }

    /** Moves a timeline to `percent`; styles.css draws the played part from --played. */
    function showPosition(timeline, percent) {
        timeline.value = percent;
        timeline.style.setProperty('--played', `${timeline.value}%`);
    }

    const songUtils = Object.freeze({ applyShades, bidirectionalMatch, formatTime, isThumbnail, releaseFocusAfterClick, showPosition });
    if (typeof module !== 'undefined') module.exports = songUtils;
    else window.songUtils = songUtils;
})();
