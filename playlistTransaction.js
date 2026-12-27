const fs = require('fs');
const path = require('path');

// A same-volume directory swap avoids disturbing the live set during CSV
// writes. The previous directory is retained to recover playlists missing
// from an intentionally narrower import (e.g. a public-only API sync).
function replacePlaylistFiles(dir, files, io = fs) {
    if (!Array.isArray(files) || files.length < 2) {
        throw new Error('A replacement needs a playlist index and at least one playlist CSV.');
    }
    const names = new Set();
    for (const file of files) {
        const name = file?.name;
        if (typeof name !== 'string' || !/\.csv$/i.test(name)
            || /[<>:"/\\|?*\x00-\x1f]/.test(name)
            || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])\s*\./i.test(name)
            || names.has(name.toLowerCase())
            || typeof file.content !== 'string' || !file.content.length) {
            throw new Error('The replacement contains an invalid or duplicate CSV file.');
        }
        names.add(name.toLowerCase());
    }

    let current;
    try {
        current = io.lstatSync(dir);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }
    if (current && !current.isDirectory()) throw new Error('The playlist location is not a regular directory.');

    const stage = io.mkdtempSync(path.join(path.dirname(dir), '.playlist-replace-'));
    const next = path.join(stage, 'new');
    const previous = path.join(stage, 'previous');
    let keepStage = false;

    try {
        io.mkdirSync(next);
        let removed = 0;
        if (current) {
            for (const entry of io.readdirSync(dir, { withFileTypes: true })) {
                if (entry.isFile() && /\.csv$/i.test(entry.name)) {
                    removed++;
                    continue;
                }
                io.cpSync(path.join(dir, entry.name), path.join(next, entry.name), {
                    recursive: true, verbatimSymlinks: true, force: false, errorOnExist: true
                });
            }
        }

        for (const { name, content } of files) {
            io.writeFileSync(path.join(next, name), content, { encoding: 'utf8', flag: 'wx' });
        }

        if (current) io.renameSync(dir, previous);
        try {
            io.renameSync(next, dir);
        } catch (error) {
            if (current) {
                try {
                    io.renameSync(previous, dir);
                } catch (restoreError) {
                    keepStage = true;
                    throw new Error(`Could not publish or restore the playlist files. Your previous files are at "${previous}". ${restoreError.message}`);
                }
            }
            throw error;
        }

        // If a verified old set exists, retain it as an on-disk recovery copy.
        keepStage = removed > 0;
        return { removed, backupPath: keepStage ? previous : null };
    } finally {
        if (!keepStage) {
            try {
                io.rmSync(stage, { recursive: true, force: true });
            } catch (error) {
                // Cleanup failure must not mask a successful publication or the
                // original error. The staging folder can safely be left behind.
                console.warn('Could not clean up playlist staging folder:', error.message);
            }
        }
    }
}

module.exports = { replacePlaylistFiles };
