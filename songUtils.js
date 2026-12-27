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

    const songUtils = Object.freeze({ bidirectionalMatch, formatTime, isThumbnail });
    if (typeof module !== 'undefined') module.exports = songUtils;
    else window.songUtils = songUtils;
})();
