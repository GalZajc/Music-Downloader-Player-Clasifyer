/* Channel and upload date of a YouTube video. They come from the Song Stats tables; what is missing there
   is remembered from yt-dlp in YouTube_Backup_Data/video_info.json. Runs in the main process. */
const fs = require('fs');
const path = require('path');
const { statsFolders, readVideoFacts } = require('./songTable');

class VideoDetails {
    constructor(appDir) {
        this.appDir = appDir;
        this.file = path.join(appDir, 'YouTube_Backup_Data', 'video_info.json');
        this.own = null;        // { videoId: { channel, published } } from yt-dlp
        this.tables = null;     // the same from Song Stats
        this.tablesFor = null;
    }

    load() {
        if (this.own) return;
        try {
            this.own = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        } catch (error) {
            if (error.code !== 'ENOENT') console.warn('[Video details] File not readable, starting anew:', error.message);
            this.own = {};
        }
    }

    known(id, musicDirectory) {
        this.load();
        if (!this.tables || this.tablesFor !== musicDirectory) {
            this.tables = readVideoFacts(statsFolders(musicDirectory, this.appDir));
            this.tablesFor = musicDirectory;
        }
        return this.tables.get(id) ?? this.own[id] ?? null;
    }

    /** Keeps the two values from yt-dlp's description of a video and returns them. */
    remember(id, info) {
        this.load();
        const details = {
            channel: info.channel || info.uploader || '',
            published: (info.upload_date || '').replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
        };
        this.own[id] = details;
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.own, null, 1) + '\n');
        fs.renameSync(`${this.file}.tmp`, this.file);
        return details;
    }
}

module.exports = { VideoDetails };
