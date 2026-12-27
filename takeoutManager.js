// takeoutManager.js - Portable storage + import/merge of YouTube playlist data.
//
// The app keeps every playlist CSV (Google Takeout format) in ONE folder inside the
// project ("seznami predvajanja"). This module:
//   * finds/validates Takeout data in any folder the user picks,
//   * merges it into the project folder using one of three modes
//     (replace / add-missing / add+overwrite),
//   * rewrites the main playlist-index CSV so it lists exactly the playlists whose
//     video files are present,
//   * converts YouTube Data API results into the very same on-disk format.

const TAKEOUT_DIR_NAME = 'seznami predvajanja';

const TAKEOUT_PLAYLIST_ID_HEADERS = ['ID seznama predvajanja', 'Playlist ID', 'ID'];
const TAKEOUT_PLAYLIST_TITLE_HEADERS = ['Naslov seznama predvajanja (izvirnik)', 'Naslov seznama predvajanja', 'Playlist Title', 'Title'];
const TAKEOUT_VIDEO_ID_HEADERS = ['ID videoposnetka', 'Video ID', 'ID'];

// YouTube IDs are case-sensitive; use lowercase hex so even IDs differing
// only in case are distinct on a case-insensitive Windows filesystem.
const API_VIDEO_FILE = /^yt-playlist-id-((?:[0-9a-f]{2}){1,100})\.csv$/i;
function apiPlaylistFilename(id) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) return null;
    const hex = Array.from(id, char => char.charCodeAt(0).toString(16)).join('');
    return `yt-playlist-id-${hex}.csv`;
}
const DEFAULT_MAIN_FILE_NAME = 'seznami predvajanja.csv';
const DEFAULT_MAIN_HEADERS = [
    'ID seznama predvajanja',
    'Naslov seznama predvajanja (izvirnik)',
    'Časovni žig ustvarjanja seznama predvajanja',
    'Časovni žig posodabljanja seznama predvajanja',
    'Vidnost seznama predvajanja'
];
const DEFAULT_VIDEO_HEADERS = ['ID videoposnetka', 'Časovni žig ustvarjanja videoposnetka na seznamu predvajanja'];

class TakeoutManager {
    /**
     * @param {string} appPath  project folder
     * @param {YTBackup} helper instance providing parseCSV / detectCSVFormat / cleanId / cleanFilename
     */
    constructor(appPath, helper) {
        this.appPath = appPath.replace(/\\/g, '/');
        this.helper = helper;
        this.dir = `${this.appPath}/${TAKEOUT_DIR_NAME}`;
    }

    // ---------------------------------------------------------------- analysis

    /**
     * Reads every CSV in `folder` and classifies it as the main playlist index or a
     * per-playlist video list. Returns null when the folder holds no usable data.
     */
    async analyzeFolder(folder) {
        const norm = folder.replace(/\\/g, '/').replace(/\/+$/, '');
        const names = await window.electronAPI.readDir(norm);
        const csvNames = names.filter(n => n.toLowerCase().endsWith('.csv'));
        if (csvNames.length === 0) return null;

        let main = null;
        const videos = [];

        for (const name of csvNames) {
            const filePath = `${norm}/${name}`;
            const content = await window.electronAPI.readFile(filePath);
            if (!content) continue;

            const { headers, delimiter, cleanContent } = this.helper.detectCSVFormat(content);

            if (headers.length === 2 && headers.some(h => TAKEOUT_VIDEO_ID_HEADERS.includes(h))) {
                // Video lists have 2 columns with a Video ID header
                videos.push({ name, path: filePath, content: cleanContent, headers, delimiter });
            } else if (headers.length > 2 && headers.some(h => TAKEOUT_PLAYLIST_ID_HEADERS.includes(h))) {
                const rows = this.helper.parseCSV(cleanContent, delimiter);
                main = {
                    name,
                    path: filePath,
                    headers: rows[0] || headers,
                    rows: rows.slice(1),
                    delimiter,
                    hadBom: content.charCodeAt(0) === 0xFEFF
                };
            }
        }

        if (!main || videos.length === 0) return null;
        return { dir: norm, main, videos };
    }

    /**
     * Looks for Takeout data in `selected`, then (breadth-first, depth <= 3) in its
     * subfolders - Takeout archives bury the CSVs in "YouTube and YouTube Music/playlists".
     */
    async findTakeoutSource(selected) {
        const queue = [{ dir: selected.replace(/\\/g, '/'), depth: 0 }];
        while (queue.length > 0) {
            const { dir, depth } = queue.shift();
            const analysis = await this.analyzeFolder(dir);
            if (analysis) return analysis;
            if (depth < 3) {
                const subs = await window.electronAPI.listSubdirs(dir);
                for (const s of subs) queue.push({ dir: `${dir.replace(/\/+$/, '')}/${s}`, depth: depth + 1 });
            }
        }
        return null;
    }

    columnIndexes(headers) {
        return {
            id: headers.findIndex(h => TAKEOUT_PLAYLIST_ID_HEADERS.includes(h)),
            title: headers.findIndex(h => TAKEOUT_PLAYLIST_TITLE_HEADERS.includes(h))
        };
    }

    /** Strips the locale-specific filename prefix ("Videoposnetki seznama predvajanja ") */
    assignCleanNames(videos) {
        const knownPrefix = /^(Videoposnetki seznama predvajanja|Playlist videos?|Videos?)\s+/i;
        const hasKnownPrefix = videos.every(v => knownPrefix.test(v.name));
        let k = 0;
        if (!hasKnownPrefix && videos.length >= 2) {
            const split = videos.map(v => v.name.replace(/\.csv$/i, '').split(' '));
            while (split.every(t => t[k] !== undefined && t[k] === split[0][k])) k++;
        }
        videos.forEach(v => {
            const stem = v.name.replace(/\.csv$/i, '');
            if (videos.length >= 2 && k > 0) {
                v.cleanName = stem.split(' ').slice(k).join(' ');
            } else {
                v.cleanName = stem.replace(knownPrefix, '');
            }
        });
    }

    nameMatchScore(title, fileName) {
        if (!fileName || title.length < fileName.length) return -Infinity;
        // Unless Takeout truncated a very long filename, the lengths must match
        if (title.length !== fileName.length && fileName.length < 45) return -Infinity;
        let score = 0;
        for (let i = 0; i < fileName.length; i++) score += (title[i] === fileName[i]) ? 1 : -1;
        return score;
    }

    /**
     * Matches each main-index row to its corresponding video CSV file (if present).
     * @returns {Map<number, object>} row index -> video file object
     */
    matchRowsToFiles(headers, rows, videos) {
        const identified = new Map();
        const legacy = [];
        for (const video of videos) {
            if (API_VIDEO_FILE.test(video.name)) identified.set(video.name.toLowerCase(), video);
            else legacy.push(video);
        }
        // ID-based files must never participate in title guessing, even when
        // their original index row is missing or another row has the same title.
        this.assignCleanNames(legacy);
        const { id, title } = this.columnIndexes(headers);
        const result = new Map();

        rows.forEach((row, ri) => {
            const plId = this.helper.cleanId(row[id] || '');
            if (!plId) return;
            const exact = identified.get(apiPlaylistFilename(plId));
            if (exact) {
                result.set(ri, exact);
                return;
            }
            const plTitle = (title !== -1 && row[title]) ? row[title].trim() : `Playlist ${plId}`;

            let bestVf = null;
            let bestScore = -Infinity;
            let bestLenDiff = Infinity;

            for (const vf of legacy) {
                if (!vf.cleanName) continue;
                const score = this.nameMatchScore(plTitle, vf.cleanName);
                // Allow at most 2 sanitized characters (each mismatch changes +1 to -1, i.e. -2 from length)
                const minAcceptable = Math.max(1, vf.cleanName.length - 4);
                if (score >= minAcceptable) {
                    const lenDiff = plTitle.length - vf.cleanName.length;
                    if (score > bestScore || (score === bestScore && lenDiff < bestLenDiff)) {
                        bestScore = score;
                        bestLenDiff = lenDiff;
                        bestVf = vf;
                    }
                }
            }

            if (bestVf) {
                result.set(ri, bestVf);
            }
        });

        return result;
    }

    /**
     * Loads the playlists stored in the project folder (or `folder`) in the format
     * used by the rest of the app: { plId: { title, video_ids, file } }.
     */
    async loadPlaylists(folder = this.dir) {
        const playlists = {};
        const analysis = await this.analyzeFolder(folder);
        if (!analysis) return playlists;

        const { main, videos } = analysis;
        const { id, title } = this.columnIndexes(main.headers);
        if (id === -1) return playlists;

        const matches = this.matchRowsToFiles(main.headers, main.rows, videos);
        main.rows.forEach((row, ri) => {
            const vf = matches.get(ri);
            if (!vf) return;
            const plId = this.helper.cleanId(row[id]);
            const plTitle = (title !== -1 && row[title]) ? row[title].trim() : `Playlist ${plId}`;

            const vRows = this.helper.parseCSV(vf.content, vf.delimiter);
            const vHeaders = vRows[0] || [];
            const vidIdx = vHeaders.findIndex(h => TAKEOUT_VIDEO_ID_HEADERS.includes(h));
            const videoIds = [];
            if (vidIdx !== -1) {
                for (let r = 1; r < vRows.length; r++) {
                    const v = vRows[r][vidIdx] ? this.helper.cleanId(vRows[r][vidIdx]) : '';
                    if (v) videoIds.push(v);
                }
            }
            playlists[plId] = { title: plTitle, video_ids: videoIds, file: vf.path };
        });
        if (this.helper) this.helper.playlists = playlists;
        return playlists;
    }

    // ------------------------------------------------------------ CSV helpers

    csvField(value, delimiter) {
        const s = String(value ?? '');
        return (s.includes(delimiter) || s.includes('"') || s.includes('\n') || s.includes('\r'))
            ? `"${s.replace(/"/g, '""')}"`
            : s;
    }

    buildCsv(headers, rows, delimiter, bom) {
        const lines = [headers, ...rows].map(r => r.map(f => this.csvField(f, delimiter)).join(delimiter));
        return (bom ? '\uFEFF' : '') + lines.join('\r\n') + '\r\n';
    }

    /** Re-shapes a row from one header layout to another (matching by column name / role). */
    remapRow(srcHeaders, srcRow, dstHeaders) {
        const srcIdx = this.columnIndexes(srcHeaders);
        const dstIdx = this.columnIndexes(dstHeaders);
        return dstHeaders.map((h, i) => {
            if (i === dstIdx.id) return srcRow[srcIdx.id] ?? '';
            if (i === dstIdx.title) return srcRow[srcIdx.title] ?? '';
            const si = srcHeaders.indexOf(h);
            return si !== -1 ? (srcRow[si] ?? '') : '';
        });
    }

    // ----------------------------------------------------------------- import

    /**
     * Builds an import "source" from YouTube Data API results, shaped like an analysed
     * Takeout folder, so both paths share one merge implementation.
     */
    async sourceFromApi(apiResult) {
        // Keep the installed CSV format but never derive filenames from titles.
        const existing = await this.analyzeFolder(this.dir);
        const videoHeaders = existing?.videos[0].headers || DEFAULT_VIDEO_HEADERS;
        const mainHeaders = existing?.main.headers || DEFAULT_MAIN_HEADERS;
        const delimiter = existing?.main.delimiter || ',';
        const idIdx = this.columnIndexes(mainHeaders);

        const ids = new Set();
        const rows = [];
        const videos = [];

        for (const pl of apiResult.playlists) {
            const id = typeof pl?.id === 'string' ? pl.id : '';
            const name = apiPlaylistFilename(id);
            if (!name || ids.has(id) || !Array.isArray(pl.videoIds)) {
                throw new Error('YouTube returned an invalid, incomplete or duplicate playlist. Existing playlist files were not changed.');
            }
            ids.add(id);

            const row = new Array(mainHeaders.length).fill('');
            row[idIdx.id] = id;
            if (idIdx.title !== -1) row[idIdx.title] = pl.title;
            rows.push(row);

            const videoRows = pl.videoIds.map((vid, i) => [vid, pl.addedAt?.[i] || '']);
            videos.push({
                name,
                content: this.buildCsv(videoHeaders, videoRows, delimiter, false),
                headers: videoHeaders,
                delimiter
            });
        }

        return {
            dir: null,
            fromApi: true,
            main: { name: DEFAULT_MAIN_FILE_NAME, headers: mainHeaders, rows, delimiter, hadBom: false },
            videos
        };
    }

    /**
     * Build and check the complete replacement before handing it to the filesystem
     * transaction. In particular, do not treat an empty API channel as permission
     * to clear a local Takeout backup.
     */
    async replaceSource(source) {
        const { name, headers, rows, delimiter, hadBom } = source.main;
        const { id } = this.columnIndexes(headers);
        if (!rows.length || !source.videos.length) {
            throw new Error('No playlists to replace with. Existing playlist files were not changed.');
        }

        const matches = this.matchRowsToFiles(headers, rows, source.videos);
        const ids = new Set();
        const files = [];
        const names = new Set([name.toLowerCase()]);
        for (const [index, row] of rows.entries()) {
            const playlistId = id < 0 ? '' : this.helper.cleanId(row[id] || '');
            const video = matches.get(index);
            if (!playlistId || !video || ids.has(playlistId) || names.has(video.name.toLowerCase())) {
                throw new Error('Some incoming playlists could not be matched to unique CSV files. Existing playlist files were not changed.');
            }
            const content = video.path ? await window.electronAPI.readFile(video.path) : video.content;
            if (typeof content !== 'string' || !content.length) {
                throw new Error(`Could not read "${video.name}". Existing playlist files were not changed.`);
            }
            const format = this.helper.detectCSVFormat(content);
            if (format.headers.length !== 2 || !format.headers.some(h => TAKEOUT_VIDEO_ID_HEADERS.includes(h))) {
                throw new Error(`Invalid playlist CSV "${video.name}". Existing playlist files were not changed.`);
            }
            ids.add(playlistId);
            names.add(video.name.toLowerCase());
            files.push({ name: video.name, content });
        }
        files.push({ name, content: this.buildCsv(headers, rows, delimiter, hadBom) });

        const result = await window.electronAPI.replacePlaylistFiles(files);
        if (!result?.success) throw new Error(result?.error || 'Could not replace the playlist files.');
        return {
            copied: rows.length, skipped: 0, removed: result.removed,
            playlists: rows.length, dropped: 0, backupPath: result.backupPath
        };
    }

    /**
     * Merges `source` into the project folder.
     * mode: 'replace'   - a) delete the old CSVs, copy the new ones
     *       'add'       - b) only add video files / playlists that are not present yet
     *       'overwrite' - c) add missing and replace existing ones with the new versions
     * Afterwards the main index lists exactly the playlists that have a video file.
     */
    async importSource(source, mode) {
        if (mode === 'replace') return this.replaceSource(source);
        await window.electronAPI.ensureDir(this.dir);
        const dest = await this.analyzeFolder(this.dir);
        const stats = { copied: 0, skipped: 0, removed: 0, playlists: 0, dropped: 0 };

        const srcMatches = this.matchRowsToFiles(source.main.headers, source.main.rows, source.videos);
        const dstMatches = dest ? this.matchRowsToFiles(dest.main.headers, dest.main.rows, dest.videos) : new Map();

        // ---- 1. video files
        const existingNamesBefore = new Set((await window.electronAPI.readDir(this.dir)).map(n => n.toLowerCase()));
        const copiedFileNames = new Set();
        const oldMatchedIds = new Set();
        if (dest && source.fromApi) {
            const idCol = this.columnIndexes(dest.main.headers).id;
            for (const ri of dstMatches.keys()) {
                oldMatchedIds.add(this.helper.cleanId(dest.main.rows[ri][idCol] || ''));
            }
        }
        const sourceIdsByFile = new Map();
        if (source.fromApi) {
            const idCol = this.columnIndexes(source.main.headers).id;
            for (const [ri, vf] of srcMatches) {
                sourceIdsByFile.set(vf, this.helper.cleanId(source.main.rows[ri][idCol] || ''));
            }
        }

        for (const vf of source.videos) {
            const lowerName = vf.name.toLowerCase();
            const exists = existingNamesBefore.has(lowerName);
            if (mode === 'add' && (source.fromApi
                ? oldMatchedIds.has(sourceIdsByFile.get(vf)) : exists)) {
                stats.skipped++;
                continue;
            }

            const target = `${this.dir}/${vf.name}`;
            let ok;
            if (vf.path) ok = await window.electronAPI.copyFile(vf.path, target, true);
            else ok = await window.electronAPI.writeFile(target, vf.content);
            if (ok) {
                stats.copied++;
                copiedFileNames.add(lowerName);
            } else if (source.fromApi) {
                throw new Error(`Could not update playlist file "${vf.name}".`);
            }
        }

        // ---- 2. main index rows according to mode (a / b / c)
        const headers = dest ? dest.main.headers : source.main.headers;
        const delimiter = dest ? dest.main.delimiter : source.main.delimiter;
        const bom = dest ? dest.main.hadBom : source.main.hadBom;
        const mainName = dest ? dest.main.name : source.main.name;
        const idCol = this.columnIndexes(headers).id;

        const candidateRows = [];

        if (!dest) {
            for (let ri = 0; ri < source.main.rows.length; ri++) {
                if (!srcMatches.has(ri)) continue;
                const mapped = this.remapRow(source.main.headers, source.main.rows[ri], headers);
                const plId = this.helper.cleanId(mapped[idCol] || '');
                if (plId) candidateRows.push(mapped);
            }
        } else if (mode === 'add') {
            const existingIds = new Set();
            const existingFiles = new Set();
            for (let di = 0; di < dest.main.rows.length; di++) {
                const row = dest.main.rows[di];
                const plId = this.helper.cleanId(row[idCol] || '');
                if (!plId) continue;
                const vf = dstMatches.get(di);
                if (source.fromApi && !vf) continue;
                existingIds.add(plId);
                if (vf) existingFiles.add(vf.name.toLowerCase());
                candidateRows.push(row);
            }
            for (let ri = 0; ri < source.main.rows.length; ri++) {
                const vf = srcMatches.get(ri);
                if (!vf) continue;
                const lowerName = vf.name.toLowerCase();
                const mapped = this.remapRow(source.main.headers, source.main.rows[ri], headers);
                const plId = this.helper.cleanId(mapped[idCol] || '');
                if (!plId || existingIds.has(plId) || existingFiles.has(lowerName)) continue;
                existingIds.add(plId);
                existingFiles.add(lowerName);
                candidateRows.push(mapped);
            }
        } else if (mode === 'overwrite') {
            const newIds = new Set();
            const newFiles = new Set();
            const newRows = [];
            for (let ri = 0; ri < source.main.rows.length; ri++) {
                const vf = srcMatches.get(ri);
                if (!vf) continue;
                const mapped = this.remapRow(source.main.headers, source.main.rows[ri], headers);
                const plId = this.helper.cleanId(mapped[idCol] || '');
                if (!plId) continue;
                newIds.add(plId);
                newFiles.add(vf.name.toLowerCase());
                newRows.push(mapped);
            }
            for (let di = 0; di < dest.main.rows.length; di++) {
                const row = dest.main.rows[di];
                const plId = this.helper.cleanId(row[idCol] || '');
                const vf = dstMatches.get(di);
                if (!plId || newIds.has(plId)) continue;
                if (vf && newFiles.has(vf.name.toLowerCase())) continue;
                candidateRows.push(row);
            }
            candidateRows.push(...newRows);
        }

        // ---- 3. keep ONLY playlists whose video file is actually present in this.dir
        const afterNames = (await window.electronAPI.readDir(this.dir))
            .filter(n => n.toLowerCase().endsWith('.csv') && n.toLowerCase() !== mainName.toLowerCase());
        const present = [];
        for (const n of afterNames) {
            const content = await window.electronAPI.readFile(`${this.dir}/${n}`);
            if (!content) continue;
            const fmt = this.helper.detectCSVFormat(content);
            if (fmt.headers.length === 2 && fmt.headers.some(h => TAKEOUT_VIDEO_ID_HEADERS.includes(h))) {
                present.push({ name: n, path: `${this.dir}/${n}` });
            }
        }

        const matches = this.matchRowsToFiles(headers, candidateRows, present);
        const finalRows = candidateRows.filter((_, i) => matches.has(i));
        stats.playlists = finalRows.length;
        stats.dropped = candidateRows.length - finalRows.length;

        const indexWritten = await window.electronAPI.writeFile(
            `${this.dir}/${mainName}`, this.buildCsv(headers, finalRows, delimiter, bom)
        );
        if (!indexWritten) throw new Error('Could not write the playlist index.');
        return stats;
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = TakeoutManager;
}
