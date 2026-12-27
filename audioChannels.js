/* Decides whether a song really is stereo. Old uploads are often two identical channels, so the
   channel count of the file says little; the difference between left and right is measured instead. */
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const run = require('util').promisify(execFile);

// ------------------------------------------------------------------ settings
const WORKERS = 3;
const SAVE_DELAY_MS = 1500;
const EXCERPT = ['-ss', '30', '-t', '15'];   // enough to prove stereo; mono is confirmed on the whole song
const EXCERPT_STEREO_DB = -30;               // difference signal relative to the sum signal
const FULL_STEREO_DB = -45;                  // measured: mono songs are below -60 dB, stereo ones above -28 dB
const SILENCE_DB = -80;

const FILTER = '[0:a:0]aformat=channel_layouts=stereo,asplit[a][b];'
    + '[a]pan=mono|c0=.5*c0+.5*c1,volumedetect[sum];[b]pan=mono|c0=.5*c0-.5*c1,volumedetect[difference]';

async function isStereo(file, excerpt, threshold) {
    const process = run('ffmpeg', [
        '-hide_banner', '-nostdin', '-nostats', ...excerpt, '-i', file, '-filter_complex', FILTER,
        '-map', '[sum]', '-f', 'null', '-', '-map', '[difference]', '-f', 'null', '-'
    ], { windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    // The measurement must not slow down typing and playback.
    try { os.setPriority(process.child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* Already finished. */ }
    const { stderr } = await process;
    // Both filters report under their position in the graph; the sum signal comes first.
    const levels = [...stderr.matchAll(/Parsed_volumedetect_(\d+).*?mean_volume:\s*(-?[\d.]+)/g)]
        .sort((a, b) => a[1] - b[1]).map(match => Number(match[2]));
    if (levels.length !== 2) return null;
    const [sum, difference] = levels;
    return difference > SILENCE_DB && difference - sum > threshold;
}

async function detectChannels(file) {
    if (await isStereo(file, EXCERPT, EXCERPT_STEREO_DB)) return 'Stereo';
    const stereo = await isStereo(file, [], FULL_STEREO_DB);
    return stereo === null ? null : stereo ? 'Stereo' : 'Mono';
}

/** Analyses requested songs in the background and remembers the results in `cacheFile`. */
class ChannelAnalyzer {
    constructor(cacheFile, onResult, detect = detectChannels) {
        this.cacheFile = cacheFile;
        this.onResult = onResult;
        this.detect = detect;
        this.queue = [];
        this.active = new Set();
        this.failed = new Set();
        this.saveTimer = null;
        try {
            this.cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        } catch {
            this.cache = {}; // Missing or damaged: every value can be measured again.
        }
    }

    known(id) {
        return this.cache[id]?.channels;
    }

    /** Replaces the waiting songs, so scrolling past thousands of rows does not queue them all. */
    request(songs) {
        this.queue = songs.filter(song => !this.active.has(song.id) && !this.failed.has(song.id));
        while (this.active.size < WORKERS && this.queue.length) this.next();
    }

    async next() {
        const song = this.queue.shift();
        if (!song) return;
        this.active.add(song.id);
        try {
            const { size } = await fs.promises.stat(song.path);
            if (this.cache[song.id]?.size !== size) {
                const channels = await this.detect(song.path);
                if (!channels) throw new Error('no audio level');
                this.cache[song.id] = { size, channels };
                this.saveTimer ??= setTimeout(() => this.save(), SAVE_DELAY_MS);
                this.onResult(song.id, channels);
            }
        } catch (error) {
            this.failed.add(song.id);
            console.warn(`[Channels] ${song.path}: ${error.message.split('\n')[0]}`);
        } finally {
            this.active.delete(song.id);
            this.next();
        }
    }

    save() {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
        const temp = `${this.cacheFile}.tmp`;
        try {
            fs.writeFileSync(temp, JSON.stringify(this.cache));
            fs.renameSync(temp, this.cacheFile);
        } catch (error) {
            console.warn('[Channels] Cache not saved:', error.message);
        }
    }

    /** Drops waiting work and stores what is already known. */
    stop() {
        this.queue = [];
        if (this.saveTimer) this.save();
    }
}

module.exports = { ChannelAnalyzer, detectChannels };
