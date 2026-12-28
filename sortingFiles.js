/* General sortings: each is a JSON file { id, name, prompt, script }, so every permutation can use it. Runs in the main process. */
const fs = require('fs');
const path = require('path');

const FOLDER = path.join('Saved Permutation Configs', 'Sortings');

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function fileName(name) {
    const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 100).replace(/[. ]+$/, '');
    return !safe || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(safe) ? `${safe}_` : safe;
}

/** A sorting without an ID, or with the same one as another file, was copied by hand; its file name stands in. */
function listSortings(appDir) {
    const dir = path.join(appDir, FOLDER);
    const ids = new Set();
    const found = [];
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).sort((a, b) => a.localeCompare(b)) : []) {
        if (!/\.json$/i.test(name)) continue;
        try {
            const file = path.join(dir, name);
            const data = JSON.parse(fs.readFileSync(file, 'utf8'));
            if (typeof data.script !== 'string') continue;
            const id = data.id && !ids.has(data.id) ? data.id : name;
            ids.add(id);
            found.push({ id, name: String(data.name || path.parse(name).name), prompt: String(data.prompt ?? ''), script: data.script, path: file });
        } catch { /* damaged or another kind of file */ }
    }
    return found;
}

/** Writes the sorting; `path` is its earlier file, which goes away when the name changed. Returns the path of the file. */
function saveSorting(appDir, { path: earlier, id, name, prompt, script }) {
    const dir = path.join(appDir, FOLDER);
    fs.mkdirSync(dir, { recursive: true });
    if (earlier && !samePath(path.dirname(earlier), dir)) throw new Error('This file is not in the folder of the sortings.');
    const base = fileName(name);
    let file = path.join(dir, `${base}.json`);
    for (let i = 2; fs.existsSync(file) && !(earlier && samePath(file, earlier)); i++) file = path.join(dir, `${base} ${i}.json`);
    fs.writeFileSync(file, JSON.stringify({ id, name, prompt, script }, null, 2));
    if (earlier && !samePath(file, earlier)) fs.rmSync(earlier, { force: true });
    return file;
}

module.exports = { listSortings, saveSorting };
