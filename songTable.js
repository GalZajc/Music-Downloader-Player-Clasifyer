/* Data behind the search window: joins the player's library with the Song Stats project
   and writes edited values back to the files they came from. A copy of the Song Stats tables stays
   inside this app, so everything also works on a computer without that project.
   Runs in the main process. */
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { pathToFileURL } = require('url');
const { readThumbnails } = require('./thumbnails');

// ------------------------------------------------------------------ settings
const STATS_DIR_NAME = 'Song Stats';                         // the project next to the folder that holds Audio/Thumbnails, and the copy in this app
const ENRICHED_FILE = 'song_classifications_enriched.csv';
const ALBUM_FILE = 'album_match_audit.csv';
const CLASSIFICATION_COPIES = ['song_classifications.csv', 'song_metadata_base.csv']; // Song Stats rebuilds its tables from these
const EDITS_FILE = 'manual_edits.json';                      // every hand-made value: { videoId: { column: { value, edited } } }
const MANUAL_ORIGIN = 'ročni vnos';                          // written as the source of a hand-made date

const CLASSIFICATION_WIDTH = 128;
const YES_NO = [{ value: '1', label: 'Yes' }, { value: '0', label: 'No' }];

// Facts about the file or the video. Never editable.
const INFO_COLUMNS = [
    { key: 'duration', label: 'Duration', width: 60, type: 'duration' },
    { key: 'playlists', label: 'Playlists', width: 220, type: 'list' },
    { key: 'peak', label: 'Max volume', width: 76, type: 'decibel' },
    { key: 'channels', label: 'Stereo/Mono', width: 80, type: 'text' }
].map(column => ({ ...column, group: 'info', locked: true }));

// Researched values from Song Stats; they may be wrong, so they are editable unless locked.
const STATS_COLUMNS = [
    { key: 'Artist', label: 'Artist', width: 140 },
    { key: 'Original_Artist', label: 'Original artist', width: 140 },
    { key: 'Collaborators', label: 'Collaborators', width: 150 },
    { key: 'Kind', label: 'Kind', width: 76, options: ['original', 'cover', 'unknown', 'other'], custom: true },
    { key: 'Live_Performance', label: 'Live', width: 50, options: YES_NO },
    { key: 'Date', label: 'Version date', width: 84, type: 'date' },
    { key: 'Original_Date', label: 'Original date', width: 84, type: 'date' },
    { key: 'Album', label: 'Album', width: 150, file: ALBUM_FILE },
    { key: 'Track', label: 'Album track', width: 150, file: ALBUM_FILE },
    { key: 'Published', label: 'Published', width: 80, locked: true },
    { key: 'Channel', label: 'YouTube channel', width: 140, locked: true },
    { key: 'Review', label: 'Review', width: 80, options: ['supported', 'corrected', 'uncertain'], custom: true },
    { key: 'Check', label: 'To check', width: 200, locked: true },
    { key: 'Date_Basis', label: 'Version date from', width: 120 },
    { key: 'Date_Source', label: 'Version date source', width: 180 },
    { key: 'Original_Basis', label: 'Original date from', width: 120 },
    { key: 'Original_Source', label: 'Original date source', width: 180 },
    { key: 'Classification', label: 'Kind from', width: 130 },
    { key: 'Classification_Source', label: 'Kind source', width: 180 },
    { key: 'Review_Source', label: 'Review source', width: 180 },
    { key: 'Performance_Source', label: 'Performers source', width: 180 },
    { key: 'Separate_Performances', label: 'Separate performances', width: 126, options: YES_NO }
].map(column => ({ type: 'text', file: ENRICHED_FILE, ...column, group: 'stats' }));

const statsColumn = new Map(STATS_COLUMNS.map(column => [column.key, column]));

// ------------------------------------------------------------------ CSV
/** Parses CSV and remembers where each record sits in the text, so untouched rows can be kept as they are. */
function parseCsv(text) {
    const records = [];
    const length = text.length;
    let pos = text.charCodeAt(0) === 0xFEFF ? 1 : 0;

    while (pos < length) {
        const start = pos;
        const fields = [];
        for (;;) {
            let value = '';
            if (text[pos] === '"') {
                pos++;
                for (;;) {
                    const quote = text.indexOf('"', pos);
                    if (quote === -1) throw new Error('Unterminated quote in CSV');
                    value += text.slice(pos, quote);
                    pos = quote + 1;
                    if (text[pos] !== '"') break;
                    value += '"';
                    pos++;
                }
            }
            const from = pos;
            while (pos < length && text[pos] !== ',' && text[pos] !== '\n' && text[pos] !== '\r') pos++;
            fields.push(value + text.slice(from, pos));
            if (text[pos] !== ',') break;
            pos++;
        }
        const end = pos;
        if (text[pos] === '\r') pos++;
        if (text[pos] === '\n') pos++;
        if (fields.length > 1 || fields[0]) records.push({ fields, start, end });
    }
    return { header: records.length ? records[0].fields : [], rows: records.slice(1) };
}

const csvField = value => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

function readTable(file) {
    let text;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
    const { header, rows } = parseCsv(text);
    const idIndex = header.indexOf('video_id');
    if (idIndex === -1) throw new Error(`${path.basename(file)} has no video_id column.`);
    return { text, header, byId: new Map(rows.map(record => [record.fields[idIndex], record])) };
}

/** One table row as { column: value }; an empty object when the table does not have it. */
function rowValues(table, id) {
    const record = table?.byId.get(id);
    return record ? Object.fromEntries(table.header.map((name, i) => [name, record.fields[i] ?? ''])) : {};
}

/** Rewrites only the given rows; every other byte of the file stays the same. */
function patchTable(table, changedRows) {
    const changed = [...changedRows].map(([id, values]) => ({ values, record: table.byId.get(id) }))
        .sort((a, b) => a.record.start - b.record.start);
    let text = '';
    let pos = 0;
    for (const { values, record } of changed) {
        text += table.text.slice(pos, record.start) + table.header.map(name => csvField(values[name] ?? '')).join(',');
        pos = record.end;
    }
    return text + table.text.slice(pos);
}

// ------------------------------------------------------------------ hand-made values
function readEdits(dir) {
    try {
        return JSON.parse(fs.readFileSync(path.join(dir, EDITS_FILE), 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT') return {};
        throw new Error(`${EDITS_FILE} could not be read: ${error.message}`);
    }
}

/** Hand-made values from all folders. The newer one wins, so work from two computers comes together. */
function mergeEdits(folders) {
    const merged = {};
    for (const [id, values] of folders.flatMap(dir => Object.entries(readEdits(dir)))) {
        const known = merged[id] ??= {};
        for (const [key, edit] of Object.entries(values)) {
            if (!known[key] || known[key].edited < edit.edited) known[key] = edit;
        }
    }
    return merged;
}

function isValidDate(value) {
    if (!value) return true;
    if (!/^\d{4}(-\d\d(-\d\d)?)?$/.test(value)) return false;
    const full = (value + '-01-01').slice(0, 10);
    const date = new Date(full + 'T00:00:00Z');
    return !isNaN(date) && date.toISOString().slice(0, 10) === full;
}

/** One song's hand-made values that belong to the given table, as { column: value }. */
const editsForFile = (edits, file) => Object.fromEntries(Object.entries(edits ?? {})
    .filter(([key]) => statsColumn.get(key)?.file === file).map(([key, edit]) => [key, edit.value]));

/** Applies hand-made values to a researched row and refreshes what recheck.py derives from them. */
function applyEnrichedEdits(row, edits) {
    if (Object.keys(edits).length === 0) return row;
    const out = { ...row, ...edits };
    for (const [date, year, basis, source] of [
        ['Date', 'Year', 'Date_Basis', 'Date_Source'],
        ['Original_Date', 'Original_Year', 'Original_Basis', 'Original_Source']
    ]) {
        if (edits[date] === undefined) continue;
        const origin = out[date] ? MANUAL_ORIGIN : '';
        out[year] = out[date].slice(0, 4);
        if (edits[basis] === undefined) out[basis] = origin;
        if (edits[source] === undefined) out[source] = origin;
    }
    if (edits.Review === undefined) out.Review = 'corrected';

    const { Date: date = '', Published: published = '', Original_Date: original = '', Kind: kind = '' } = out;
    const basis = out.Date_Basis ?? '';
    out.Cover_Date = kind === 'cover' ? date : '';
    out.Timeline_Date = date && date.length < 10 && published.startsWith(date) ? published : date || published;
    out.Timeline_Basis = out.Timeline_Date === date ? basis : 'objava videa';
    out.Check = [
        ['vrsta ni neodvisno potrjena', ['uncertain', 'pending'].includes(out.Review)],
        ['manjka izvirni izvajalec', kind === 'cover' && !out.Original_Artist],
        ['manjka datum izvirnika', !original],
        ['delni datum izvirnika', original.length > 0 && original.length < 10],
        ['manjka datum izvedbe', !date],
        ['objava na YouTubu', basis.startsWith('objava')],
        ['več skladb ali neznano', kind === 'unknown']
    ].filter(([, applies]) => applies).map(([text]) => text).join(' | ');
    return out;
}

/** Values shown in the Song Stats columns of one song. */
function statsValues(id, enriched, albums, edits) {
    const row = applyEnrichedEdits(rowValues(enriched, id), editsForFile(edits[id], ENRICHED_FILE));
    const album = { ...rowValues(albums, id), ...editsForFile(edits[id], ALBUM_FILE) };
    return Object.fromEntries(STATS_COLUMNS.map(({ key, file }) => [key, (file === ALBUM_FILE ? album : row)[key] ?? '']));
}

/** Replaces several files together: if one cannot be written, the others get their old content back. */
function replaceFiles(files) {
    const staged = files.map(([file, content]) => ({ file, content, temp: `${file}.${randomUUID()}.tmp` }));
    const replaced = [];
    let current;
    try {
        for (current of staged) fs.writeFileSync(current.temp, current.content, { encoding: 'utf8', flag: 'wx' });
        for (current of staged) {
            const previous = fs.existsSync(current.file) ? fs.readFileSync(current.file) : null;
            fs.renameSync(current.temp, current.file);
            replaced.push({ file: current.file, previous });
        }
    } catch (error) {
        for (const { file, previous } of replaced.reverse()) {
            if (previous === null) fs.rmSync(file, { force: true });
            else fs.writeFileSync(file, previous);
        }
        const busy = ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
        throw new Error(`${path.basename(current.file)} could not be written${busy ? '. Is it open in another program?' : `: ${error.message}`}`);
    } finally {
        for (const { temp } of staged) fs.rmSync(temp, { force: true });
    }
}

// ------------------------------------------------------------------ Song Stats folders
/** The Song Stats project (when this computer has it) first, then the copy inside this app. */
function statsFolders(musicDirectory, appDir) {
    const project = musicDirectory && path.resolve(musicDirectory, '..', '..', STATS_DIR_NAME);
    const copy = path.join(appDir, STATS_DIR_NAME);
    return project && fs.existsSync(path.join(project, ENRICHED_FILE)) ? { project, copy } : { project: null, copy };
}

const listFolders = ({ project, copy }) => project ? [project, copy] : [copy];

function readFirst(folders, name) {
    for (const dir of folders) {
        const table = readTable(path.join(dir, name));
        if (table) return table;
    }
    return null;
}

/** The text of a table with all hand-made values and the given classifications in it. */
function updatedText(table, name, edits, classification) {
    const changedRows = new Map();
    for (const id of new Set([...Object.keys(edits), ...Object.keys(classification)])) {
        if (!table.byId.has(id)) continue;
        const row = rowValues(table, id);
        const own = editsForFile(edits[id], name);
        const next = { ...(name === ENRICHED_FILE ? applyEnrichedEdits(row, own) : { ...row, ...own }) };
        for (const [key, value] of Object.entries(classification[id] ?? {})) {
            if (key in row && !statsColumn.has(key)) next[key] = value;
        }
        if (table.header.some(key => next[key] !== row[key])) changedRows.set(id, next);
    }
    return changedRows.size ? patchTable(table, changedRows) : table.text;
}

/** Brings the project and the copy up to date with the given values. Files that already are stay untouched. */
function writeStats(folders, { enriched, albums, edits, classification = {} }) {
    const wanted = [];
    for (const [name, table] of [[ENRICHED_FILE, enriched], [ALBUM_FILE, albums]]) {
        if (!table) continue;
        const text = updatedText(table, name, edits, classification);
        for (const dir of listFolders(folders)) wanted.push([path.join(dir, name), text]);
    }
    if (folders.project && Object.keys(classification).length) {
        for (const name of CLASSIFICATION_COPIES) {
            const table = readTable(path.join(folders.project, name));
            if (table) wanted.push([path.join(folders.project, name), updatedText(table, name, {}, classification)]);
        }
    }
    if (Object.keys(edits).length) {
        const text = JSON.stringify(edits, null, 1) + '\n';
        for (const dir of listFolders(folders)) wanted.push([path.join(dir, EDITS_FILE), text]);
    }
    const outdated = wanted.filter(([file, text]) => !fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text);
    if (outdated.length === 0) return;
    fs.mkdirSync(folders.copy, { recursive: true });
    replaceFiles(outdated);
}

function readStats(folders) {
    const dirs = listFolders(folders);
    return { enriched: readFirst(dirs, ENRICHED_FILE), albums: readFirst(dirs, ALBUM_FILE), edits: mergeEdits(dirs) };
}

// ------------------------------------------------------------------ public API
/** Channel and upload date of every video the Song Stats tables know. */
function readVideoFacts(folders) {
    const table = readFirst(listFolders(folders), ENRICHED_FILE);
    const facts = new Map();
    if (!table) return facts;
    const channel = table.header.indexOf('Channel');
    const published = table.header.indexOf('Published');
    for (const [id, { fields }] of table.byId) {
        if (fields[channel] || fields[published]) facts.set(id, { channel: fields[channel] ?? '', published: fields[published] ?? '' });
    }
    return facts;
}

function readPlaylists(file) {
    const bySong = new Map();
    if (!fs.existsSync(file)) return bySong;
    for (const [playlistId, data] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) {
        const ids = Array.isArray(data) ? data : data?.video_ids;
        if (!Array.isArray(ids)) continue;
        for (const id of new Set(ids)) {
            if (!bySong.has(id)) bySong.set(id, []);
            bySong.get(id).push(data.title || playlistId);
        }
    }
    return bySong;
}

/** Builds the thumbnail folder's URL, columns and rows from the main window's library snapshot. */
function loadSongTable({ library, folders, playlistFile, channels }) {
    const thumbnails = readThumbnails(library.thumbnailDirectory);
    const playlists = readPlaylists(playlistFile);
    const { enriched, albums, edits } = readStats(folders);
    try {
        writeStats(folders, { enriched, albums, edits }); // new research reaches the copy, edits from elsewhere the project
    } catch (error) {
        console.warn('[Search] Song Stats copy not refreshed:', error.message); // tried again at the next load
    }

    const columns = [
        ...library.classificationColumns.map(({ name, values }) => ({
            group: 'classification', key: name, label: name, width: CLASSIFICATION_WIDTH, type: 'text', options: values, custom: true
        })),
        ...INFO_COLUMNS,
        ...STATS_COLUMNS
    ];
    const rows = library.songs.map(song => ({
        id: song.id,
        file: song.name,
        title: song.title,
        thumbnail: thumbnails.get(song.id) ?? null,
        classification: library.classified[song.id] ?? {},
        info: {
            duration: song.duration ?? '',
            playlists: playlists.get(song.id) ?? [],
            peak: song.peak ?? '',
            channels: channels(song.id) ?? ''
        },
        stats: statsValues(song.id, enriched, albums, edits)
    }));
    const thumbnailUrl = library.thumbnailDirectory ? pathToFileURL(library.thumbnailDirectory).href : '';
    return { thumbnailUrl, columns, rows };
}

/**
 * Saves edited values: { videoId: { column: value } } for the Song Stats columns and for the
 * classifications, which Song Stats keeps copies of. Songs without a row in the tables are only in
 * manual_edits.json, which wins over the tables when loading.
 * Returns the refreshed Song Stats values of the songs in `stats`.
 */
function saveSongStats(folders, { stats = {}, classification = {} }) {
    const current = readStats(folders);
    const { enriched, albums, edits } = current;
    const edited = new Date().toISOString();
    for (const [id, values] of Object.entries(stats)) {
        const known = edits[id] ??= {};
        for (const [key, value] of Object.entries(values)) {
            const column = statsColumn.get(key);
            if (!column || column.locked || typeof value !== 'string') throw new Error(`${key} cannot be edited.`);
            if (column.type === 'date' && !isValidDate(value)) throw new Error(`"${value}" is not a valid date.`);
            known[key] = { value, edited };
        }
    }
    writeStats(folders, { ...current, classification });
    return Object.fromEntries(Object.keys(stats).map(id => [id, statsValues(id, enriched, albums, edits)]));
}

module.exports = { statsFolders, readVideoFacts, loadSongTable, saveSongStats, parseCsv, isValidDate, ENRICHED_FILE, ALBUM_FILE, EDITS_FILE };
