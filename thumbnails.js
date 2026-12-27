/* Thumbnail files: finding them and replacing one while keeping the old picture. Runs in the main process. */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { isThumbnail } = require('./songUtils');

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);

const withoutExtension = file => file.replace(/\.[^.]+$/, '');

/** Song id -> file name. Songs that are not from YouTube use their file name as the id. */
function readThumbnails(dir) {
    const thumbnails = new Map();
    let files = [];
    try { files = fs.readdirSync(dir); } catch { /* No thumbnails yet: the placeholder is shown. */ }
    for (const file of files) {
        if (!isThumbnail(file)) continue;
        const id = file.match(/\(([\w-]{11})\)\.[^.]+$/)?.[1] ?? withoutExtension(file);
        if (!thumbnails.has(id)) thumbnails.set(id, file);
    }
    return thumbnails;
}

/** Stores `image` (PNG) as the song's thumbnail; the old picture is renamed to "... (backup).png". */
function replaceThumbnail(dir, id, songFile, image) {
    if (!PNG_SIGNATURE.equals(Buffer.from(image).subarray(0, PNG_SIGNATURE.length))) throw new Error('This is not a PNG image.');
    fs.mkdirSync(dir, { recursive: true });
    const current = readThumbnails(dir).get(id);
    const base = withoutExtension(current ?? songFile);
    const name = `${base}.png`;
    const temp = path.join(dir, `${name}.${randomUUID()}.tmp`);
    const renamed = [];
    try {
        fs.writeFileSync(temp, image, { flag: 'wx' });
        for (const file of new Set([current ?? name, name])) {
            const old = path.join(dir, file);
            if (!fs.existsSync(old)) continue;
            const backup = number => path.join(dir, `${base} (backup${number > 1 ? ` ${number}` : ''})${path.extname(file)}`);
            let number = 1;
            while (fs.existsSync(backup(number))) number++;
            fs.renameSync(old, backup(number));
            renamed.push([backup(number), old]);
        }
        fs.renameSync(temp, path.join(dir, name));
    } catch (error) {
        for (const [backup, old] of renamed) fs.renameSync(backup, old);
        fs.rmSync(temp, { force: true });
        throw error;
    }
    return name;
}

module.exports = { readThumbnails, replaceThumbnail };
