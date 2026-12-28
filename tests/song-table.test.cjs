// Run with: node --test tests/song-table.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { statsFolders, loadSongTable, saveSongStats, parseCsv, isValidDate, ENRICHED_FILE, ALBUM_FILE, EDITS_FILE } = require('../songTable');
const { ChannelAnalyzer } = require('../audioChannels');
const { bidirectionalMatch } = require('../songUtils');
const { readThumbnails, replaceThumbnail } = require('../thumbnails');

const HEADER = 'video_id,Name,Artist,Original_Artist,Category,Year,Date,Original_Year,Original_Date,Kind,Cover_Date,Published,'
    + 'Date_Basis,Date_Source,Original_Basis,Original_Source,Collaborators,Channel,Timeline_Date,Timeline_Basis,Check,Live_Performance,Review';
const ROW_A = 'AAAAAAAAAAA,"Songs, ""Quoted""",Ana Š,Bend,"Pop, EDM,R&B",2020,2020-05-01,2010,2010,cover,2020-05-01,2020-05-02,'
    + 'album,http://a,Spotify,http://b,,Kanal,2020-05-01,album,vrsta ni neodvisno potrjena | delni datum izvirnika,0,uncertain';
const ROW_B = 'BBBBBBBBBBB,Other,Žan,Žan,Rock,,,,,original,,2021-01-01,,,,,,Kanal,2021-01-01,objava videa,manjka datum izvirnika | manjka datum izvedbe,1,supported';
const ALBUMS = 'video_id,Artist,Title,Album,Track,Points,Match\r\nBBBBBBBBBBB,Žan,Other,Prvi,Other,5,catalog\r\n';

function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'song-table-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const audio = path.join(root, 'Backup', 'Audio');
    const thumbs = path.join(root, 'Backup', 'Thumbnails');
    const stats = path.join(root, 'Song Stats');
    const app = path.join(root, 'app');
    for (const dir of [audio, thumbs, stats, app]) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(thumbs, 'Songs-(AAAAAAAAAAA).png'), '');
    fs.writeFileSync(path.join(stats, ENRICHED_FILE), [HEADER, ROW_A, ROW_B, ''].join('\r\n'));
    fs.writeFileSync(path.join(stats, ALBUM_FILE), ALBUMS);
    const playlistFile = path.join(root, 'playlist_data.json');
    fs.writeFileSync(playlistFile, JSON.stringify({ P1: { title: 'Poletje', video_ids: ['AAAAAAAAAAA', 'AAAAAAAAAAA'] }, P2: ['AAAAAAAAAAA'] }));
    const song = (id, title) => ({ id, title, name: `${title}-(${id}).mp3`, path: '', duration: 61, peak: 0.5 });
    const library = {
        musicDirectory: audio,
        thumbnailDirectory: thumbs,
        classificationColumns: [{ name: 'Category', values: ['Rock'] }],
        classified: { AAAAAAAAAAA: { Category: 'Rock' } },
        songs: [song('AAAAAAAAAAA', 'Songs'), song('BBBBBBBBBBB', 'Other'), song('CCCCCCCCCCC', 'New download')]
    };
    const folders = () => statsFolders(audio, app);
    const load = () => {
        const table = loadSongTable({ library, folders: folders(), playlistFile, channels: id => id === 'AAAAAAAAAAA' ? 'Mono' : undefined });
        return { ...table, row: Object.fromEntries(table.rows.map(row => [row.id, row])) };
    };
    const save = (stats, classification) => saveSongStats(folders(), { stats, classification });
    const read = name => fs.readFileSync(path.join(stats, name), 'utf8');
    const readCopy = name => fs.readFileSync(path.join(app, 'Song Stats', name), 'utf8');
    return { root, audio, thumbs, stats, app, folders, load, save, read, readCopy };
}

test('joins classification, file facts and Song Stats; missing values stay empty', t => {
    const { stats, app, folders, load } = fixture(t);
    assert.deepEqual(folders(), { project: stats, copy: path.join(app, 'Song Stats') });
    assert.equal(statsFolders(stats, app).project, null);

    const { thumbnailUrl, columns, row } = load();
    assert.deepEqual(columns.slice(0, 5).map(column => column.key), ['Category', 'duration', 'playlists', 'peak', 'channels']);
    assert.ok(columns.filter(column => column.group === 'info').every(column => column.locked));
    assert.deepEqual(row.AAAAAAAAAAA.info, { duration: 61, playlists: ['Poletje', 'P2'], peak: 0.5, channels: 'Mono' });
    assert.match(thumbnailUrl, /^file:.*Thumbnails$/);
    assert.equal(row.AAAAAAAAAAA.thumbnail, 'Songs-(AAAAAAAAAAA).png');
    assert.equal(row.AAAAAAAAAAA.stats.Artist, 'Ana Š');
    assert.equal(row.BBBBBBBBBBB.stats.Album, 'Prvi');
    assert.equal(row.CCCCCCCCCCC.thumbnail, null);
    assert.ok(Object.values(row.CCCCCCCCCCC.stats).every(value => value === ''));
});

test('saving changes only the edited rows and refreshes the derived values', t => {
    const { stats, load, save, read, readCopy } = fixture(t);
    const result = save({
        AAAAAAAAAAA: { Date: '2019', Collaborators: 'Črt, "Č"' },
        BBBBBBBBBBB: { Album: 'Drugi, novi' }
    });

    const lines = read(ENRICHED_FILE).split('\r\n');
    assert.equal(lines[0], HEADER);
    assert.equal(lines[2], ROW_B);
    assert.equal(lines.length, 4);
    const values = Object.fromEntries(parseCsv(lines[0] + '\n' + lines[1]).rows[0].fields.map((value, i) => [HEADER.split(',')[i], value]));
    assert.equal(values.Name, 'Songs, "Quoted"');
    assert.equal(values.Collaborators, 'Črt, "Č"');
    assert.deepEqual([values.Date, values.Year, values.Cover_Date, values.Date_Basis, values.Date_Source], ['2019', '2019', '2019', 'ročni vnos', 'ročni vnos']);
    assert.deepEqual([values.Original_Date, values.Original_Basis], ['2010', 'Spotify']);
    assert.deepEqual([values.Review, values.Check], ['corrected', 'delni datum izvirnika']);
    assert.equal(read(ALBUM_FILE), ALBUMS.replace('Prvi', '"Drugi, novi"'));
    assert.equal(result.AAAAAAAAAAA.Date_Basis, 'ročni vnos');
    assert.equal(load().row.AAAAAAAAAAA.stats.Collaborators, 'Črt, "Č"');
    assert.deepEqual(fs.readdirSync(stats).sort(), [ALBUM_FILE, EDITS_FILE, ENRICHED_FILE].sort());
    for (const name of [ALBUM_FILE, EDITS_FILE, ENRICHED_FILE]) assert.equal(readCopy(name), read(name));
});

test('hand-made values survive a rebuilt table and work for songs Song Stats does not know', t => {
    const { stats, load, save, read, readCopy } = fixture(t);
    const before = read(ENRICHED_FILE);
    save({ AAAAAAAAAAA: { Artist: 'Popravljeno', Original_Date: '' }, CCCCCCCCCCC: { Artist: 'Nova' } });
    const after = read(ENRICHED_FILE);
    fs.writeFileSync(path.join(stats, ENRICHED_FILE), before.replace('Kanal,2021', 'Nov kanal,2021')); // Song Stats was rebuilt from its own sources
    const { row } = load();
    assert.equal(row.BBBBBBBBBBB.stats.Channel, 'Nov kanal');
    assert.equal(read(ENRICHED_FILE), after.replace('Kanal,2021', 'Nov kanal,2021'));
    assert.equal(readCopy(ENRICHED_FILE), read(ENRICHED_FILE));
    assert.equal(row.AAAAAAAAAAA.stats.Artist, 'Popravljeno');
    assert.equal(row.AAAAAAAAAAA.stats.Original_Date, '');
    assert.equal(row.AAAAAAAAAAA.stats.Original_Source, '');
    assert.equal(row.CCCCCCCCCCC.stats.Artist, 'Nova');
});

test('refuses locked columns, bad dates and damaged edit files without touching anything', t => {
    const { stats, save, read } = fixture(t);
    const before = read(ENRICHED_FILE);
    assert.throws(() => save({ AAAAAAAAAAA: { Published: '2000' } }), /cannot be edited/);
    assert.throws(() => save({ AAAAAAAAAAA: { Date: '2020-02-30' } }), /not a valid date/);
    fs.writeFileSync(path.join(stats, EDITS_FILE), '{broken');
    assert.throws(() => save({ AAAAAAAAAAA: { Artist: 'X' } }), /could not be read/);
    assert.equal(read(EDITS_FILE), '{broken');
    assert.equal(read(ENRICHED_FILE), before);
    assert.ok(['', '1999', '1999-12', '2024-02-29'].every(isValidDate));
    assert.ok(!['99', '1999-13', '2023-02-29', '1. 1. 2020'].some(isValidDate));
});

test('a file that cannot be replaced leaves the other files unchanged', t => {
    const { stats, app, save, read } = fixture(t);
    const before = read(ENRICHED_FILE);
    const rename = fs.renameSync;
    t.after(() => { fs.renameSync = rename; });
    fs.renameSync = (from, to) => {
        if (to.endsWith(ALBUM_FILE)) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
        return rename(from, to);
    };
    assert.throws(() => save({ BBBBBBBBBBB: { Artist: 'X', Album: 'Y' } }), /album_match_audit\.csv.*open in another program/);
    assert.equal(read(ENRICHED_FILE), before);
    assert.deepEqual(fs.readdirSync(stats).sort(), [ALBUM_FILE, ENRICHED_FILE].sort());
    assert.deepEqual(fs.readdirSync(path.join(app, 'Song Stats')), []);
});

test('without the Song Stats project the copy in the app is used, and both meet again later', t => {
    const { stats, load, save, read, readCopy } = fixture(t);
    load(); // the copy is made
    const away = `${stats} away`;
    fs.renameSync(stats, away);
    assert.equal(load().row.AAAAAAAAAAA.stats.Artist, 'Ana Š');
    save({ AAAAAAAAAAA: { Artist: 'Na poti' }, BBBBBBBBBBB: { Album: 'Tretji' } });
    assert.match(readCopy(ENRICHED_FILE), /Na poti/);
    assert.equal(fs.existsSync(stats), false);

    // The project got an older and a newer value of its own in the meantime
    fs.writeFileSync(path.join(away, EDITS_FILE), JSON.stringify({
        AAAAAAAAAAA: { Artist: { value: 'Starejše', edited: '2000-01-01T00:00:00.000Z' } },
        BBBBBBBBBBB: { Album: { value: 'Novejše', edited: '2999-01-01T00:00:00.000Z' } }
    }));
    fs.renameSync(away, stats);
    const { row } = load();
    assert.deepEqual([row.AAAAAAAAAAA.stats.Artist, row.BBBBBBBBBBB.stats.Album], ['Na poti', 'Novejše']);
    assert.match(read(ENRICHED_FILE), /Na poti/);
    assert.match(read(ALBUM_FILE), /Novejše/);
    for (const name of [ALBUM_FILE, EDITS_FILE, ENRICHED_FILE]) assert.equal(readCopy(name), read(name));
});

test('with no Song Stats data at all the columns are empty and still keep what is typed', t => {
    const { stats, app, load, save } = fixture(t);
    fs.rmSync(stats, { recursive: true });
    const { columns, row } = load();
    assert.ok(columns.some(column => column.key === 'Artist'));
    assert.ok(Object.values(row.AAAAAAAAAAA.stats).every(value => value === ''));
    assert.equal(fs.existsSync(path.join(app, 'Song Stats')), false);
    save({ AAAAAAAAAAA: { Artist: 'Nova' } });
    assert.equal(load().row.AAAAAAAAAAA.stats.Artist, 'Nova');
});

test('classifications also reach every Song Stats table that repeats them', t => {
    const { stats, save, read, readCopy } = fixture(t);
    fs.writeFileSync(path.join(stats, 'song_classifications.csv'), 'video_id,Category\nAAAAAAAAAAA,"Rock"\nBBBBBBBBBBB,"Rock"\n');
    fs.writeFileSync(path.join(stats, 'song_metadata_base.csv'), 'video_id,Name,Category\r\nAAAAAAAAAAA,Songs,Rock\r\n');
    save({}, { AAAAAAAAAAA: { Category: 'Pop, moj', Unknown: 'x' }, CCCCCCCCCCC: { Category: 'Jazz' } });
    assert.equal(read('song_classifications.csv'), 'video_id,Category\nAAAAAAAAAAA,"Pop, moj"\nBBBBBBBBBBB,"Rock"\n');
    assert.equal(read('song_metadata_base.csv'), 'video_id,Name,Category\r\nAAAAAAAAAAA,Songs,"Pop, moj"\r\n');
    assert.equal(read(ENRICHED_FILE), [HEADER, ROW_A.replace('"Pop, EDM,R&B"', '"Pop, moj"'), ROW_B, ''].join('\r\n'));
    assert.equal(readCopy(ENRICHED_FILE), read(ENRICHED_FILE));
    assert.equal(fs.existsSync(path.join(stats, EDITS_FILE)), false);
});

test('a new thumbnail keeps every older picture as a backup', t => {
    const { thumbs, load } = fixture(t);
    const png = text => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(text)]);
    const list = () => fs.readdirSync(thumbs).sort();
    fs.writeFileSync(path.join(thumbs, 'Songs-(AAAAAAAAAAA).png'), 'first');
    assert.equal(replaceThumbnail(thumbs, 'AAAAAAAAAAA', 'Songs-(AAAAAAAAAAA).mp3', png('second')), 'Songs-(AAAAAAAAAAA).png');
    assert.equal(replaceThumbnail(thumbs, 'AAAAAAAAAAA', 'Songs-(AAAAAAAAAAA).mp3', png('third')), 'Songs-(AAAAAAAAAAA).png');
    assert.equal(fs.readFileSync(path.join(thumbs, 'Songs-(AAAAAAAAAAA) (backup).png'), 'utf8'), 'first');
    assert.deepEqual(list(), ['Songs-(AAAAAAAAAAA) (backup 2).png', 'Songs-(AAAAAAAAAAA) (backup).png', 'Songs-(AAAAAAAAAAA).png']);
    assert.equal(load().row.AAAAAAAAAAA.thumbnail, 'Songs-(AAAAAAAAAAA).png');

    // No picture yet, a JPEG one, and content that is not an image
    assert.equal(replaceThumbnail(thumbs, 'BBBBBBBBBBB', 'Other-(BBBBBBBBBBB).mp3', png('new')), 'Other-(BBBBBBBBBBB).png');
    fs.writeFileSync(path.join(thumbs, 'Local song.jpg'), 'old');
    replaceThumbnail(thumbs, 'Local song', 'Local song.mp3', png('new'));
    assert.ok(list().includes('Local song (backup).jpg'));
    assert.equal(readThumbnails(thumbs).get('Local song'), 'Local song.png');
    const before = list();
    assert.throws(() => replaceThumbnail(thumbs, 'BBBBBBBBBBB', 'Other-(BBBBBBBBBBB).mp3', Buffer.from('text')), /not a PNG/);
    assert.deepEqual(list(), before);
});

test('channel analysis keeps only the latest request and remembers results by file size', async t => {
    const { root } = fixture(t);
    const cacheFile = path.join(root, 'audio_channels.json');
    const songs = Array.from({ length: 12 }, (_, i) => ({ id: `song${i}`, path: path.join(root, `${i}.mp3`) }));
    songs.forEach(song => fs.writeFileSync(song.path, 'x'));
    const detected = [];
    const results = [];
    const detect = async file => { detected.push(path.basename(file)); await new Promise(done => setTimeout(done, 5)); return 'Stereo'; };
    const settle = async analyzer => { // however slow the disk is
        while (analyzer.active.size || analyzer.queue.length) await new Promise(done => setTimeout(done, 10));
    };

    const analyzer = new ChannelAnalyzer(cacheFile, id => results.push(id), detect);
    analyzer.request(songs.slice(0, 8));
    analyzer.request(songs.slice(10));
    await settle(analyzer);
    assert.deepEqual(detected.sort(), ['0.mp3', '1.mp3', '10.mp3', '11.mp3', '2.mp3']);
    assert.equal(results.length, 5);
    analyzer.stop();

    detected.length = 0;
    fs.writeFileSync(songs[1].path, 'downloaded again');
    const reopened = new ChannelAnalyzer(cacheFile, () => {}, detect);
    assert.equal(reopened.known('song0'), 'Stereo');
    reopened.request(songs.slice(0, 3));
    await settle(reopened);
    reopened.stop();
    assert.deepEqual(detected, ['1.mp3']);
});

test('search treats "_" as any character on both sides', () => {
    assert.ok(bidirectionalMatch('who?', 'Guess Who_ (live)'));
    assert.ok(bidirectionalMatch('b_d', 'Bad Reputation'));
    assert.ok(bidirectionalMatch('', 'anything'));
    assert.ok(!bidirectionalMatch('bad!', 'Bad Reputation'));
    assert.ok(!bidirectionalMatch('longer than target', 'short'));
});
