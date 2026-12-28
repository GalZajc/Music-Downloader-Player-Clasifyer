/* Everything known about the songs in the form a filter script gets it, and the request for an AI to write such a script.
   Runs in the main process. */
const fs = require('fs');
const path = require('path');
const { statsFolders, loadSongTable } = require('./songTable');

const TABLE_FILE = path.join('Saved Permutation Configs', 'AI', 'songs.csv'); // for AI programs that can read files
const MAX_LISTED_VALUES = 40;
const PROVENANCE = /_Source$|_Basis$|^(Classification|Review|Check)$/; // left out when the whole table goes into the request

const FIXED_FIELDS = {
    ID: 'text, unique; the YouTube video ID, for files from elsewhere the file name without extension',
    Title: 'text; title of the video, usually "artist - song (extra words)"',
    YouTube: 'true or false; whether the file came from YouTube',
    Duration: 'number of seconds or null',
    Playlists: 'array of playlist names, empty when the song is on none',
    Max_Volume: 'highest peak in dB or null; 0 is the maximum',
    Channels: '"Stereo", "Mono" or "" when not measured yet'
};
const MEANINGS = {
    Kind: '"cover" when this is a cover of a song by another performer',
    Artist: 'performer of this version',
    Original_Artist: 'performer of the original song',
    Collaborators: 'other performers',
    Live_Performance: '"1" for a live recording, "0" for others',
    Date: 'date of this version: YYYY, YYYY-MM or YYYY-MM-DD',
    Original_Date: 'date of the original song: YYYY, YYYY-MM or YYYY-MM-DD',
    Published: 'upload date of the video: YYYY-MM-DD',
    Channel: 'YouTube channel that uploaded the video',
    Track: 'title of the song on the album',
    Separate_Performances: '"1" when performers were researched one by one'
};

const youTubeId = /\([\w-]{11}\)\.[^.]+$/;
const readJson = file => {
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
        return {}; // missing or damaged: only the stereo/mono field stays empty
    }
};

/** `library` is the main window's snapshot. Returns { songs, fields: { name: description } }. */
function collectFacts(library, appDir) {
    const channels = readJson(path.join(appDir, 'audio_channels.json'));
    const { columns, rows } = loadSongTable({
        library,
        folders: statsFolders(library.musicDirectory, appDir),
        playlistFile: path.join(appDir, 'YouTube_Backup_Data', 'playlist_data.json'),
        channels: id => channels[id]?.channels
    });
    const own = columns.filter(({ group }) => group !== 'info');
    const songs = rows.map(row => ({
        ...Object.fromEntries(own.map(({ group, key }) => [key, row[group][key] ?? ''])),
        ID: row.id,
        Title: row.title,
        YouTube: youTubeId.test(row.file),
        Duration: row.info.duration === '' ? null : Math.round(row.info.duration * 10) / 10,
        Playlists: row.info.playlists,
        Max_Volume: row.info.peak > 0 ? Math.round(200 * Math.log10(row.info.peak)) / 10 : null,
        Channels: row.info.channels
    }));

    const fields = { ...FIXED_FIELDS };
    for (const { group, key, options = [] } of own) {
        const counts = new Map(options.map(option => [option.value ?? option, 0]));
        let filled = 0;
        for (const song of songs) {
            if (!song[key]) continue;
            filled++;
            if (options.length) counts.set(song[key], (counts.get(song[key]) ?? 0) + 1);
        }
        const listed = options.map(option => option.value ?? option);
        const others = [...counts].filter(([value]) => !listed.includes(value)).sort((a, b) => b[1] - a[1])
            .slice(0, Math.max(0, MAX_LISTED_VALUES - listed.length)).map(([value]) => value);
        const text = values => values.map(value => JSON.stringify(value)).join(', ');
        const isOwn = group === 'classification';
        fields[key] = [
            isOwn ? "text; the user's own classification, \"\" when unclassified" : ['text or ""', MEANINGS[key]].filter(Boolean).join('; '),
            `filled for ${filled} of ${songs.length} songs`,
            isOwn ? `the program's list of choices, in its order: ${text(['', ...listed])}` : listed.length && `values: ${text([...listed, ...others])}`,
            isOwn && others.length && `values in use that are not on the list (shown at its end as "Other"): ${text(others)}`
        ].filter(Boolean).join('; ');
    }
    return { songs, fields };
}

const csvField = value => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** A field that is empty for every song is left out. */
function toCsv(songs, fields) {
    const names = Object.keys(fields).filter(name => songs.some(({ [name]: value }) => Array.isArray(value) ? value.length : value !== '' && value !== null));
    const line = song => names.map(name => csvField(Array.isArray(song[name]) ? song[name].join(' | ') : String(song[name] ?? ''))).join(',');
    return [names.join(','), ...songs.map(line)].join('\n') + '\n';
}

const TASKS = {
    select: count => `Write a JavaScript function that chooses songs from a music library. The program runs it, then plays the chosen songs.

Rules:
- Define exactly: function select(songs) { ... }
- "songs" is an array of all ${count} songs, each an object with the fields below. Return an array of the chosen song objects; the program takes care of their order.`,
    sort: () => `Write a JavaScript function that puts songs of a music library in order. The program runs it, then plays the songs in this order.

Rules:
- Define exactly: function sort(songs) { ... }
- "songs" is an array of the songs to play, each an object with the fields below; it can be any part of the library. Return a new array with all the same song objects in the wanted order. Do not leave out or repeat any.
- Songs without a value that the order needs go to the end, unless the wish says otherwise. Compare texts with localeCompare. Dates can be of different length (YYYY, YYYY-MM, YYYY-MM-DD).
- When the wish refers to the order of a list or of the choices in the program, use the order given in the description of the field, "" included.`
};

/** `task`: "select" or "sort". `table`: "none", "path" (written to a file that is named in the request) or "full" (inside the request).
    `manual`: description of the choice in the check boxes, when the user wants it in the request.
    `context`: how the songs to sort were described. */
function buildRequest({ songs, fields }, { task, wish, table, manual = '', context = '' }, appDir) {
    const playlists = new Map();
    for (const song of songs) for (const name of song.Playlists) playlists.set(name, (playlists.get(name) ?? 0) + 1);
    const parts = [
        `${TASKS[task](songs.length)}
- Plain JavaScript only: no import, require, network, files, DOM or async code. No other text is run.
- Empty values are common; decide sensibly what they mean for the wish. Compare names without regard to upper and lower case, and names of artists, titles and channels by a part of the text.
- Reply with one JavaScript code block and nothing else. Do not run commands or change files.`,
        `Fields of a song:\n${Object.entries(fields).map(([name, text]) => `- ${/^\w+$/.test(name) ? name : JSON.stringify(name)}: ${text}`).join('\n')}`,
        `Playlists (number of songs):\n${[...playlists].map(([name, count]) => `- ${JSON.stringify(name)} (${count})`).join('\n') || '- none'}`
    ];
    if (table !== 'none') {
        const known = table === 'path' ? fields : Object.fromEntries(Object.entries(fields).filter(([name]) => !PROVENANCE.test(name)));
        const csv = toCsv(songs, known);
        const note = 'the same data as a CSV table; the playlists of a song are separated with " | "';
        if (table === 'path') {
            const file = path.join(appDir, TABLE_FILE);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, csv);
            parts.push(`All songs (${note}) are in this file, if you want to look something up:\n${file}`);
        } else {
            parts.push(`All songs (${note}):\n\`\`\`csv\n${csv}\`\`\``);
        }
    }
    if (manual) {
        parts.push(`The user's manual choice in the program. It is NOT applied by itself. Use it only where the wish refers to it, for example as "my choice", "ročna izbira" or "what I checked"; otherwise ignore it.
Every song has one more field for it (not in the table): Manual_Choice, an object with true or false for each part below; true when the song fits that part. A song fits the whole choice when all of them are true: Object.values(song.Manual_Choice).every(Boolean). Test this field instead of copying the values into the script, because the user can change the choice later.
${manual}`);
    }
    if (context) parts.push(`The songs were already chosen with this description. It only explains what they are; do not choose again:\n${context}`);
    parts.push(`The user's wish${task === 'sort' ? ' for the order' : ''} (it may be in any language):\n${wish}`);
    return parts.join('\n\n');
}

module.exports = { collectFacts, buildRequest, toCsv };
