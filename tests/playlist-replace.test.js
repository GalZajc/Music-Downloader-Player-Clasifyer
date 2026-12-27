const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const TakeoutManager = require('../takeoutManager');
const YTBackup = require('../ytBackup');
const { replacePlaylistFiles } = require('../playlistTransaction');

const originalPlaylists = [
    { id: 'publicOld', title: 'My public list', videoIds: ['public-song'], addedAt: [] },
    { id: 'privateOld', title: 'My private list', videoIds: ['private-song'], addedAt: [] }
];
const newPublic = { id: 'publicNew', title: 'Public replacement', videoIds: ['new-song'], addedAt: [] };

async function fixture(t) {
    const app = fs.mkdtempSync(path.join(os.tmpdir(), 'playlist-transaction-test-'));
    const dir = path.join(app, 'seznami predvajanja');
    let fsForReplace = fs;
    const formerWindow = global.window;
    t.after(() => {
        global.window = formerWindow;
        fs.rmSync(app, { recursive: true, force: true });
    });
    global.window = { electronAPI: {
        ensureDir: async dir => { fs.mkdirSync(dir, { recursive: true }); return true; },
        writeFile: async (file, content) => { fs.writeFileSync(file, content, 'utf8'); return true; },
        readDir: async dir => fs.existsSync(dir) ? fs.readdirSync(dir) : [],
        readFile: async file => fs.readFileSync(file, 'utf8'),
        replacePlaylistFiles: async files => {
            try {
                return { success: true, ...replacePlaylistFiles(dir, files, fsForReplace) };
            } catch (error) {
                return { success: false, error: error.message };
            }
        }
    } };
    const manager = new TakeoutManager(app, new YTBackup(app));
    const make = playlists => manager.sourceFromApi({ playlists });
    await manager.importSource(await make(originalPlaylists), 'replace');
    fs.writeFileSync(path.join(dir, 'README.txt'), 'unrelated original file');
    const capture = folder => Object.fromEntries(fs.readdirSync(folder)
        .map(name => [name, fs.readFileSync(path.join(folder, name), 'utf8')]));
    const original = capture(dir);
    return { app, dir, manager, make, capture, original,
        inject: overrides => { fsForReplace = { ...fs, ...overrides }; } };
}

test('empty API result leaves the previous complete set untouched', async t => {
    const { app, dir, manager, make, capture, original } = await fixture(t);
    await assert.rejects(manager.importSource(await make([]), 'replace'), /No playlists/);
    assert.deepEqual(capture(dir), original);
    assert.deepEqual(fs.readdirSync(app), ['seznami predvajanja']);
});

for (const part of ['playlist', 'index']) {
    test(`a staging write failure for the ${part} leaves old files untouched`, async t => {
        const { app, dir, manager, make, capture, original, inject } = await fixture(t);
        const source = await make([newPublic]);
        const target = part === 'playlist' ? source.videos[0].name : source.main.name;
        inject({
            writeFileSync(file, ...args) {
                assert.deepEqual(capture(dir), original, 'old files remain live during every write');
                if (path.basename(file) === target) throw new Error('injected disk write error');
                return fs.writeFileSync(file, ...args);
            }
        });
        await assert.rejects(manager.importSource(source, 'replace'), /injected disk write error/);
        assert.deepEqual(capture(dir), original);
        assert.deepEqual(fs.readdirSync(app), ['seznami predvajanja']);
    });
}

test('directory publication failure moves the previous set back', async t => {
    const { app, dir, manager, make, capture, original, inject } = await fixture(t);
    inject({
        renameSync(src, dst) {
            if (path.basename(src) === 'new') throw new Error('injected directory publication error');
            return fs.renameSync(src, dst);
        }
    });
    await assert.rejects(manager.importSource(await make([newPublic]), 'replace'), /directory publication error/);
    assert.deepEqual(capture(dir), original);
    assert.deepEqual(fs.readdirSync(app), ['seznami predvajanja']);
});

test('if restoration also fails, the complete previous set remains recoverable', async t => {
    const { app, dir, manager, make, capture, original, inject } = await fixture(t);
    inject({
        renameSync(src, dst) {
            if (dst === dir) throw new Error('injected directory restore error');
            return fs.renameSync(src, dst);
        }
    });
    await assert.rejects(manager.importSource(await make([newPublic]), 'replace'), /Your previous files are at/);
    const stage = fs.readdirSync(app).find(name => name.startsWith('.playlist-replace-'));
    assert.ok(stage);
    assert.deepEqual(capture(path.join(app, stage, 'previous')), original);
});

test('a successful public-only replace keeps the complete original set in a backup', async t => {
    const { dir, manager, make, capture, original } = await fixture(t);
    const stats = await manager.importSource(await make([newPublic]), 'replace');
    const live = await manager.loadPlaylists();
    assert.equal(stats.removed, 3);
    assert.equal(stats.playlists, 1);
    assert.deepEqual(Object.keys(live), ['publicNew']);
    assert.deepEqual(live.publicNew.video_ids, ['new-song']);
    assert.equal(capture(dir)['README.txt'], original['README.txt']);
    assert.deepEqual(capture(stats.backupPath), original);
});

test('an incomplete source does not discard unmatched playlist rows', async t => {
    const { dir, manager, make, capture, original } = await fixture(t);
    const source = await make([newPublic]);
    source.main.rows.push(['missing', 'Missing title']);
    await assert.rejects(manager.importSource(source, 'replace'), /could not be matched/);
    assert.deepEqual(capture(dir), original);
});

test('API Replace and restart match by case-sensitive ID, independent of title', async t => {
    const { app, manager, make, capture, original } = await fixture(t);
    const titles = [
        'Same prefix identical', 'Same prefix identical', 'Same prefix IDENTICAL',
        'Same prefix :*?<>|/', 'CON', 'NUL', ' . ', 'Same prefix ' + 'x'.repeat(240),
        'Same prefix Comma, with "quotes" and ž'
    ];
    const playlists = titles.map((title, index) => ({
        id: index === 0 ? 'PL_Case' : index === 1 ? 'PL_case' : 'PL_' + index,
        title, videoIds: ['track-' + index], addedAt: []
    }));
    const source = await make(playlists);
    const filenames = source.videos.map(file => file.name);
    assert.equal(new Set(filenames.map(name => name.toLowerCase())).size, titles.length);
    assert.ok(filenames.every(name => /^yt-playlist-id-[a-f0-9]+\.csv$/.test(name)));
    const reordered = await make([...playlists].reverse());
    assert.deepEqual(reordered.videos.map(file => file.name), [...filenames].reverse());

    const stats = await manager.importSource(source, 'replace');
    assert.deepEqual(capture(stats.backupPath), original);
    const restarted = new TakeoutManager(app, new YTBackup(app));
    const actual = await restarted.loadPlaylists();
    assert.equal(Object.keys(actual).length, titles.length);
    for (const [index, pl] of playlists.entries()) {
        assert.deepEqual(actual[pl.id].video_ids, pl.videoIds);
        assert.equal(path.basename(actual[pl.id].file), filenames[index]);
        if (index !== 6) assert.equal(actual[pl.id].title, pl.title);
    }
});

test('API Add leaves matching legacy playlists unchanged; Overwrite migrates by ID', async t => {
    const { app, dir, manager, make } = await fixture(t);
    const initial = await manager.loadPlaylists();
    const legacy = path.join(dir, 'Playlist videos My public list.csv');
    const otherLegacy = path.join(dir, 'Exported playlists - My private list.csv');
    fs.renameSync(initial.publicOld.file, legacy);
    // Keep both a Takeout-style name and an already migrated API CSV in this folder.
    assert.deepEqual((await manager.loadPlaylists()).publicOld.video_ids, ['public-song']);

    const same = { id: 'publicOld', title: 'Mixed same title', videoIds: ['replace-song'], addedAt: [] };
    const exact1 = { id: 'PL_One', title: 'My public list', videoIds: ['new-same-title'], addedAt: [] };
    const exact2 = { id: 'PL_Two', title: 'My public list', videoIds: ['other-same-title'], addedAt: [] };
    let stats = await manager.importSource(await make([same, exact1, exact2]), 'add');
    assert.equal(stats.copied, 2);
    assert.equal(stats.skipped, 1);
    let restart = new TakeoutManager(app, new YTBackup(app));
    let actual = await restart.loadPlaylists();
    assert.equal(path.resolve(actual.publicOld.file), legacy);
    assert.deepEqual(actual.publicOld.video_ids, ['public-song']);
    assert.deepEqual(actual.PL_One.video_ids, exact1.videoIds);
    assert.deepEqual(actual.PL_Two.video_ids, exact2.videoIds);

    stats = await manager.importSource(await make([same]), 'overwrite');
    assert.equal(stats.copied, 1);
    restart = new TakeoutManager(app, new YTBackup(app));
    actual = await restart.loadPlaylists();
    assert.match(path.basename(actual.publicOld.file), /^yt-playlist-id-/);
    assert.equal(actual.publicOld.title, same.title);
    assert.deepEqual(actual.publicOld.video_ids, same.videoIds);
    assert.deepEqual(actual.privateOld.video_ids, ['private-song']);
    assert.deepEqual(actual.PL_One.video_ids, exact1.videoIds);
    assert.deepEqual(actual.PL_Two.video_ids, exact2.videoIds);
});

test('invalid or duplicate API entries do not touch the previous set', async t => {
    const { dir, make, capture, original } = await fixture(t);
    await assert.rejects(make([newPublic, { ...newPublic }]), /invalid, incomplete or duplicate/);
    await assert.rejects(make([{ ...newPublic, id: '..\\new' }]), /invalid, incomplete or duplicate/);
    assert.deepEqual(capture(dir), original);
});
