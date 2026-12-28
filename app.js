// MP3 Category Player - Web Version
const SEEK_SECONDS = 5; // same as in the search window
const DEFAULT_SETTINGS = {
    language: '',                   // like the system
    startAutoNext: true,            // the three check boxes below the timeline when the program starts
    startNormalize: true,
    startMono: false,
    showTransportButtons: true,
    toolbarInWindow: false,
    blueTitleButtons: false,
    showClassificationFrame: false,
    alwaysShowCustomFields: false,
    darkColumns: true,
    fitColumnWidths: false,         // false: all columns are equally wide
    miniPictureShape: 'wide',       // or 'square'
    sidebarPictureShape: 'square',  // or 'wide'
    tablePictureShape: 'wide',      // or 'square'
    windowShade: 0.1,               // 0 black, 1 white
    boxShade: 0.2,
    aiProgram: 'auto',              // or a key of PROGRAMS in aiPrograms.js
    tableInPrompt: false,
    markSpelling: false             // underlines in the description for the AI
};
const PICTURE_RATIOS = { wide: 16 / 9, square: 1 };

class MP3CategoryPlayer {
    constructor() {
        this.musicDirectory = null;
        this.allSongNames = [];
        this.unclassifiedSongs = [];
        this.songPermutation = [];
        this.currentSongIndex = 0;
        this.currentSong = null;
        this.currentFileURL = null;
        this.isPlaying = false;
        this.isPaused = false;
        this.autoNextEnabled = true;
        this.normalizeEnabled = true;
        this.monoEnabled = false;
        this.classificationColumns = [];
        this.classifiedSongs = {};
        this.config = {};
        this.allPlaylists = [];
        this.selectedPlaylists = null;     // IDs; null: all
        this.selectedSongs = null;         // IDs; null: all
        this.allThumbnails = [];
        this.thumbnailFiles = new Map();   // id -> file name
        this.thumbnailUrl = null;          // address of the thumbnail folder ...
        this.thumbnailUrlFor = null;       // ... and the folder it belongs to
        this.playlistNames = new Map();    // song file name -> names of its playlists
        this.songsOutsidePlaylists = { noPlaylist: 0, notYouTube: 0 };
        this.videoDetails = new Map();     // id -> { channel, published } or null when unknown
        this.hoveredThumbnail = null;
        this.savingClassification = false;
        this.thumbnailVersions = new Map(); // id -> time a thumbnail was replaced
        this.sidebarChunkSize = 200;
        this.sidebarStart = 0;
        this.sidebarEnd = 0;
        this.sidebarRenderToken = 0;    // bumped on every full re-render; stale async renders self-cancel
        this.sidebarRendering = false;  // true while a full render is in flight
        this.sidebarLoadingChunk = false; // true while loadMore/loadPrev is in flight
        this.playToken = 0;               // guards async playSong against overlapping calls
        this.playingOutsideList = false;  // the current song was opened from the search window
        this.songDurations = {}; // Cache for song durations
        this.songPeaks = {};     // Cache for song volume peaks

        // YouTube Backup integration
        this.ytBackup = null;
        this.takeoutManager = null;
        this.pendingImportContext = null;
        this.ytCredsAfterSave = null;
        this.backupPlaylists = {};
        this.backupPlaylistVars = {};
        this.lastPlaylistClickIndex = undefined;
        this.lastUnavailableClickIndex = undefined;
        this.lastDeletedClickIndex = undefined;
        this.uiListenersBound = false;
        this.mediaKeysBound = false;
        this.audioEventsBound = false;
        this.searchWindowBound = false;
        this.isInitializing = false;

        // Portable storage: user files live in sub-folders of the project folder
        this.CLASSIFICATIONS_DIR_NAME = 'Song Classifications';
        this.PERMUTATIONS_DIR_NAME = 'Saved Permutation Configs';
        this.appPath = null;

        // Everything that a button or a shortcut can start
        this.actions = {
            search: () => window.electronAPI.openSearch(),
            settings: () => this.settingsDialog.open(),
            download: () => this.openBackupModal(),
            permutation: () => this.openPermutationModal(),
            browse: () => this.browseMusicDirectory(),
            importCSV: () => this.importCSV(),
            exportCSV: () => this.exportCSV(),
            confirm: () => this.saveClassification(),
            playPause: () => this.togglePlayPause(),
            seekBack: () => { this.audioPlayer.currentTime -= SEEK_SECONDS; },
            seekForward: () => { this.audioPlayer.currentTime += SEEK_SECONDS; },
            previous: () => this.previousSong(),
            next: () => this.nextSong(),
            mini: () => this.miniPlayer.toggle(),
            fit: () => this.fitWindowToColumns(),
            fitHeight: () => this.fitWindowHeight()
        };
        this.miniPlayer = createMiniPlayer({
            getPictureUrl: () => this.currentSong ? this.getThumbnailUrl(this.currentSong.fileName) : null,
            getRatio: () => PICTURE_RATIOS[this.getSettings().miniPictureShape],
            togglePlay: () => this.togglePlayPause(),
            seek: (part) => { if (this.audioPlayer.duration) this.audioPlayer.currentTime = part * this.audioPlayer.duration; },
            onNormal: () => this.centerCurrentSong()
        });
        this.settingsDialog = createSettingsDialog({
            getSettings: () => this.getSettings(),
            change: (values, save) => this.changeSettings(values, save),
            actions: this.actions
        });
        this.smartPermutation = createSmartPermutation({
            getLibrary: () => this.getLibrarySnapshot(),
            getSettings: () => this.getSettings(),
            getManualChoice: () => this.getManualChoice()
        });
        this.sortings = createSortings({
            getLibrary: () => this.getLibrarySnapshot(),
            getSettings: () => this.getSettings(),
            getChosenSongs: () => this.getChosenSongs(),
            getId: (name) => this.getSongIdentifier(name),
            getContext: () => this.smartPermutation.enabled ? this.smartPermutation.state.prompt.trim() : '',
            hidden: this.hiddenItems('hiddenSortings'),
            file: this.permutationFile()
        });
        this.configPicker = createConfigPicker({
            button: document.getElementById('importConfigBtn'),
            getFolder: () => this.getPortableDir(this.PERMUTATIONS_DIR_NAME),
            load: (file) => this.importConfigFromPath(file),
            hidden: this.hiddenItems('hiddenPermutations')
        });
        i18n.onChange(() => this.showLanguage());

        this.audioPlayer = document.getElementById('audioPlayer');
        this.timeline = document.getElementById('timeline');
        this.currentTimeDisplay = document.getElementById('currentTime');
        this.durationDisplay = document.getElementById('duration');

        this.initAudioContext();
        this.init();
    }

    async init() {
        if (this.isInitializing) return;
        this.isInitializing = true;

        try {
        await this.loadConfig();
        this.applySettings();
        await this.loadClassificationConfig();
        this.fitWindowToColumns();
        this.setupEventListeners();
        this.setStartOptions();
        this.setupMediaKeys();
        this.setupAudioEvents();
        this.setupSearchWindow();
        this.updateStats();

        if (this.musicDirectory) {
            this.playlistDirectory = this.musicDirectory.split('/').slice(0, -1).join('/') + '/Playlists';
            this.thumbnailDirectory = this.musicDirectory.split('/').slice(0, -1).join('/') + '/Thumbnails';
            await this.loadPlaylists();
        }

        await this.checkFirstTimeSetup();
        await this.initYTBackup(); // WAIT for sync to complete
        } finally {
            this.isInitializing = false;
        }
    }

    // ---------------------------------------------------------------------
    // Settings; they are kept in Config.json
    // ---------------------------------------------------------------------

    getSettings() {
        const settings = Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([name, normal]) =>
            [name, typeof this.config[name] === typeof normal ? this.config[name] : normal]));
        return { ...settings, shortcuts: this.config.shortcuts };
    }

    /** `save` is false while a slider is still being moved. */
    changeSettings(values, save = true) {
        const columns = this.measureColumns();
        Object.assign(this.config, values);
        this.applySettings();
        if (columns && Math.abs(columns.needed - columns.visible) <= 1) this.fitWindowToColumns(); // it still fits
        if (save) void this.saveConfig();
    }

    applySettings() {
        const settings = this.getSettings();
        shortcuts.set(settings.shortcuts);
        i18n.setLanguage(settings.language);
        document.getElementById('transportButtons').hidden = !settings.showTransportButtons;
        document.getElementById('toolbar').hidden = !settings.toolbarInWindow;
        for (const id of ['smartWish', 'sortWish']) document.getElementById(id).spellcheck = settings.markSpelling;
        for (const id of ['downloadMusicBtn', 'createPermutationBtn']) document.getElementById(id).hidden = settings.toolbarInWindow;
        for (const [name, active] of Object.entries({
            'no-frame': !settings.showClassificationFrame,
            'custom-fields': settings.alwaysShowCustomFields,
            'dark-columns': settings.darkColumns,
            'fit-columns': settings.fitColumnWidths,
            'blue-buttons': settings.blueTitleButtons,
            'wide-pictures': settings.sidebarPictureShape === 'wide'
        })) document.body.classList.toggle(name, active);
        window.electronAPI.setWindowColor(window.songUtils.applyShades(settings.windowShade, settings.boxShade).window);
        this.measureColumns();
        this.showShortcuts();
        window.electronAPI.notifySearch('interface', this.getInterface());
    }

    setStartOptions() {
        const { startAutoNext, startNormalize, startMono } = this.getSettings();
        for (const [id, checked] of [['autoNextCheck', startAutoNext], ['normalizeCheck', startNormalize], ['monoCheck', startMono]]) {
            const box = document.getElementById(id);
            box.checked = checked;
            box.dispatchEvent(new Event('change'));
        }
    }

    /** What the search window shares with this one. */
    getInterface() {
        const { windowShade, boxShade, tablePictureShape } = this.getSettings();
        return { language: i18n.language, shortcuts: shortcuts.all, windowShade, boxShade, tablePictureShape };
    }

    showShortcuts() {
        for (const button of document.querySelectorAll('[data-shortcut]')) {
            const keys = shortcuts.label(button.dataset.shortcut);
            button.title = (keys ? `(${keys}) ` : '') + t(button.dataset.description);
        }
        const keys = shortcuts.label('confirm');
        document.getElementById('confirmHint').textContent = keys ? tf('(press {0} to confirm)', keys === 'Enter' ? '⏎' : keys) : '';
    }

    /** Texts that are put together in code and so are not reached by the change of language itself. */
    showLanguage() {
        this.showShortcuts();
        this.updateStats();
        this.fitDownloadHeader();
        document.querySelectorAll('.other-input').forEach(input => { input.placeholder = t('Enter custom value...'); });
        this.renderBackupPlaylistList();
    }

    async browseMusicDirectory() {
        const dir = await window.electronAPI.selectDirectory();
        if (dir) await this.loadMusicFromDirectory(dir);
    }

    /** Width of all classification columns and of the space for them. */
    measureColumns() {
        const columns = document.getElementById('classificationsContent');
        const last = columns?.lastElementChild;
        if (!last) return null;
        const needed = last.getBoundingClientRect().right - columns.getBoundingClientRect().left;
        document.body.style.setProperty('--columns-width', `${needed}px`);
        return { needed, visible: columns.parentElement.clientWidth };
    }

    /** Makes the window just wide enough for all classification columns. */
    fitWindowToColumns() {
        const columns = this.measureColumns();
        if (columns) void window.electronAPI.fitWindowWidth(window.innerWidth - columns.visible + columns.needed);
    }

    /** Moves the lower edge of the window to the end of the longest column. */
    fitWindowHeight() {
        const contents = [...document.querySelectorAll('#classificationsContent .column-content')];
        if (!contents.length) return;
        const missing = contents.map(content => {
            const end = content.lastElementChild.offsetParent ? content.lastElementChild : content.lastElementChild.previousElementSibling; // the custom field may be hidden
            const needed = end.getBoundingClientRect().bottom + content.scrollTop - content.getBoundingClientRect().top
                + parseFloat(getComputedStyle(content).paddingBottom);
            return needed - content.clientHeight;
        });
        void window.electronAPI.fitWindowHeight(window.innerHeight + Math.max(...missing));
    }

    initAudioContext() {
        try {
            this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            this.source = this.audioCtx.createMediaElementSource(this.audioPlayer);

            // Compressor for normalization
            this.compressor = this.audioCtx.createDynamicsCompressor();
            this.compressor.threshold.setValueAtTime(-24, this.audioCtx.currentTime);
            this.compressor.knee.setValueAtTime(30, this.audioCtx.currentTime);
            this.compressor.ratio.setValueAtTime(12, this.audioCtx.currentTime);
            this.compressor.attack.setValueAtTime(0.003, this.audioCtx.currentTime);
            this.compressor.release.setValueAtTime(0.25, this.audioCtx.currentTime);

            // Node for Mono
            this.monoNode = this.audioCtx.createGain();
            this.monoNode.channelCount = 1;
            this.monoNode.channelCountMode = 'explicit';
            this.monoNode.channelInterpretation = 'speakers';

            this.audioPlayer.crossOrigin = "anonymous";

            // Connect chain
            this.source.connect(this.compressor);
            this.compressor.connect(this.monoNode);
            this.monoNode.connect(this.audioCtx.destination);

            console.log('AudioContext initialized. State:', this.audioCtx.state);
            this.updateAudioSettings();
        } catch (e) {
            console.error('Web Audio API not supported', e);
        }
    }

    updateAudioSettings() {
        if (!this.monoNode) return;

        // Normalization
        // Normalization
        if (this.normalizeEnabled) {
            // Simple linear normalization: Gain = 1 / peak
            // Lookup key handling: try full name, then basename
            let peak = 1.0;
            let lookupKey = this.currentSong ? (this.currentSong.fileName || this.currentSong.name || '') : '';

            if (this.currentSong) {
                // Task 25: Use getConfigKey for consistent lookup (ID-based if YT)
                const filename = this.currentSong.fileName || this.currentSong.name || '';
                lookupKey = this.getConfigKey(filename);

                if (this.songPeaks[lookupKey] !== undefined) {
                    peak = this.songPeaks[lookupKey];
                } else {
                    console.warn(`[Normalization] Peak not found for key: '${lookupKey}'. Available keys: ${Object.keys(this.songPeaks).length}`);
                }
            }

            // Protect against zero or tiny peaks
            if (peak < 0.01) peak = 1.0;

            const gain = 1.0 / peak;

            // Bypass compressor for this simple logic
            this.compressor.threshold.setValueAtTime(0, this.audioCtx.currentTime);
            this.compressor.ratio.setValueAtTime(1, this.audioCtx.currentTime);

            console.log(`[Normalization Debug] Song: ${lookupKey}`);
            console.log(`[Normalization Debug] Peak: ${peak}, Gain Calculated: ${gain}`);

            this.monoNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
            this.monoNode.gain.setValueAtTime(gain, this.audioCtx.currentTime);

            console.log(`[Normalization Debug] Applied Gain: ${this.monoNode.gain.value}`);
        } else {
            // Restore default compressor settings for "Standard" mode
            this.compressor.threshold.setValueAtTime(-24, this.audioCtx.currentTime);
            this.compressor.ratio.setValueAtTime(12, this.audioCtx.currentTime);
            this.compressor.knee.setValueAtTime(30, this.audioCtx.currentTime);
            this.compressor.attack.setValueAtTime(0.003, this.audioCtx.currentTime);
            this.compressor.release.setValueAtTime(0.25, this.audioCtx.currentTime);

            this.monoNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
            this.monoNode.gain.setValueAtTime(1.0, this.audioCtx.currentTime);
            console.log(`[Normalization Debug] Normalization DISABLED. Compressor Restored.`);
        }

        // Mono toggle
        if (this.monoEnabled) {
            this.monoNode.channelCount = 1;
        } else {
            this.monoNode.channelCount = 2;
        }
    }

    async loadPlaylists() {
        await this.readPlaylists();

        this.playlistNames = new Map();
        for (const playlist of this.allPlaylists) {
            for (const song of new Set(playlist.songs)) {
                if (!this.playlistNames.has(song)) this.playlistNames.set(song, []);
                this.playlistNames.get(song).push(playlist.name);
            }
        }
        const notYouTube = this.allSongNames.filter(song => !this.isYouTubeSong(song.name)).length;
        const onPlaylist = new Set([...this.playlistNames.keys()].map(name => this.getSongIdentifier(name)));
        const noPlaylist = this.allSongNames.filter(song => this.isYouTubeSong(song.name) && !onPlaylist.has(this.getSongIdentifier(song.name))).length;
        this.songsOutsidePlaylists = { noPlaylist, notYouTube };
    }

    async readPlaylists() {
        try {
            // Load JSON map: { plId: [videoId, ...] }
            const rawData = await window.electronAPI.readPlaylistData();
            if (!rawData) {
                console.log('No playlist_data.json found.');
                this.allPlaylists = [];
                return;
            }

            // Build map of VideoID -> Song Name (from valid files)
            const idToSong = {};

            this.allSongNames.forEach(song => {
                if (this.isYouTubeSong(song.name)) {
                    const vidId = this.getSongIdentifier(song.name);
                    if (vidId) {
                        idToSong[vidId] = song.name;
                    }
                }
            });

            const playlists = [];
            for (const plId in rawData) {
                const plData = rawData[plId];
                let vidIds = [];
                let plName = plId;

                // Support both legacy array [id, id] and new object { title, video_ids }
                if (Array.isArray(plData)) {
                    vidIds = plData;
                } else if (plData && plData.video_ids) {
                    vidIds = plData.video_ids;
                    plName = plData.title || plId;
                }

                if (!Array.isArray(vidIds)) continue;

                const songs = vidIds.map(vid => idToSong[vid]).filter(Boolean);

                if (songs.length > 0) {
                    playlists.push({
                        id: plId, // Task 10: Store ID for robust identification
                        name: plName,
                        songs: songs,
                        count: songs.length
                    });
                }
            }

            this.allPlaylists = playlists;
            console.log(`Loaded ${playlists.length} playlists from JSON.`);
            window.electronAPI.notifySearch('library');

        } catch (err) {
            console.error('Failed to load playlists:', err);
            this.allPlaylists = [];
        }
    }

    async loadThumbnails() {
        if (!this.thumbnailDirectory) return;
        try {
            const files = await window.electronAPI.readDir(this.thumbnailDirectory);
            this.allThumbnails = files.filter(window.songUtils.isThumbnail);
            this.thumbnailFiles = new Map(this.allThumbnails.map(file => [this.getSongIdentifier(file), file]).reverse()); // the first one wins
            console.log('Loaded thumbnails from', this.thumbnailDirectory, ':', this.allThumbnails.length);
        } catch (err) {
            console.error('Failed to load thumbnails:', err);
            this.allThumbnails = [];
            this.thumbnailFiles = new Map();
        }
    }

    async loadConfig() {
        const config = await window.electronAPI.loadConfig();
        if (config) {
            this.config = config;
            this.songDurations = config.songDurations || {};
            this.songPeaks = config.songPeaks || {};
            this.applyConfig(config);
        } else {
            this.config = {};
        }
    }

    async saveConfig() {
        this.config.songDurations = this.songDurations;
        this.config.songPeaks = this.songPeaks;
        await window.electronAPI.saveConfig(this.config);
    }

    /** Things that the user removed only from a menu; kept in the config under `key`. */
    hiddenItems(key) {
        return {
            has: id => Boolean(this.config[key]?.includes(id)),
            set: (id, hidden) => {
                const others = (this.config[key] ?? []).filter(other => other !== id);
                this.config[key] = hidden ? [...others, id] : others;
                return this.saveConfig();
            }
        };
    }

    /** The permutation file that was imported or exported last. */
    permutationFile() {
        const getPath = () => this.config.lastPermutationFile ?? '';
        return {
            get name() { return getPath().split(/[\\/]/).pop().replace(/\.json$/i, ''); },
            /** `edit(data)` changes the content of the file. */
            async change(edit) {
                const text = getPath() && await window.electronAPI.readFile(getPath());
                if (!text) return;
                const data = JSON.parse(text);
                edit(data);
                await window.electronAPI.saveCSV(getPath(), JSON.stringify(data, null, 2));
            }
        };
    }

    // ---------------------------------------------------------------------
    // Portable storage helpers
    // ---------------------------------------------------------------------

    /** Absolute path (forward slashes) of a sub-folder of the project folder. */
    async getPortableDir(dirName) {
        if (!this.appPath) {
            this.appPath = (await window.electronAPI.getAppPath()).replace(/\\/g, '/');
        }
        const dir = `${this.appPath}/${dirName}`;
        await window.electronAPI.ensureDir(dir);
        return dir;
    }

    isInsideDir(filePath, dir) {
        const norm = (p) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        return norm(filePath).startsWith(norm(dir) + '/');
    }

    /**
     * Resolves a remembered file path so the app keeps working when the project folder
     * is moved: use the stored path if it exists, otherwise look for the same file name
     * inside the portable folder. A file that lives elsewhere is copied into the portable
     * folder. Returns null when the file can't be found.
     */
    async resolvePortableFile(storedPath, dirName) {
        const dir = await this.getPortableDir(dirName);
        const baseName = storedPath.split(/[\\/]/).pop();

        if (await window.electronAPI.fileExists(storedPath)) {
            if (this.isInsideDir(storedPath, dir)) return storedPath;
            const copy = await window.electronAPI.copyIntoDir(storedPath, dir);
            return copy.path;
        }

        const candidate = `${dir}/${baseName}`;
        if (await window.electronAPI.fileExists(candidate)) return candidate;
        return null;
    }

    /** After a file was saved somewhere, make sure there is a copy in the portable folder. */
    async ensureCopyInDir(filePath, dirName) {
        const dir = await this.getPortableDir(dirName);
        if (this.isInsideDir(filePath, dir)) return filePath;
        const copy = await window.electronAPI.copyIntoDir(filePath, dir);
        return copy.path;
    }

    getConfigKey(filename) {
        // Task 25: Use ID as key if it matches "-(ID).ext" format at the end of the filename
        // This prevents re-analysis when filenames are sanitized/changed but ID is constant
        const match = filename.match(/-\(([\w-]{11})\)\.(mp3|wav|flac|m4a|ogg|webm|aac|opus)$/i);
        if (match) {
            return match[1]; // Return ID (11 chars)
        }
        return filename; // Return full filename if not a YouTube file format
    }

    async runStartupScan() {
        if (!this.allSongNames.length) return;

        // Check against cached durations and peaks using getConfigKey
        const missingDuration = [];
        const missingPeak = [];

        for (const s of this.allSongNames) {
            const key = this.getConfigKey(s.name);
            if (this.songDurations[key] === undefined) missingDuration.push(s);
            if (this.songPeaks[key] === undefined) missingPeak.push(s);
        }

        // Combine unique songs needing scan
        const scanSet = new Set([...missingDuration, ...missingPeak]);
        const scanList = Array.from(scanSet);

        if (scanList.length === 0) return;

        const modal = document.getElementById('startupScanModal');
        const progBar = document.getElementById('startupProgressBar');
        const progText = document.getElementById('startupProgressText');
        const progStatus = document.getElementById('startupStatus');

        if (progBar) progBar.style.width = '0%';
        if (progText) progText.textContent = '0%';
        if (progStatus) setText(progStatus, 'Initializing...');
        if (modal) modal.style.display = 'block';

        try {
            for (let i = 0; i < scanList.length; i++) {
                const song = scanList[i];
                const filePath = this.getFileForSong(song.name);
                const key = this.getConfigKey(song.name);

                if (progBar && progText) {
                    const pct = Math.round((i / scanList.length) * 100);
                    progBar.style.width = `${pct}%`;
                    progText.textContent = `${pct}%`;
                    if (progStatus) setText(progStatus, `Analyzing: ${song.name}`);
                }

                if (filePath) {
                    // Check individually again just to be sure we don't overwrite if present
                    if (this.songDurations[key] === undefined) {
                        const dur = await window.electronAPI.getDuration(filePath);
                        if (dur) this.songDurations[key] = dur;
                    }
                    if (this.songPeaks[key] === undefined) {
                        const peak = await window.electronAPI.getAudioPeak(filePath);
                        // peak is now linear amplitude (e.g. 0.8), or 1.0 on error
                        if (peak !== null) this.songPeaks[key] = peak;
                    }
                }
            }
        } finally {
            if (modal) modal.style.display = 'none';
        }
        await this.saveConfig();
        window.electronAPI.notifySearch('library');
    }

    async checkFirstTimeSetup() {
        if (this.config.musicDirectory) {
            // Auto-load if we have a directory saved
            await this.loadMusicFromDirectory(this.config.musicDirectory);

            if (this.config.lastCSVFile) {
                const csvPath = await this.resolvePortableFile(this.config.lastCSVFile, this.CLASSIFICATIONS_DIR_NAME);
                if (csvPath) {
                    this.config.lastCSVFile = csvPath;
                    await this.importCSVFromPath(csvPath);
                }
            }

            // Run startup scan AFTER loading music
            await this.runStartupScan();

            if (this.config.lastPermutationFile) {
                try {
                    const permPath = await this.resolvePortableFile(this.config.lastPermutationFile, this.PERMUTATIONS_DIR_NAME);
                    if (permPath) {
                        this.config.lastPermutationFile = permPath;
                        console.log('Restoring last permutation config:', permPath);
                        await this.importConfigFromPath(permPath);
                    }
                    // Automatically create permutation from the loaded config
                    await this.createPermutation();
                } catch (e) {
                    console.error('Failed to restore last permutation:', e);
                }
            }

            this.closeSetupModal();
        } else {
            this.showSetupModal();
        }
    }

    showSetupModal() {
        const modal = document.getElementById('setupModal');
        if (modal) {
            modal.style.display = 'block';
        }
    }

    closeSetupModal() {
        const modal = document.getElementById('setupModal');
        if (modal) {
            modal.style.display = 'none';
        }
    }

    async handleSetupComplete() {
        if (this.allSongNames.length === 0) {
            window.appDialogs.alert('Please select your music directory first.');
            return;
        }

        await this.saveConfig();
        this.closeSetupModal();

        if (this.pendingPermutationCriteria) {
            this.applyPermutationFilter(this.pendingPermutationCriteria);
            this.pendingPermutationCriteria = null;
        } else {
            this.playCurrentSong();
        }
    }

    handleStartOnly() {
        if (this.allSongNames.length === 0) {
            window.appDialogs.alert('Please click "Browse" and select your music folder.');
            return;
        }

        this.closeSetupModal();

        if (this.pendingPermutationCriteria) {
            this.applyPermutationFilter(this.pendingPermutationCriteria);
            this.pendingPermutationCriteria = null;
        } else {
            this.playCurrentSong();
        }
    }

    applyConfig(config) {
        this.config = config;
        if (config.musicDirectory) {
            this.musicDirectory = config.musicDirectory;
            const setupDirPath = document.getElementById('setupDirPath');
            if (setupDirPath) setupDirPath.value = config.musicDirectory;
        }
        if (config.lastCSVFile) {
            const setupCSVPath = document.getElementById('setupCSVPath');
            if (setupCSVPath) setupCSVPath.value = config.lastCSVFile;
        }
        if (config.lastPermutationFile) {
            const setupPermPath = document.getElementById('setupPermPath');
            if (setupPermPath) setupPermPath.value = config.lastPermutationFile;
        }
    }

    async loadClassificationConfig() {
        const configPath = 'classification_config.json'; // Simplified for now, or use absolute path
        const configStr = await window.electronAPI.readFile(configPath);
        if (configStr) {
            this.classificationColumns = JSON.parse(configStr);
        } else {
            this.classificationColumns = [
                {
                    name: 'Category',
                    values: ['PowerMetal', 'PopPunk, PopRock', 'Rock', 'Pop, EDM,R&B', 'Country',
                        'Acoustic', 'PyrateMetal', 'FolkMetal, FolkRock, Folk', 'SymphonicMetal',
                        'TrashMetal', 'Instrumental', 'Epic', 'OtherMetal', 'Jazz', 'Funk',
                        'Multiple Songs - Different']
                },
                {
                    name: 'Tier',
                    values: ['S++', 'S+', 'S', 'A', 'B', 'C', 'D', 'E', 'F']
                },
                {
                    name: 'Happyness',
                    values: ['+2', '+1', ' 0', '-1', '-2']
                },
                {
                    name: 'Version',
                    values: ['Studio - Good', 'Studio - Bad', 'Live - Good', 'Live - Bad', 'Live - Multiple Songs']
                }
            ];
            await window.electronAPI.saveCSV(configPath, JSON.stringify(this.classificationColumns, null, 2));
        }
        this.renderClassifications();
    }

    setupEventListeners() {
        if (this.uiListenersBound) return;
        this.uiListenersBound = true;

        // Buttons of the title bar and of the frame below it; the ones in the settings close that window first
        document.querySelectorAll('#titlebar [data-action], #toolbar [data-action]').forEach(button => {
            button.addEventListener('click', () => this.actions[button.dataset.action]());
        });

        document.getElementById('prevBtn')?.addEventListener('click', () => this.previousSong());
        document.getElementById('playPauseBtn')?.addEventListener('click', () => this.togglePlayPause());
        document.getElementById('nextBtn')?.addEventListener('click', () => this.nextSong());
        document.getElementById('openPlayerBtn')?.addEventListener('click', () => this.openInPlayer());
        document.getElementById('openYTBtn')?.addEventListener('click', () => this.openInYouTube());

        document.getElementById('autoNextCheck')?.addEventListener('change', (e) => {
            this.autoNextEnabled = e.target.checked;
        });

        document.getElementById('normalizeCheck')?.addEventListener('change', (e) => {
            this.normalizeEnabled = e.target.checked;
            this.updateAudioSettings();
        });

        document.getElementById('monoCheck')?.addEventListener('change', (e) => {
            this.monoEnabled = e.target.checked;
            this.updateAudioSettings();
        });

        document.getElementById('saveBtn')?.addEventListener('click', () => this.saveClassification());

        document.querySelector('.close').addEventListener('click', () => {
            this.closePermutationModal();
        });

        document.querySelector('.close-playlists')?.addEventListener('click', () => {
            this.closePlaylistModal();
        });

        document.getElementById('openPlaylistSelectorBtn')?.addEventListener('click', () => {
            this.openPlaylistModal();
        });

        document.getElementById('confirmPlaylistsBtn')?.addEventListener('click', () => {
            this.closePlaylistModal();
        });

        document.getElementById('selectAllPlaylists')?.addEventListener('change', (e) => {
            this.selectAllPlaylists(e.target.checked);
        });

        document.getElementById('playlistSortSelect')?.addEventListener('change', () => {
            this.renderPlaylistList();
        });

        document.getElementById('playlistSearch')?.addEventListener('input', () => {
            this.renderPlaylistList();
        });

        // Song modal event listeners
        document.querySelector('.close-songs')?.addEventListener('click', () => {
            this.closeSongModal();
        });

        document.getElementById('openSongSelectorBtn')?.addEventListener('click', () => {
            this.openSongModal();
        });

        document.getElementById('confirmSongsBtn')?.addEventListener('click', () => {
            this.closeSongModal();
        });

        document.getElementById('selectAllSongs')?.addEventListener('change', (e) => {
            this.selectAllSongs(e.target.checked);
        });

        document.getElementById('songSortSelect')?.addEventListener('change', () => {
            this.renderSongList();
        });

        document.getElementById('songSearch')?.addEventListener('input', () => {
            this.renderSongList();
        });

        document.getElementById('createPermutationSubmitBtn')?.addEventListener('click', () => {
            this.createPermutation();
        });

        document.getElementById('exportConfigBtn')?.addEventListener('click', () => {
            this.exportConfig();
        });

        // Setup modal event listeners
        document.getElementById('setupLoadDefaultConfigBtn')?.addEventListener('click', () => {
            this.init(); // Re-init to load config
        });

        document.getElementById('setupLoadConfigBtn')?.addEventListener('click', () => {
            void this.configPicker.pickOther();
        });

        document.getElementById('setupBrowseBtn')?.addEventListener('click', async () => {
            const dir = await window.electronAPI.selectDirectory();
            if (dir) {
                await this.loadMusicFromDirectory(dir, true);
            }
        });

        document.getElementById('setupCSVBtn')?.addEventListener('click', () => {
            this.importCSV(true);
        });

        document.getElementById('setupUpdateCSVBtn')?.addEventListener('click', () => {
            this.importCSV(true);
        });

        document.getElementById('setupPermBtn')?.addEventListener('click', () => {
            void this.configPicker.pickOther();
        });

        document.getElementById('setupStartBtn')?.addEventListener('click', () => {
            this.handleStartOnly();
        });

        document.getElementById('setupCompleteBtn')?.addEventListener('click', () => {
            this.handleSetupComplete();
        });

        // Timeline seeking
        this.timeline.addEventListener('input', () => {
            window.songUtils.showPosition(this.timeline, this.timeline.value);
            if (this.audioPlayer.duration) {
                const time = (this.timeline.value / 100) * this.audioPlayer.duration;
                this.audioPlayer.currentTime = time;
            }
        });

        window.addEventListener('keydown', (e) => {
            const action = shortcuts.actionOf(e);
            if (!action) return;

            const target = e.target;
            const isTextInput = target.matches?.('textarea, input:is([type="text"], [type="number"], [type="password"])');
            const confirmsCustomValue = action === 'confirm' && target.classList?.contains('other-input');
            if (isTextInput && !confirmsCustomValue && !shortcuts.allowedWhileTyping(e)) return;

            const windowOpen = document.querySelector('dialog[open]')
                || [...document.querySelectorAll('.modal')].some(modal => modal.style.display && modal.style.display !== 'none');
            if (windowOpen && action !== 'search') return;
            if (this.miniPlayer.active && ['confirm', 'fit', 'fitHeight'].includes(action)) return; // the columns are not visible

            e.preventDefault(); // among others, an arrow must not change a focused choice
            if (e.repeat && !action.startsWith('seek')) return;
            if (confirmsCustomValue) target.blur();
            this.actions[action]();
        });

        // Sidebar Enhancements
        document.getElementById('centerSongBtn')?.addEventListener('click', () => {
            this.centerCurrentSong();
        });

        setUpWindowButtons(window.electronAPI);
        watchPermutationWindow();
        new ResizeObserver(() => this.fitDownloadHeader()).observe(document.querySelector('#backupModal .modal-header'));

        // Task 21: Moved up for reliability
        document.getElementById('manageUnavailableBtn')?.addEventListener('click', () => {
            console.log('[App] Unavailable button clicked');
            this.openUnavailableModal();
        });

        document.getElementById('manageDeletedBtn')?.addEventListener('click', () => {
            console.log('[App] Deleted button clicked');
            this.openDeletedModal();
        });

        const sidebar = document.getElementById('thumbnailSidebar');
        sidebar?.addEventListener('mouseover', (e) => this.showSongTooltip(e.target.closest('.thumbnail-item')));
        sidebar?.addEventListener('mouseleave', () => this.showSongTooltip(null));
        sidebar?.addEventListener('scroll', () => {
            this.updateSidebarButtonUI();
            if (this.sidebarRendering || this.sidebarLoadingChunk) return;
            // Task 2: Load more thumbnails when scrolling near edges
            if (sidebar.scrollTop + sidebar.clientHeight >= sidebar.scrollHeight - 100) {
                this.loadMoreThumbnails();
            }
            if (sidebar.scrollTop <= 100) {
                this.loadPrevThumbnails();
            }
        });

        // Clicked controls must not keep the keyboard
        this.timeline.addEventListener('change', () => this.timeline.blur());
        window.songUtils.releaseFocusAfterClick();

        // =====================================================
        // YouTube Backup Event Listeners
        // =====================================================
        document.querySelector('.close-backup')?.addEventListener('click', () => {
            this.closeBackupModal();
        });

        document.getElementById('browseTakeoutBtn')?.addEventListener('click', async () => {
            await this.handleBrowseTakeoutDir();
        });

        // Import Mode (a / b / c) Modal Listeners
        document.getElementById('importModeCloseBtn')?.addEventListener('click', () => this.closeImportModeModal());
        document.getElementById('importModeCancelBtn')?.addEventListener('click', () => this.closeImportModeModal());
        document.getElementById('importModeReplaceBtn')?.addEventListener('click', () => this.executePlaylistImport('replace'));
        document.getElementById('importModeAddBtn')?.addEventListener('click', () => this.executePlaylistImport('add'));
        document.getElementById('importModeOverwriteBtn')?.addEventListener('click', () => this.executePlaylistImport('overwrite'));
        document.getElementById('importModeChangeProfileBtn')?.addEventListener('click', () => {
            this.openYtCredsModal({
                focusField: 'channel',
                onSave: () => this.refreshImportModeApiInfo()
            });
        });
        document.getElementById('importModeChangeKeyBtn')?.addEventListener('click', () => {
            this.openYtCredsModal({
                focusField: 'key',
                onSave: () => this.refreshImportModeApiInfo()
            });
        });

        // YouTube API Credentials Modal Listeners
        document.getElementById('ytCredsCloseBtn')?.addEventListener('click', () => this.closeYtCredsModal());
        document.getElementById('ytCredsCancelBtn')?.addEventListener('click', () => this.closeYtCredsModal());
        document.getElementById('ytCredsSaveBtn')?.addEventListener('click', () => this.saveYtCredsFromModal());
        document.getElementById('ytCredsGoogleBtn')?.addEventListener('click', () => {
            this.closeYtCredsModal();
            this.openGooglePlaylistImport(true);
        });
        document.getElementById('googlePlaylistImportBtn')?.addEventListener('click', () => this.openGooglePlaylistImport(true));
        document.getElementById('importModeChooseGoogleClient')?.addEventListener('click', () => this.openGooglePlaylistImport(true, true));
        document.getElementById('cancelGooglePlaylistImportBtn')?.addEventListener('click', () => {
            void window.electronAPI.cancelYtPlaylistSignIn().catch(() => {});
        });

        document.getElementById('ytCredsHelpLink')?.addEventListener('click', (e) => {
            e.preventDefault();
            window.electronAPI.openExternal('https://console.cloud.google.com/apis/library/youtube.googleapis.com');
        });

        document.getElementById('selectAllBackupPlaylists')?.addEventListener('change', (e) => {
            this.selectAllBackupPlaylists(e.target.checked);
        });

        document.getElementById('backupPlaylistSearch')?.addEventListener('input', () => {
            this.renderBackupPlaylistList();
        });

        document.getElementById('backupPlaylistSortSelect')?.addEventListener('change', (e) => {
            if (this.ytBackup) {
                this.ytBackup.settings.playlist_sort_type = e.target.value;
                this.ytBackup.saveSettings();
            }
            this.renderBackupPlaylistList();
        });

        document.getElementById('startDownloadBtn')?.addEventListener('click', () => {
            this.startBackupDownload();
        });
        document.getElementById('stopBackupDownloadBtn')?.addEventListener('click', () => {
            this.ytBackup?.stopDownload();
        });

        document.getElementById('generateLinksOnlyBtn')?.addEventListener('click', () => {
            this.generatePlaylistDataOnly();
        });
        // Backup Modal Event Listeners
        document.querySelector('.close-backup')?.addEventListener('click', () => {
            this.closeBackupModal();
        });

        document.querySelector('.close-unavailable')?.addEventListener('click', () => {
            this.closeUnavailableModal();
        });

        document.querySelector('.close-deleted')?.addEventListener('click', () => {
            this.closeDeletedModal();
        });

        document.getElementById('selectAllUnavailable')?.addEventListener('change', (e) => {
            const checkboxes = document.querySelectorAll('#unavailableList input[type="checkbox"]');
            checkboxes.forEach(cb => cb.checked = e.target.checked);
        });

        document.getElementById('unavailableSortSelect')?.addEventListener('change', (e) => {
            if (this.ytBackup) {
                this.ytBackup.settings.deleted_sort_type = e.target.value;
                this.ytBackup.saveSettings();
            }
            this.renderUnavailableList();
        });

        document.getElementById('retryUnavailableBtn')?.addEventListener('click', () => {
            this.retrySelectedUnavailable();
        });

        document.getElementById('removeUnavailableBtn')?.addEventListener('click', () => {
            this.ignoreSelectedUnavailable();
        });

        // Backup Modal Immediate Auto-Save
        document.getElementById('backupPlaylistSortSelect')?.addEventListener('change', async (e) => {
            const ytBackup = await this.initYTBackup();
            ytBackup.settings.playlist_sort_type = e.target.value;
            await ytBackup.saveSettings();
            this.renderBackupPlaylistList();
        });

        document.getElementById('downloadDelay')?.addEventListener('change', async (e) => {
            const ytBackup = await this.initYTBackup();
            ytBackup.settings.delay_between_downloads = e.target.value;
            await ytBackup.saveSettings();
        });

        // Cookie Modal Event Listeners
        document.querySelector('.close-cookie')?.addEventListener('click', () => {
            document.getElementById('cookieModal').style.display = 'none';
            this.ytBackup?.finishCookiePrompt(false);
        });

        document.getElementById('uploadCookiesBtn')?.addEventListener('click', async () => {
            const filters = [{ name: 'Text Files', extensions: ['txt'] }];
            const filePathResult = await window.electronAPI.selectFile(filters);
            if (filePathResult) {
                const statusSpan = document.getElementById('cookieUploadStatus');
                try {
                    const content = await window.electronAPI.readFile(filePathResult);
                    const appPath = await window.electronAPI.getAppPath();
                    const destPath = `${appPath}\\cookies.txt`;
                    if (!(await window.electronAPI.writeFile(destPath, content))) throw new Error('Write failed');
                    if (statusSpan) {
                        setText(statusSpan, '✅ cookies.txt uploaded and ready!');
                        statusSpan.style.color = '#4CAF50';
                    }
                    this.ytBackup?.finishCookiePrompt(true);
                } catch (err) {
                    console.error('Failed to upload cookies:', err);
                    if (statusSpan) {
                        setText(statusSpan, '❌ Upload failed');
                        statusSpan.style.color = '#f44336';
                    }
                }
            }
        });

        document.getElementById('maxDownloads')?.addEventListener('change', async (e) => {
            const ytBackup = await this.initYTBackup();
            ytBackup.settings.max_downloads = e.target.value;
            await ytBackup.saveSettings();
        });

        document.getElementById('skipDeletedBtn')?.addEventListener('click', () => {
            this.closeDeletedModal();
        });

        document.getElementById('selectAllDeleted')?.addEventListener('change', (e) => {
            const checkboxes = document.querySelectorAll('#deletedList input[type="checkbox"]');
            checkboxes.forEach(cb => cb.checked = e.target.checked);
        });

        document.getElementById('deletedSortSelect')?.addEventListener('change', () => {
            this.renderDeletedList();
        });

        document.getElementById('restoreDeletedBtn')?.addEventListener('click', () => {
            this.restoreSelectedDeleted();
        });
    }

    async loadMusicFromDirectory(dirPath, fromSetup = false, { refreshOnly = false } = {}) {
        // Normalize path for Windows/Unix compatibility
        const normalizedPath = dirPath.replace(/\\/g, '/');
        this.musicDirectory = normalizedPath;
        const files = await window.electronAPI.readDir(normalizedPath);

        const audioExtensions = ['.mp3', '.wav', '.flac', '.m4a', '.webm', '.ogg', '.aac', '.opus'];
        this.allSongNames = files
            .filter(f => {
                const lower = f.toLowerCase();
                return audioExtensions.some(ext => lower.endsWith(ext));
            })
            .map(f => ({
                name: f,
                path: `${normalizedPath}/${f}`
            }));

        if (this.allSongNames.length === 0) {
            window.appDialogs.alert('No MP3 files found in the selected directory.');
            return;
        }

        const displayText = `${normalizedPath} (${this.allSongNames.length} songs)`;
        const dirInput = document.getElementById('dirPath');
        if (dirInput) dirInput.value = displayText;

        const setupDirInput = document.getElementById('setupDirPath');
        if (fromSetup && setupDirInput) {
            setupDirInput.value = displayText;
        }

        this.config.musicDirectory = normalizedPath;

        // Sibling folders: .../Parent/Audio -> .../Parent/Playlists
        const pathParts = normalizedPath.split('/');
        const parentPath = pathParts.slice(0, -1).join('/');

        this.playlistDirectory = parentPath + '/Playlists';
        this.thumbnailDirectory = parentPath + '/Thumbnails';

        console.log('Playlist Dir:', this.playlistDirectory);
        console.log('Thumbnail Dir:', this.thumbnailDirectory);

        await this.loadPlaylists();
        await this.loadThumbnails();

        // After downloads, update the library without interrupting playback or
        // resetting user choices. The next permutation uses the new inventory.
        if (refreshOnly) {
            this.scanMusicFiles();
            await this.runStartupScan();
            if (document.getElementById('permutationModal')?.style.display === 'block') {
                this.renderPlaylistList();
                this.renderSongList();
            }
            this.updateStats();
            return;
        }

        if (!fromSetup) {
            await this.runStartupScan(); // Wait for scan
            this.scanMusicFiles(); // Re-scan classification with any new info if needed

            // Re-apply config to respect saved permutation
            if (this.config) {
                this.applyConfig(this.config);
            } else {
                this.createSongPermutation();
            }
            this.updateStats();

            await this.saveConfig();
            this.playCurrentSong();
        } else {
            this.scanMusicFiles();
            this.createSongPermutation();
            this.updateStats();
        }
    }

    setupMediaKeys() {
        if (this.mediaKeysBound) return;
        this.mediaKeysBound = true;

        if ('mediaSession' in navigator) {
            navigator.mediaSession.setActionHandler('play', () => this.togglePlayPause());
            navigator.mediaSession.setActionHandler('pause', () => this.togglePlayPause());
            navigator.mediaSession.setActionHandler('previoustrack', () => this.previousSong());
            navigator.mediaSession.setActionHandler('nexttrack', () => this.nextSong());
            navigator.mediaSession.setActionHandler('seekto', (details) => {
                if (details.seekTime !== undefined) {
                    this.audioPlayer.currentTime = details.seekTime;
                }
            });
        }
    }

    setupAudioEvents() {
        if (this.audioEventsBound) return;
        this.audioEventsBound = true;

        this.audioPlayer.addEventListener('timeupdate', () => this.updateTimeline());
        this.audioPlayer.addEventListener('loadedmetadata', () => this.updateDuration());
        this.audioPlayer.addEventListener('ended', () => this.songFinished());
        this.audioPlayer.addEventListener('play', () => {
            this.isPlaying = true;
            this.isPaused = false;
            document.getElementById('playPauseBtn').classList.add('playing');
            this.updateMediaSessionState();
        });
        this.audioPlayer.addEventListener('pause', () => {
            this.isPaused = true;
            document.getElementById('playPauseBtn').classList.remove('playing');
            this.updateMediaSessionState();
        });
    }

    updateTimeline() {
        if (this.audioPlayer.duration) {
            const percent = (this.audioPlayer.currentTime / this.audioPlayer.duration) * 100;
            window.songUtils.showPosition(this.timeline, percent);
            this.miniPlayer.showTime(percent);
            this.currentTimeDisplay.textContent = this.formatTime(this.audioPlayer.currentTime);
        }
    }

    updateDuration() {
        if (this.audioPlayer.duration) {
            this.durationDisplay.textContent = this.formatTime(this.audioPlayer.duration);
        }
    }

    formatTime(seconds) {
        return window.songUtils.formatTime(seconds);
    }

    // ---------------------------------------------------------------------
    // Search window (Ctrl+F): it controls this window's player and edits these classifications
    // ---------------------------------------------------------------------

    setupSearchWindow() {
        if (this.searchWindowBound) return;
        this.searchWindowBound = true;

        const actions = {
            library: () => JSON.stringify(this.getLibrarySnapshot()), // text crosses the preload bridge much faster
            classify: (changes) => this.applyClassificationChanges(changes),
            state: () => this.sendPlayerState(),
            thumbnail: (videoId) => this.refreshThumbnail(videoId),
            play: (songName) => this.playFromSearch(songName),
            toggle: () => this.togglePlayPause(),
            seek: (time) => { this.audioPlayer.currentTime = time; },
            seekBy: (seconds) => { this.audioPlayer.currentTime += seconds; },
            previous: () => this.previousSong(),
            next: () => this.nextSong()
        };
        window.electronAPI.onSearchRequest((type, payload) => actions[type](payload));
        for (const event of ['timeupdate', 'loadedmetadata', 'play', 'pause', 'seeked', 'ended']) {
            this.audioPlayer.addEventListener(event, () => this.sendPlayerState());
        }
    }

    sendPlayerState() {
        if (!this.currentSong) return;
        window.electronAPI.notifySearch('player', {
            id: this.currentSong.videoId,
            playing: !this.audioPlayer.paused,
            time: this.audioPlayer.currentTime,
            duration: this.audioPlayer.duration || 0
        });
    }

    getLibrarySnapshot() {
        return {
            interface: this.getInterface(),
            musicDirectory: this.musicDirectory,
            thumbnailDirectory: this.thumbnailDirectory,
            classificationColumns: this.classificationColumns,
            classified: this.classifiedSongs,
            songs: this.describeSongs().map(song => ({
                id: song.videoId,
                name: song.name,
                title: song.title,
                path: song.path,
                duration: song.duration || null,
                peak: this.songPeaks[this.getConfigKey(song.name)] ?? null
            }))
        };
    }

    playFromSearch(songName) {
        if (this.audioCtx?.state === 'suspended') this.audioCtx.resume();
        // The permutation keeps its place; Prev and Next continue from there.
        this.playSong(songName, this.songPermutation[this.currentSongIndex] !== songName);
    }

    /** Applies { id: { column: value } } from the search window and saves the current CSV. */
    async applyClassificationChanges(changes) {
        const previous = new Map();
        const store = (id, values) => {
            if (values) this.classifiedSongs[id] = values;
            else delete this.classifiedSongs[id];
        };
        for (const [id, values] of Object.entries(changes)) {
            previous.set(id, this.classifiedSongs[id]);
            const filled = Object.entries({ ...this.classifiedSongs[id], ...values }).filter(([, value]) => value);
            store(id, filled.length ? Object.fromEntries(filled) : null);
        }

        const file = this.config.lastCSVFile;
        if (file && !(await this.writeClassificationsCSV(file))) {
            previous.forEach((values, id) => store(id, values));
            throw new Error(`${file.split(/[\\/]/).pop()} could not be written. Is it open in another program?`);
        }

        this.scanMusicFiles();
        this.updateStats();
        if (this.currentSong && previous.has(this.currentSong.videoId)) {
            this.clearClassificationSelections();
            this.loadClassificationSelections(this.currentSong.videoId);
        }
        return { savedToFile: !!file };
    }

    updateMediaSessionState() {
        if ('mediaSession' in navigator && this.currentSong) {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: this.currentSong.name,
                artist: 'Video ID: ' + this.currentSong.videoId,
                album: 'Music Downloader + Player + Clasifyer'
            });
            navigator.mediaSession.playbackState = this.isPlaying && !this.isPaused ? 'playing' : 'paused';
        }
    }

    parseCSVLine(line) {
        const values = [];
        let current = '';
        let inQuotes = false;

        for (let i = 0; i < line.length; i++) {
            const char = line[i];

            if (char === '"') {
                if (inQuotes && line[i + 1] === '"') {
                    current += '"';
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                values.push(current);
                current = '';
            } else {
                current += char;
            }
        }
        values.push(current);
        return values;
    }

    /** Writes all classifications to a CSV file; returns false when that fails. */
    async writeClassificationsCSV(filePath) {
        const headers = ['video_id', ...this.classificationColumns.map(col => col.name)];
        let csvContent = headers.join(',') + '\n';

        for (const [videoId, classifications] of Object.entries(this.classifiedSongs)) {
            const row = [videoId];
            for (const column of this.classificationColumns) {
                const value = classifications[column.name] || '';
                const escapedValue = `"${value.toString().replace(/"/g, '""')}"`;
                row.push(escapedValue);
            }
            csvContent += row.join(',') + '\n';
        }
        return window.electronAPI.saveCSV(filePath, csvContent);
    }

    async exportCSV() {
        // Always start in the portable "Song Classifications" folder
        const classDir = await this.getPortableDir(this.CLASSIFICATIONS_DIR_NAME);
        const lastInDir = this.config.lastCSVFile && this.isInsideDir(this.config.lastCSVFile, classDir);
        const result = await window.electronAPI.showSaveDialog({
            title: 'Export Classifications CSV (Save As)',
            defaultPath: (lastInDir ? this.config.lastCSVFile : `${classDir}/song_classifications.csv`).replace(/\//g, '\\'),
            filters: [{ name: 'CSV Files', extensions: ['csv'] }]
        });

        if (!result.canceled && result.filePath) {
            const success = await this.writeClassificationsCSV(result.filePath);
            if (success) {
                // Saved somewhere else? Keep a copy in the portable folder and work on that one.
                this.config.lastCSVFile = await this.ensureCopyInDir(result.filePath, this.CLASSIFICATIONS_DIR_NAME);
                await this.saveConfig();
                window.appDialogs.alert('Classifications exported successfully!');
            }
        }
    }

    async importCSV(fromSetup = false) {
        const classDir = await this.getPortableDir(this.CLASSIFICATIONS_DIR_NAME);
        // Opens in the portable folder; a file picked from elsewhere is copied into it.
        const picked = await window.electronAPI.selectFileInDir({
            title: 'Import Classifications CSV',
            defaultDir: classDir,
            filters: [
                { name: 'CSV Files', extensions: ['csv'] },
                { name: 'All Files', extensions: ['*'] }
            ]
        });

        if (picked && picked.path) {
            await this.importCSVFromPath(picked.path, fromSetup);
        }
    }

    async importCSVFromPath(filePath, fromSetup = false) {
        try {
            const text = await window.electronAPI.readFile(filePath);
            if (!text) return;

            const lines = text.split('\n').filter(line => line.trim());
            if (lines.length === 0) return;

            const headers = this.parseCSVLine(lines[0]);
            const videoIdIndex = headers.indexOf('video_id');
            if (videoIdIndex === -1) {
                window.appDialogs.alert('CSV must have a "video_id" column');
                return;
            }

            this.classifiedSongs = {};
            for (let i = 1; i < lines.length; i++) {
                const values = this.parseCSVLine(lines[i]);
                if (values.length < videoIdIndex + 1) continue;

                const rawId = values[videoIdIndex];
                const idMatch = rawId.match(/\((.{11})\)/) || [null, rawId];
                const videoId = idMatch[1];

                const classifications = {};
                for (let j = 0; j < headers.length; j++) {
                    if (j !== videoIdIndex && values[j]) {
                        classifications[headers[j]] = values[j];
                    }
                }
                this.classifiedSongs[videoId] = classifications;
            }

            this.config.lastCSVFile = filePath;
            window.electronAPI.notifySearch('library');
            if (!fromSetup) {
                await this.saveConfig();
                this.scanMusicFiles();
                this.updateStats();
                // alert(`Imported ${Object.keys(this.classifiedSongs).length} classifications.`);
            }
        } catch (err) {
            window.appDialogs.alert('Error importing CSV: ' + err.message);
        }
    }

    scanMusicFiles() {
        this.unclassifiedSongs = [];

        for (const songData of this.allSongNames) {
            const identifier = this.getSongIdentifier(songData.name);
            if (identifier) {
                if (!this.classifiedSongs[identifier]) {
                    this.unclassifiedSongs.push(songData.name);
                } else {
                    let missing = false;
                    for (const column of this.classificationColumns) {
                        if (!this.classifiedSongs[identifier][column.name]) {
                            missing = true;
                            break;
                        }
                    }
                    if (missing) this.unclassifiedSongs.push(songData.name);
                }
            } else {
                console.warn('Could not determine identifier for song:', songData.name);
            }
        }
    }

    createSongPermutation() {
        // Only include songs that match the pattern to avoid sidebar/index issues
        const pattern = this.getSongMatchPattern();
        const matched = [];
        const unmatched = [];

        for (const s of this.allSongNames) {
            if (s.name.match(pattern)) {
                matched.push(s.name);
            } else {
                unmatched.push(s.name);
            }
        }

        if (unmatched.length > 0) {
            console.warn(`[Song Pattern] ${unmatched.length} songs don't match the pattern and will be excluded:`);
            unmatched.forEach(name => console.warn(`  - ${name}`));
        }

        this.songPermutation = matched;
        this.shuffleArray(this.songPermutation);
        this.currentSongIndex = 0;
    }

    shuffleArray(array) {
        for (let i = array.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [array[i], array[j]] = [array[j], array[i]];
        }
        return array; // Return it for chaining
    }

    getFileForSong(songName) {
        const songData = this.allSongNames.find(s => s.name === songName);
        return songData ? songData.path : null;
    }

    async playCurrentSong() {
        if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume();
        }
        if (this.songPermutation.length === 0) {
            if (!this.musicDirectory) {
                window.appDialogs.alert('Please select a music directory first.');
            } else {
                // alert('All songs have been classified!');
                console.log('All songs have been classified!');
            }
            return;
        }

        if (this.isPlaying) {
            this.stopSong();
        }

        if (this.currentSongIndex >= 0 && this.currentSongIndex < this.songPermutation.length) {
            const songName = this.songPermutation[this.currentSongIndex];
            this.playSong(songName);
        }
    }

    async playSong(songName, outsideList = false) {
        const pattern = this.getSongMatchPattern();
        const match = songName.match(pattern);

        let name = songName;
        let videoId = null;
        const isYouTube = this.isYouTubeSong(songName);
        const identifier = this.getSongIdentifier(songName);

        if (match) {
            name = match[1];
            videoId = match[2];
        } else {
            // For non-YouTube songs, use filename without extension as display name
            name = songName.replace(/\.[^.]+$/, '');
            console.log('Playing non-YouTube song:', songName);
        }

        const filePath = this.getFileForSong(songName);
        if (!filePath) {
            window.appDialogs.alert('Could not find file: ' + songName);
            return;
        }

        // Task 9: Store identifier for both YT and non-YT songs
        this.currentSong = { name: name, videoId: identifier, fileName: songName, path: filePath, isYouTube: isYouTube };

        this.playingOutsideList = outsideList;

        const position = outsideList ? '' : `${this.currentSongIndex + 1}/<b>${this.songPermutation.length}</b> &nbsp; `;
        const songInfoLeftEl = document.getElementById('songInfoLeft');

        if (songInfoLeftEl) {
            // Truncate name to 50 chars
            const truncatedName = name.length > 50 ? name.substring(0, 50) + '...' : name;
            // Format: 1/1547 Title... [VideoID] or just Title for non-YT
            if (isYouTube && videoId) {
                songInfoLeftEl.innerHTML = `${position}${truncatedName} &nbsp; <span style="color: #888; font-size: 0.9em;">[${videoId}]</span>`;
            } else {
                songInfoLeftEl.innerHTML = `${position}${truncatedName}`;
            }
        }

        // Task 9: Show/hide YouTube button based on song type
        const ytBtn = document.getElementById('openYTBtn');
        if (ytBtn) {
            ytBtn.style.display = isYouTube ? '' : 'none';
        }

        void this.miniPlayer.refresh();
        this.clearClassificationSelections();
        if (identifier && this.classifiedSongs[identifier]) {
            this.loadClassificationSelections(identifier);
        }

        const token = ++this.playToken;
        const fileUrl = await window.electronAPI.getFileUrl(filePath);
        if (token !== this.playToken) return;

        this.audioPlayer.src = fileUrl;

        // Ensure audio settings (normalization) are applied for this new song
        // Must happen after this.currentSong is set so we can look up the peak
        this.updateAudioSettings();

        this.audioPlayer.play().catch(err => {
            console.error('Error playing song:', err);
        });

        this.isPlaying = true;
        this.isPaused = false;
        this.updateMediaSessionState();

        // Smarter sidebar update: only re-render if needed
        document.querySelectorAll('.thumbnail-item.active').forEach(el => el.classList.remove('active'));
        if (outsideList) return;
        const activeItem = document.getElementById(`thumb-${this.currentSongIndex}`);
        if (!activeItem) {
            if (!this.sidebarRendering || this.currentSongIndex < this.sidebarStart || this.currentSongIndex > this.sidebarEnd) {
                this.renderThumbnailSidebar();
            }
        } else {
            activeItem.classList.add('active');
            this.centerCurrentSong();
        }
    }

    async renderThumbnailSidebar() {
        const sidebar = document.getElementById('thumbnailSidebar');
        if (!sidebar) return;

        // Every full render gets a new token. Rendering is async (one IPC call per
        // thumbnail), so two overlapping renders used to append into the same
        // container and produce a doubled list (0,0,1,1,2,2...). Any render whose
        // token is no longer current now stops and discards its items.
        const token = ++this.sidebarRenderToken;
        this.sidebarRendering = true;

        // Clear and render new window
        sidebar.innerHTML = '';
        const range = Math.floor(this.sidebarChunkSize / 2);
        this.sidebarStart = Math.max(0, this.currentSongIndex - range);
        this.sidebarEnd = Math.min(this.songPermutation.length - 1, this.currentSongIndex + range);
        const start = this.sidebarStart;
        const end = this.sidebarEnd;

        try {
            for (let i = start; i <= end; i++) {
                await this.renderSidebarItem(i, sidebar, false, token);
                if (token !== this.sidebarRenderToken) return; // superseded by a newer render
            }
        } finally {
            if (token === this.sidebarRenderToken) this.sidebarRendering = false;
        }

        // Auto-center after rendering
        this.centerCurrentSong();
    }

    async getThumbnailUrl(songName) {
        const identifier = this.getSongIdentifier(songName);
        // Thumbnails are named like the songs, so both have the same identifier
        const thumbFile = this.thumbnailFiles.get(identifier) || `${identifier}.png`;
        // One question for the folder instead of one per picture: the sidebar is then built without pauses for drawing
        if (this.thumbnailUrlFor !== this.thumbnailDirectory) {
            const directory = this.thumbnailDirectory;
            this.thumbnailUrl = await window.electronAPI.getFileUrl(directory);
            this.thumbnailUrlFor = directory;
        }
        const version = this.thumbnailVersions.get(identifier);
        return `${this.thumbnailUrl}/${encodeURIComponent(thumbFile)}` + (version ? `?v=${version}` : '');
    }

    /** A thumbnail was replaced in the search window. The new address keeps the old picture out of the cache. */
    async refreshThumbnail(videoId) {
        this.thumbnailVersions.set(videoId, Date.now());
        await this.loadThumbnails();
        for (const item of document.querySelectorAll('#thumbnailSidebar .thumbnail-item')) {
            const songName = this.songPermutation[Number(item.id.replace('thumb-', ''))];
            if (songName && this.getSongIdentifier(songName) === videoId) item.querySelector('img').src = await this.getThumbnailUrl(songName);
        }
        if (this.currentSong?.videoId === videoId) await this.miniPlayer.refresh();
    }

    async renderSidebarItem(index, container, prepend = false, token = this.sidebarRenderToken) {
        const songName = this.songPermutation[index];
        if (songName === undefined) return;
        const item = document.createElement('div');
        item.className = 'thumbnail-item';
        item.id = `thumb-${index}`;

        const img = document.createElement('img');
        img.loading = 'lazy'; // only pictures near the visible part
        img.src = await this.getThumbnailUrl(songName);

        // The sidebar may have been re-rendered while we awaited, or this index may
        // already be present: never insert stale or duplicate items.
        if (token !== this.sidebarRenderToken || document.getElementById(`thumb-${index}`)) return;
        item.classList.toggle('active', index === this.currentSongIndex && !this.playingOutsideList);

        img.onerror = () => {
            img.onerror = null;
            img.src = 'placeholder.png';
        };

        item.appendChild(img);
        item.onclick = () => {
            this.currentSongIndex = index;
            this.playCurrentSong();
        };

        if (prepend) {
            container.insertBefore(item, container.firstChild);
        } else {
            container.appendChild(item);
        }
    }

    /** What the mouse points at in the sidebar; null hides the description. */
    showSongTooltip(item) {
        if (item === this.hoveredThumbnail) return;
        this.hoveredThumbnail = item;
        this.renderSongTooltip();
        if (item) void this.loadHoveredDetails(item);
    }

    /** Fetches the channel and date for the description. Unknown videos are looked up on YouTube only when the mouse stays on them. */
    async loadHoveredDetails(item) {
        const LOOK_UP_DELAY_MS = 500;
        const songName = this.songPermutation[Number(item.id.replace('thumb-', ''))];
        const id = this.getSongIdentifier(songName);
        if (!this.isYouTubeSong(songName) || this.videoDetails.has(id)) return;

        let details = await window.electronAPI.getVideoDetails(id, this.musicDirectory, false);
        if (!details) {
            await new Promise(resolve => setTimeout(resolve, LOOK_UP_DELAY_MS));
            if (this.hoveredThumbnail !== item || this.videoDetails.has(id)) return;
            this.videoDetails.set(id, { channel: '...', published: '...' });
            this.renderSongTooltip();
            details = await window.electronAPI.getVideoDetails(id, this.musicDirectory, true).catch(() => null);
        }
        this.videoDetails.set(id, details);
        this.renderSongTooltip();
    }

    renderSongTooltip() {
        const tooltip = document.getElementById('sidebarTooltip');
        const item = this.hoveredThumbnail;
        const songName = item?.isConnected && this.songPermutation[Number(item.id.replace('thumb-', ''))];
        tooltip.hidden = !songName;
        if (!songName) return;

        const id = this.getSongIdentifier(songName);
        const values = this.classifiedSongs[id] || {};
        const details = this.videoDetails.get(id);
        const lines = [
            ['Name', songName.match(this.getSongMatchPattern())?.[1] ?? songName.replace(/\.[^.]+$/, '')],
            ['Category', values['Category'] || t('Unclassified')],
            ['Tier', values['Tier']],
            ['Happiness', values['Happyness']],
            ['Version', values['Version']],
            ['Playlists', this.playlistNames.get(songName)?.join(', ')]
        ];
        if (this.isYouTubeSong(songName)) lines.push(['Channel', details?.channel], ['Uploaded', details?.published]);
        tooltip.textContent = lines.map(([label, value]) => `${t(label)}: ${value || '-'}`).join('\n');

        const place = item.getBoundingClientRect();
        const middle = place.top + (place.height - tooltip.offsetHeight) / 2;
        tooltip.style.right = `${window.innerWidth - place.left + 8}px`;
        tooltip.style.top = `${Math.max(5, Math.min(middle, window.innerHeight - tooltip.offsetHeight - 5))}px`;
    }

    async loadMoreThumbnails() {
        const sidebar = document.getElementById('thumbnailSidebar');
        if (!sidebar) return;
        // Don't interleave with a full render or another chunk load (scroll events fire rapidly)
        if (this.sidebarRendering || this.sidebarLoadingChunk) return;

        const start = this.sidebarEnd + 1;
        const end = Math.min(this.songPermutation.length - 1, start + this.sidebarChunkSize);

        if (start > end) return;

        const token = this.sidebarRenderToken;
        this.sidebarLoadingChunk = true;
        try {
            for (let i = start; i <= end; i++) {
                await this.renderSidebarItem(i, sidebar, false, token);
                if (token !== this.sidebarRenderToken) return;
                this.sidebarEnd = i;
            }
        } finally {
            this.sidebarLoadingChunk = false;
        }
    }

    async loadPrevThumbnails() {
        const sidebar = document.getElementById('thumbnailSidebar');
        if (!sidebar) return;
        if (this.sidebarRendering || this.sidebarLoadingChunk) return;

        const end = this.sidebarStart - 1;
        const start = Math.max(0, end - this.sidebarChunkSize);

        if (end < 0) return;

        const oldScrollHeight = sidebar.scrollHeight;
        const oldScrollTop = sidebar.scrollTop;

        const token = this.sidebarRenderToken;
        this.sidebarLoadingChunk = true;
        try {
            // Render at the beginning
            for (let i = end; i >= start; i--) {
                await this.renderSidebarItem(i, sidebar, true, token);
                if (token !== this.sidebarRenderToken) return;
                this.sidebarStart = i;
            }
        } finally {
            this.sidebarLoadingChunk = false;
        }

        // Maintain scroll position after adding items at top
        const newScrollHeight = sidebar.scrollHeight;
        sidebar.scrollTop = oldScrollTop + (newScrollHeight - oldScrollHeight);
    }

    centerCurrentSong() {
        if (!this.songPermutation.length) return;
        const activeItem = document.getElementById(`thumb-${this.currentSongIndex}`);
        if (activeItem) {
            activeItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (!this.sidebarRendering) {
            // If the item is not yet rendered, render the sidebar around it
            this.renderThumbnailSidebar().then(() => {
                const retryItem = document.getElementById(`thumb-${this.currentSongIndex}`);
                if (retryItem) retryItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
        }
        this.updateSidebarButtonUI();
    }

    updateSidebarButtonUI() {
        const sidebar = document.getElementById('thumbnailSidebar');
        const btn = document.getElementById('centerSongBtn');
        const activeItem = document.getElementById(`thumb-${this.currentSongIndex}`);

        if (!sidebar || !btn) return;

        if (!activeItem) {
            // If current song isn't rendered, we show the target/default
            btn.textContent = '🎯';
            return;
        }

        const sidebarRect = sidebar.getBoundingClientRect();
        const itemRect = activeItem.getBoundingClientRect();

        // Check if item is above or below current view
        if (itemRect.bottom < sidebarRect.top) {
            btn.textContent = '↑';
        } else if (itemRect.top > sidebarRect.bottom) {
            btn.textContent = '↓';
        } else {
            btn.textContent = '🎯';
        }
    }

    getSongMatchPattern() {
        // Strict pattern to match "Title-(ID).ext" at the end of the string
        // Uses greedy matching (.*) to handle titles that contain dashes
        return /^(.*)-\(([\w-]{11})\)\.(mp3|wav|flac|m4a|webm|ogg|aac|opus)$/i;
    }

    // Task 9: Check if a song has a YouTube ID in its filename
    isYouTubeSong(songName) {
        return /\([\w-]{11}\)\.(mp3|wav|flac|m4a|webm|ogg|aac|opus)$/i.test(songName);
    }

    // Task 9: Get unique identifier for a song - YouTube ID for YT songs, filename (sans extension) for others
    getSongIdentifier(songName) {
        const ytMatch = songName.match(/\(([\w-]{11})\)\.[^.]+$/i);
        if (ytMatch) return ytMatch[1];
        // Return filename without extension for non-YouTube songs
        return songName.replace(/\.[^.]+$/, '');
    }

    // Task 21: Bidirectional wildcard match (_ matches any char in query OR target)
    bidirectionalMatch(query, target) {
        return window.songUtils.bidirectionalMatch(query, target);
    }

    togglePlayPause() {
        if (!this.currentSong) {
            this.playCurrentSong();
            return;
        }

        if (this.isPlaying) {
            if (this.isPaused) {
                this.audioPlayer.play();
                this.isPaused = false;
            } else {
                this.audioPlayer.pause();
                this.isPaused = true;
            }
        } else {
            this.audioPlayer.play();
            this.isPlaying = true;
            this.isPaused = false;
        }
        this.updateMediaSessionState();
    }

    stopSong() {
        this.audioPlayer.pause();
        this.audioPlayer.currentTime = 0;
        this.isPlaying = false;
        this.isPaused = false;
    }

    previousSong() {
        if (this.songPermutation.length > 0) {
            // After a song from the search window, Prev returns to where the list was left
            const step = this.playingOutsideList ? 0 : 1;
            this.currentSongIndex = (this.currentSongIndex - step + this.songPermutation.length) % this.songPermutation.length;
            this.playCurrentSong();
        }
    }

    nextSong() {
        if (this.songPermutation.length > 0) {
            this.currentSongIndex = (this.currentSongIndex + 1) % this.songPermutation.length;
            this.playCurrentSong();
        }
    }

    songFinished() {
        this.isPlaying = false;
        this.isPaused = false;
        if (this.autoNextEnabled) {
            this.nextSong();
        }
    }

    openInPlayer() {
        if (!this.currentSong) return;
        window.electronAPI.openPath(this.currentSong.path);
    }

    openInYouTube() {
        if (!this.currentSong) return;
        const url = `https://www.youtube.com/watch?v=${this.currentSong.videoId}`;
        window.electronAPI.openExternal(url);
    }

    renderClassifications() {
        const container = document.getElementById('classificationsContent');
        if (!container) return;
        container.innerHTML = '';

        for (const column of this.classificationColumns) {
            const columnDiv = document.createElement('div');
            columnDiv.className = 'classification-column';

            const header = document.createElement('div');
            header.className = 'column-header';
            setText(header, ['Select {0}', column.name]);
            columnDiv.appendChild(header);

            const content = document.createElement('div');
            content.className = 'column-content';

            for (const value of column.values) {
                const item = document.createElement('div');
                item.className = 'radio-item';

                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = column.name;
                radio.value = value;
                radio.id = `${column.name}_${value}`;

                const label = document.createElement('label');
                label.htmlFor = radio.id;
                label.textContent = value;

                item.appendChild(radio);
                item.appendChild(label);
                content.appendChild(item);
            }

            const otherItem = document.createElement('div');
            otherItem.className = 'radio-item';

            const otherRadio = document.createElement('input');
            otherRadio.type = 'radio';
            otherRadio.name = column.name;
            otherRadio.value = 'Other';
            otherRadio.id = `${column.name}_Other`;

            const otherLabel = document.createElement('label');
            otherLabel.htmlFor = otherRadio.id;
            setText(otherLabel, 'Other');

            otherItem.appendChild(otherRadio);
            otherItem.appendChild(otherLabel);
            content.appendChild(otherItem);

            const otherInput = document.createElement('input');
            otherInput.type = 'text';
            otherInput.className = 'other-input';
            otherInput.id = `${column.name}_other_input`;
            otherInput.placeholder = t('Enter custom value...');
            otherInput.addEventListener('input', () => { if (otherInput.value) otherRadio.checked = true; });
            otherRadio.addEventListener('change', () => otherInput.focus());
            content.appendChild(otherInput);

            columnDiv.appendChild(content);
            container.appendChild(columnDiv);
        }
    }

    clearClassificationSelections() {
        for (const column of this.classificationColumns) {
            const radios = document.getElementsByName(column.name);
            radios.forEach(radio => radio.checked = false);
            const otherInput = document.getElementById(`${column.name}_other_input`);
            if (otherInput) otherInput.value = '';
        }
    }

    loadClassificationSelections(videoId) {
        const classifications = this.classifiedSongs[videoId];
        if (!classifications) return;
        for (const column of this.classificationColumns) {
            const value = classifications[column.name];
            if (value) {
                const radio = document.querySelector(`input[name="${column.name}"][value="${CSS.escape(value)}"]`);
                if (radio) {
                    radio.checked = true;
                } else {
                    // It's an "Other" value
                    const otherRadio = document.getElementById(`${column.name}_Other`);
                    if (otherRadio) otherRadio.checked = true;
                    const otherInput = document.getElementById(`${column.name}_other_input`);
                    if (otherInput) otherInput.value = value;
                }
            }
        }
    }

    async saveClassification() {
        if (!this.currentSong || this.savingClassification) return; // a second Enter must not skip a song
        const song = this.currentSong;
        const classifications = {};
        for (const column of this.classificationColumns) {
            const radios = document.getElementsByName(column.name);
            let selectedValue = null;
            for (const radio of radios) {
                if (radio.checked) {
                    selectedValue = radio.value;
                    break;
                }
            }
            if (selectedValue === 'Other') {
                const otherInput = document.getElementById(`${column.name}_other_input`);
                selectedValue = otherInput.value;
                if (!selectedValue.trim()) {
                    window.appDialogs.alert(`Please enter a value for ${column.name} 'Other' field.`);
                    return;
                }
            }
            if (!selectedValue) {
                window.appDialogs.alert(`Please select a ${column.name}.`);
                return;
            }
            classifications[column.name] = selectedValue;
        }

        const videoId = song.videoId;
        this.classifiedSongs[videoId] = classifications;
        window.electronAPI.notifySearch('classified', { id: videoId, values: classifications });

        const fileIndex = this.unclassifiedSongs.indexOf(song.fileName);
        if (fileIndex !== -1) {
            this.unclassifiedSongs.splice(fileIndex, 1);
        }

        // Silent save to current CSV
        this.savingClassification = true;
        try {
            if (this.config.lastCSVFile) await this.writeClassificationsCSV(this.config.lastCSVFile);
        } finally {
            this.savingClassification = false;
        }
        this.updateStats();
        if (this.currentSong === song) this.nextSong(); // unless another one was chosen meanwhile
    }

    updateStats() {
        const totalClassified = Object.keys(this.classifiedSongs).length;
        const totalSongs = this.allSongNames.length;
        const stats = document.getElementById('stats');
        if (stats) {
            stats.innerHTML = `${t('Classified')}: ${totalClassified}/<b>${totalSongs}</b>`;
        }
    }

    openPermutationModal() {
        if (this.classificationColumns.length === 0) {
            window.appDialogs.alert('No classification columns defined.');
            return;
        }

        // Only render if not already rendered to persist choices
        const container = document.getElementById('permutationContent');
        if (container && container.innerHTML === '') {
            this.renderPermutationModal();
        }

        document.getElementById('permutationModal').style.display = 'block';
    }

    closePermutationModal() {
        document.getElementById('permutationModal').style.display = 'none';
    }

    /** Everything the playlist list shows, also its two special rows. */
    getPlaylistIds() {
        return ['__ON_NO_PLAYLIST__', '__NOT_FROM_YOUTUBE__', ...this.allPlaylists.map(playlist => playlist.id)];
    }

    /** What is chosen, or null when that is everything, so songs and playlists added later are included. */
    allOr(chosen, ids) {
        return ids.every(id => chosen.has(id)) ? null : chosen;
    }

    showSelectedCount(elementId, chosen, ids, pattern) {
        const text = !chosen || !this.allOr(chosen, ids) ? 'All selected' : chosen.size ? [pattern, chosen.size] : 'None selected';
        setText(document.getElementById(elementId), text);
    }

    openPlaylistModal() {
        this.selectedPlaylists ??= new Set(this.getPlaylistIds());
        this.renderPlaylistList();
        document.getElementById('playlistModal').style.display = 'block';
    }

    closePlaylistModal() {
        document.getElementById('playlistModal').style.display = 'none';
        this.selectedPlaylists = this.allOr(this.selectedPlaylists, this.getPlaylistIds());
        this.updateSelectedPlaylistsCount();
        this.smartPermutation.manualChoiceChanged();
    }

    updateSelectedPlaylistsCount() {
        this.showSelectedCount('selectedPlaylistsCount', this.selectedPlaylists, this.getPlaylistIds(), '{0} playlists selected');
    }

    renderPlaylistList() {
        const list = document.getElementById('playlistList');
        if (!list) return;

        const searchInput = document.getElementById('playlistSearch');
        const sortSelect = document.getElementById('playlistSortSelect');

        const filterText = searchInput ? searchInput.value.toLowerCase() : '';
        const sortBy = sortSelect ? sortSelect.value : 'name';

        list.innerHTML = '';

        // FIX: Add special rows at the top for non-YouTube and no-playlist filtering
        // Standardize: Use 'id' consistently for all rows
        const specialRows = [
            { id: '__ON_NO_PLAYLIST__', displayName: 'On No Playlist', count: this.songsOutsidePlaylists.noPlaylist },
            { id: '__NOT_FROM_YOUTUBE__', displayName: 'Not From YouTube', count: this.songsOutsidePlaylists.notYouTube }
        ];

        // Render special rows
        specialRows.forEach((sp) => {
            const item = document.createElement('div');
            item.className = 'playlist-item checkbox-item';
            item.style.display = 'flex';
            item.style.alignItems = 'center';
            item.style.padding = '5px';
            item.style.cursor = 'pointer';
            item.style.backgroundColor = '#2a2a2a';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this.selectedPlaylists.has(sp.id);
            cb.style.marginRight = '8px';

            const toggle = (isChecked) => {
                cb.checked = isChecked;
                if (isChecked) {
                    this.selectedPlaylists.add(sp.id);
                } else {
                    this.selectedPlaylists.delete(sp.id);
                }
                document.getElementById('selectAllPlaylists').checked = this.isEveryPlaylistChecked(filtered);
                this.updateSelectedPlaylistsCount();
            };

            cb.onclick = (e) => {
                e.stopPropagation();
                toggle(cb.checked);
            };
            item.onclick = (e) => {
                if (e.target !== cb) {
                    cb.dispatchEvent(new MouseEvent('click', {
                        bubbles: true,
                        cancelable: true,
                        view: window,
                        shiftKey: e.shiftKey
                    }));
                }
            };

            const label = document.createElement('div');
            label.style.flex = '1';
            label.style.display = 'flex';
            label.style.justifyContent = 'space-between';
            label.style.fontStyle = 'italic';
            label.innerHTML = `<span style="color: #aaa;">${t(sp.displayName)}</span> <span style="color: #666;">${tf('{0} songs', sp.count)}</span>`;

            item.appendChild(cb);
            item.appendChild(label);
            list.appendChild(item);
        });

        // Removed separator line as requested

        // Filter with wildcard support (_ matches any character in BOTH directions)
        let filtered = this.allPlaylists;
        if (filterText) {
            filtered = this.allPlaylists.filter(pl => this.bidirectionalMatch(filterText, pl.name));
        }

        const sorted = filtered.sort((a, b) => {
            if (sortBy === 'name') return a.name.localeCompare(b.name);
            if (sortBy === 'count') return b.count - a.count;
            return 0;
        });

        sorted.forEach((pl, index) => {
            const item = document.createElement('div');
            item.className = 'playlist-item checkbox-item';
            item.style.display = 'flex';
            item.style.alignItems = 'center';
            item.style.padding = '5px';
            item.style.cursor = 'pointer';
            item.style.userSelect = 'none';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this.selectedPlaylists.has(pl.id);
            cb.style.marginRight = '8px';

            const doClick = (targetChecked) => {
                cb.checked = targetChecked;
                if (targetChecked) {
                    this.selectedPlaylists.add(pl.id);
                } else {
                    this.selectedPlaylists.delete(pl.id);
                }
                this.lastPlaylistClickIndex = index;
                this.lastPlaylistClickAction = targetChecked;
                this.updateSelectedPlaylistsCount();

                // Auto-sync Select All state
                const selectAllCb = document.getElementById('selectAllPlaylists');
                if (selectAllCb) {
                    const allChecked = this.isEveryPlaylistChecked(filtered);
                    selectAllCb.checked = allChecked;
                }
            };

            cb.onclick = (e) => {
                e.stopPropagation();
                const isChecked = cb.checked;

                if (e.shiftKey && this.lastPlaylistClickIndex !== undefined && this.lastPlaylistClickIndex !== index) {
                    const action = this.lastPlaylistClickAction;
                    const start = Math.min(this.lastPlaylistClickIndex, index);
                    const end = Math.max(this.lastPlaylistClickIndex, index);

                    for (let i = start; i <= end; i++) {
                        const plId = sorted[i].id;
                        if (action) {
                            this.selectedPlaylists.add(plId);
                        } else {
                            this.selectedPlaylists.delete(plId);
                        }
                    }
                    this.lastPlaylistClickIndex = index;
                    this.renderPlaylistList();
                } else {
                    if (isChecked) {
                        this.selectedPlaylists.add(pl.id);
                    } else {
                        this.selectedPlaylists.delete(pl.id);
                    }
                    this.lastPlaylistClickIndex = index;
                    this.lastPlaylistClickAction = isChecked;
                    this.updateSelectedPlaylistsCount();

                    const selectAllCb = document.getElementById('selectAllPlaylists');
                    if (selectAllCb) {
                        const allChecked = this.isEveryPlaylistChecked(filtered);
                        selectAllCb.checked = allChecked;
                    }
                }
            };

            const label = document.createElement('div');
            label.style.flex = '1';
            label.style.display = 'flex';
            label.style.justifyContent = 'space-between';
            label.innerHTML = `<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; padding-right: 10px;">${pl.name}</span> <span style="color: #888; white-space: nowrap; flex-shrink: 0;">${tf('{0} songs', pl.count)}</span>`;

            item.onclick = (e) => {
                if (e.target.closest('button')) return;
                cb.dispatchEvent(new MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    view: window,
                    shiftKey: e.shiftKey
                }));
            };

            item.appendChild(cb);
            item.appendChild(label);
            list.appendChild(item);
        });

        // Update select all checkbox state at the end of rendering
        const selectAllCb = document.getElementById('selectAllPlaylists');
        if (selectAllCb) {
            const allChecked = this.isEveryPlaylistChecked(filtered);
            selectAllCb.checked = allChecked;
        }
    }

    /** The rows that "Select All" is about: the found playlists and, without a search, the two special rows. */
    getPlaylistRowIds(filtered) {
        const ids = filtered.map(playlist => playlist.id);
        return document.getElementById('playlistSearch').value.trim() ? ids : [...this.getPlaylistIds().slice(0, 2), ...ids];
    }

    isEveryPlaylistChecked(filtered) {
        const ids = this.getPlaylistRowIds(filtered);
        return ids.length > 0 && ids.every(id => this.selectedPlaylists.has(id));
    }

    selectAllPlaylists(checked) {
        const searchInput = document.getElementById('playlistSearch');
        const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : '';

        // Filter playlists by search if active
        let filtered = this.allPlaylists;
        if (searchTerm) {
            filtered = this.allPlaylists.filter(pl => this.bidirectionalMatch(searchTerm, pl.name));
        }

        for (const id of this.getPlaylistRowIds(filtered)) {
            if (checked) this.selectedPlaylists.add(id);
            else this.selectedPlaylists.delete(id);
        }
        this.updateSelectedPlaylistsCount();
        this.renderPlaylistList();
    }

    // Song selection modal functions
    getSongIds() {
        return this.allSongNames.map(song => this.getSongIdentifier(song.name));
    }

    openSongModal() {
        this.selectedSongs ??= new Set(this.getSongIds());
        this.renderSongList();
        document.getElementById('songModal').style.display = 'block';
    }

    closeSongModal() {
        document.getElementById('songModal').style.display = 'none';
        this.selectedSongs = this.allOr(this.selectedSongs, this.getSongIds());
        this.updateSelectedSongsCount();
        this.smartPermutation.manualChoiceChanged();
    }

    updateSelectedSongsCount() {
        this.showSelectedCount('selectedSongsCount', this.selectedSongs, this.getSongIds(), '{0} songs selected');
    }

    /** Every local song with its title (file name without ID and extension) and known duration. */
    describeSongs() {
        return this.allSongNames.map(s => {
            const match = s.name.match(this.getSongMatchPattern());
            return {
                name: s.name,
                path: s.path,
                videoId: this.getSongIdentifier(s.name),
                title: match ? match[1].trim() : s.name.replace(/\.[^.]+$/, ''),
                duration: this.songDurations[this.getConfigKey(s.name)] || 0
            };
        });
    }

    renderSongList() {
        const list = document.getElementById('songList');
        if (!list) return;

        const searchInput = document.getElementById('songSearch');
        const sortSelect = document.getElementById('songSortSelect');

        const filterText = searchInput ? searchInput.value.toLowerCase() : '';
        const sortBy = sortSelect ? sortSelect.value : 'name';

        list.innerHTML = '';

        const songsData = this.describeSongs();

        // Filter with wildcard support (_ matches any character in BOTH directions)
        let filtered = songsData;
        if (filterText) {
            filtered = songsData.filter(s => this.bidirectionalMatch(filterText, s.title) || this.bidirectionalMatch(filterText, s.videoId));
        }

        const sorted = filtered.sort((a, b) => {
            if (sortBy === 'name') return a.title.localeCompare(b.title);
            if (sortBy === 'duration') return b.duration - a.duration;
            return 0;
        });

        sorted.forEach((song, index) => {
            const item = document.createElement('div');
            item.className = 'playlist-item checkbox-item';
            item.style.display = 'flex';
            item.style.alignItems = 'center';
            item.style.padding = '5px';
            item.style.cursor = 'pointer';
            item.style.userSelect = 'none';

            // Checkbox
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = this.selectedSongs.has(song.videoId);
            cb.style.marginRight = '8px';

            cb.onclick = (e) => {
                e.stopPropagation();
                const isChecked = cb.checked;

                if (e.shiftKey && this.lastSongClickIndex !== undefined && this.lastSongClickIndex !== index) {
                    const action = this.lastSongClickAction;
                    const start = Math.min(this.lastSongClickIndex, index);
                    const end = Math.max(this.lastSongClickIndex, index);

                    for (let i = start; i <= end; i++) {
                        const vid = sorted[i].videoId;
                        if (action) {
                            this.selectedSongs.add(vid);
                        } else {
                            this.selectedSongs.delete(vid);
                        }
                    }
                    this.lastSongClickIndex = index;
                    this.renderSongList();
                } else {
                    if (isChecked) {
                        this.selectedSongs.add(song.videoId);
                    } else {
                        this.selectedSongs.delete(song.videoId);
                    }
                    this.lastSongClickIndex = index;
                    this.lastSongClickAction = isChecked;
                    this.updateSelectedSongsCount();

                    const selectAllCb = document.getElementById('selectAllSongs');
                    if (selectAllCb) {
                        const allChecked = filtered.every(s => this.selectedSongs.has(s.videoId));
                        selectAllCb.checked = allChecked;
                    }
                }
            };

            const label = document.createElement('div');
            label.style.flex = '1';
            label.style.display = 'flex';
            label.style.justifyContent = 'space-between';
            label.style.minWidth = '0';
            label.style.overflow = 'hidden';
            const durationStr = song.duration ? this.formatTime(song.duration) : '';
            label.innerHTML = `<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; padding-right: 10px;">${song.title}</span> <span style="color: #888; white-space: nowrap; flex-shrink: 0;">${durationStr}</span>`;

            item.onclick = (e) => {
                if (e.target.closest('button')) return;
                cb.dispatchEvent(new MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    view: window,
                    shiftKey: e.shiftKey
                }));
            };

            item.appendChild(cb);
            item.appendChild(label);
            list.appendChild(item);
        });

        // Update select all checkbox state at the end of rendering
        const selectAllCb = document.getElementById('selectAllSongs');
        if (selectAllCb) {
            const allChecked = filtered.length > 0 && filtered.every(s => this.selectedSongs.has(s.videoId));
            selectAllCb.checked = allChecked;
        }
    }

    selectAllSongs(checked) {
        const searchInput = document.getElementById('songSearch');
        const filterText = searchInput ? searchInput.value.toLowerCase().trim() : '';

        // FIX: Include ALL songs
        const songsData = this.describeSongs();

        // Filter by search if active (with wildcard support)
        let filtered = songsData;
        if (filterText) {
            filtered = songsData.filter(s => this.bidirectionalMatch(filterText, s.title) || this.bidirectionalMatch(filterText, s.videoId));
        }

        for (const { videoId } of filtered) {
            if (checked) this.selectedSongs.add(videoId);
            else this.selectedSongs.delete(videoId);
        }
        this.updateSelectedSongsCount();
        this.renderSongList();
    }

    renderPermutationModal() {
        const container = document.getElementById('permutationContent');
        if (!container) return;
        container.innerHTML = '';

        for (const column of this.classificationColumns) {
            const columnDiv = document.createElement('div');
            columnDiv.className = 'classification-column';

            const header = document.createElement('div');
            header.className = 'column-header';
            setText(header, ['Select {0}', column.name]);
            columnDiv.appendChild(header);

            const content = document.createElement('div');
            content.className = 'column-content';

            // Helper to update Select All checkbox state
            const updateSelectAllState = () => {
                const checkboxes = content.querySelectorAll('input[type="checkbox"]:not([id$="_SelectAll"])');
                const allChecked = Array.from(checkboxes).every(cb => cb.checked);
                const selectAllCheck = content.querySelector('input[id$="_SelectAll"]');
                if (selectAllCheck) selectAllCheck.checked = allChecked;
            };

            // Select All
            const selectAllItem = document.createElement('div');
            selectAllItem.className = 'checkbox-item';
            const selectAllCheck = document.createElement('input');
            selectAllCheck.type = 'checkbox';
            selectAllCheck.id = `perm_${column.name}_SelectAll`;
            const selectAllLabel = document.createElement('label');
            selectAllLabel.htmlFor = selectAllCheck.id;
            setText(selectAllLabel, 'Select all');

            selectAllCheck.addEventListener('change', (e) => {
                const checkboxes = content.querySelectorAll('input[type="checkbox"]');
                checkboxes.forEach(cb => { if (cb !== selectAllCheck) cb.checked = e.target.checked; });
            });

            selectAllItem.appendChild(selectAllCheck);
            selectAllItem.appendChild(selectAllLabel);
            content.appendChild(selectAllItem);

            const separator = document.createElement('div');
            separator.className = 'separator';
            content.appendChild(separator);

            // Row rendering helper
            const renderRow = (value, displayName, translated = false) => {
                const item = document.createElement('div');
                item.className = 'checkbox-item';
                item.style.cursor = 'pointer';
                item.style.userSelect = 'none';

                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.id = `perm_${column.name}_${value}`;
                checkbox.dataset.value = value;
                checkbox.checked = true; // Default to checked

                const label = document.createElement('label');
                label.htmlFor = checkbox.id;
                if (translated) setText(label, displayName);
                else label.textContent = displayName;
                label.style.pointerEvents = 'none';

                checkbox.onclick = (e) => {
                    e.stopPropagation();
                    const isChecked = checkbox.checked;
                    const rowItems = Array.from(content.querySelectorAll('.checkbox-item')).filter(i => !i.querySelector('[id$="_SelectAll"]'));
                    const currentIndex = rowItems.indexOf(item);

                    if (e.shiftKey && content.dataset.lastClickIndex !== undefined) {
                        const action = content.dataset.lastClickAction === 'true';
                        const start = Math.min(parseInt(content.dataset.lastClickIndex), currentIndex);
                        const end = Math.max(parseInt(content.dataset.lastClickIndex), currentIndex);

                        for (let i = start; i <= end; i++) {
                            const cb = rowItems[i].querySelector('input[type="checkbox"]');
                            if (cb) cb.checked = action;
                        }
                        content.dataset.lastClickIndex = currentIndex;
                        updateSelectAllState();
                    } else {
                        content.dataset.lastClickIndex = currentIndex;
                        content.dataset.lastClickAction = isChecked;
                        updateSelectAllState();
                    }
                };

                item.onclick = (e) => {
                    checkbox.dispatchEvent(new MouseEvent('click', {
                        bubbles: true,
                        cancelable: true,
                        view: window,
                        shiftKey: e.shiftKey
                    }));
                };
                item.appendChild(checkbox);
                item.appendChild(label);
                content.appendChild(item);
            };

            // Unclassified
            renderRow('Unclassified', 'Unclassified', true);

            // Values
            for (const value of column.values) {
                renderRow(value, value);
            }

            // Other
            renderRow('Other', 'Other (everything else)', true);

            columnDiv.appendChild(content);
            container.appendChild(columnDiv);
            updateSelectAllState();
        }
    }
    /** The checked values of every column. */
    getCheckedCriteria() {
        return Object.fromEntries(this.classificationColumns.map(column => [column.name,
            Array.from(document.querySelectorAll(`input[id^="perm_${column.name}_"]:checked`))
                .filter(c => !c.id.endsWith('_SelectAll'))
                .map(c => c.dataset.value)]));
    }

    /** Names of the songs for the permutation, not yet shuffled or sorted. */
    async getChosenSongs() {
        if (!this.smartPermutation.enabled) return this.filterByChoices();
        const { ids } = await this.smartPermutation.select();
        return this.allSongNames.map(s => s.name).filter(name => ids.has(this.getSongIdentifier(name)));
    }

    async createPermutation() {
        let songs;
        try {
            songs = await this.getChosenSongs();
            if (songs.length === 0) throw new Error('No songs match these criteria.');
            songs = this.sortings.random ? this.shuffleArray(songs) : await this.sortings.sort(songs);
        } catch (error) {
            window.appDialogs.alert(error.message);
            return;
        }

        this.songPermutation = songs;
        this.currentSongIndex = 0;
        this.closePermutationModal();

        // FORCE SIDEBAR RE-RENDER: Clear the sidebar HTML entirely
        // This ensures the next playSong() call will consider the sidebar "not rendered"
        // and trigger a full renderThumbnailSidebar() in the new correct order.
        const sidebar = document.getElementById('thumbnailSidebar');
        this.sidebarRenderToken++; // cancel any render still running for the old permutation
        this.sidebarRendering = false;
        if (sidebar) sidebar.innerHTML = '';

        this.playCurrentSong();
        this.updateStats();
    }

    /** IDs of the songs on the chosen playlists; the two special rows stand for songs without one. */
    getChosenPlaylistSongs() {
        const idsOf = playlists => new Set(playlists.flatMap(({ songs }) => songs ?? []).map(song => this.getSongIdentifier(song)));
        const chosen = idsOf(this.allPlaylists.filter(({ id }) => this.selectedPlaylists.has(id)));
        const onAny = idsOf(this.allPlaylists);
        for (const { name } of this.allSongNames) {
            const id = this.getSongIdentifier(name);
            const fits = this.isYouTubeSong(name)
                ? this.selectedPlaylists.has('__ON_NO_PLAYLIST__') && !onAny.has(id)
                : this.selectedPlaylists.has('__NOT_FROM_YOUTUBE__');
            if (fits) chosen.add(id);
        }
        return chosen;
    }

    /** The two duration fields in minutes ("4.08" or "4:05"); NaN where nothing is written. */
    getDurationLimits() {
        return ['minDuration', 'maxDuration'].map(id => {
            const text = document.getElementById(id)?.value.trim() ?? '';
            if (!text.includes(':')) return parseFloat(text);
            const [minutes, seconds] = text.split(':');
            return (parseFloat(minutes) || 0) + (parseFloat(seconds) || 0) / 60;
        });
    }

    getKnownDuration(songName) {
        // Startup scanning stores YouTube durations by video ID, while non-YouTube files keep
        // their full filename as the key. Older configs used the filename for all.
        return this.songDurations[this.getConfigKey(songName)] ?? this.songDurations[songName];
    }

    /** The manual choice: for each part a test of a song name. A song has to pass all of them. */
    getManualTests() {
        const tests = {};
        for (const [column, allowed] of Object.entries(this.getCheckedCriteria())) {
            const { values } = this.classificationColumns.find(({ name }) => name === column);
            const isOther = value => value !== 'Unclassified' && !values.includes(value);
            const allowsOther = document.getElementById(`perm_${column}_Other`)?.checked;
            tests[column] = song => {
                const value = this.classifiedSongs[this.getSongIdentifier(song)]?.[column] || 'Unclassified';
                return !allowed.length || allowed.includes(value) || Boolean(allowsOther && isOther(value));
            };
        }
        const playlistSongs = this.selectedPlaylists && this.getChosenPlaylistSongs();
        const [min, max] = this.getDurationLimits();
        return {
            ...tests,
            Playlists: song => !playlistSongs || playlistSongs.has(this.getSongIdentifier(song)),
            Songs: song => !this.selectedSongs || this.selectedSongs.has(this.getSongIdentifier(song)),
            Duration: song => {
                if (isNaN(min) && isNaN(max)) return true;
                const minutes = (this.getKnownDuration(song) ?? NaN) / 60;
                return !isNaN(minutes) && !(minutes < min) && !(minutes > max);
            }
        };
    }

    /** Names of the songs that fit the checked values, playlists, songs and duration. */
    async filterByChoices() {
        const { Duration: fitsDuration, ...tests } = this.getManualTests();
        const songs = this.allSongNames.map(({ name }) => name).filter(name => Object.values(tests).every(test => test(name)));
        if (this.getDurationLimits().every(isNaN)) return songs;

        // The startup scan measures all songs; this is for one that is still missing
        for (const name of songs.filter(name => this.getKnownDuration(name) === undefined)) {
            const file = this.getFileForSong(name);
            const duration = file && await window.electronAPI.getDuration(file).catch(() => null);
            if (duration) this.songDurations[this.getConfigKey(name)] = duration;
        }
        return songs.filter(fitsDuration);
    }

    /** The manual choice for smart permutations: described for an AI (in English like the whole request) and as tests for the script. */
    getManualChoice() {
        const tests = Object.entries(this.getManualTests());
        const names = new Map(this.allSongNames.map(({ name }) => [this.getSongIdentifier(name), name]));
        const list = values => values.map(value => JSON.stringify(value)).join(', ');
        const lines = Object.entries(this.getCheckedCriteria()).map(([column, checked]) => {
            const { values } = this.classificationColumns.find(({ name }) => name === column);
            if (!checked.length || [...values, 'Unclassified', 'Other'].every(value => checked.includes(value))) return `${column}: all`;
            const text = list(checked.filter(value => value !== 'Other'));
            return `${column}: ${[text, checked.includes('Other') && 'any value the user wrote instead of a standard one'].filter(Boolean).join(', ')}`;
        });
        const playlists = this.selectedPlaylists && [
            ...this.selectedPlaylists.has('__ON_NO_PLAYLIST__') ? ['YouTube songs that are on no playlist'] : [],
            ...this.selectedPlaylists.has('__NOT_FROM_YOUTUBE__') ? ['songs that are not from YouTube'] : [],
            list(this.allPlaylists.filter(({ id }) => this.selectedPlaylists.has(id)).map(({ name }) => name))
        ].filter(Boolean).join(', ');
        const [min, max] = this.getDurationLimits();
        const limits = [!isNaN(min) && `at least ${Math.round(min * 60)} seconds`, !isNaN(max) && `at most ${Math.round(max * 60)} seconds`];
        return {
            text: [
                ...lines,
                `Playlists: ${playlists ?? 'all'}${playlists === '' ? 'none' : ''}`,
                `Songs: ${this.selectedSongs ? `${this.selectedSongs.size} of ${names.size}, picked one by one` : 'all'}`,
                `Duration: ${limits.filter(Boolean).join(', ') || 'any'}`
            ].map(line => `- ${line}`).join('\n'),
            partsOf: id => Object.fromEntries(tests.map(([part, test]) => [part, names.has(id) && test(names.get(id))]))
        };
    }

    async exportConfig() {
        const json = JSON.stringify({
            criteria: this.getCheckedCriteria(),
            selectedPlaylists: [...this.selectedPlaylists ?? []], // empty: all
            selectedSongs: [...this.selectedSongs ?? []],
            minDuration: document.getElementById('minDuration')?.value,
            maxDuration: document.getElementById('maxDuration')?.value,
            ...this.smartPermutation.state,
            ...this.sortings.state
        }, null, 2);
        const permDir = await this.getPortableDir(this.PERMUTATIONS_DIR_NAME);
        const lastInDir = this.config.lastPermutationFile && this.isInsideDir(this.config.lastPermutationFile, permDir);
        const result = await window.electronAPI.showSaveDialog({
            title: 'Export Permutation Config',
            defaultPath: (lastInDir ? this.config.lastPermutationFile : `${permDir}/permutation_config.json`).replace(/\//g, '\\'),
            filters: [{ name: 'JSON Files', extensions: ['json'] }]
        });

        if (!result.canceled && result.filePath) {
            const success = await window.electronAPI.saveCSV(result.filePath, json);
            if (success) {
                // Saved somewhere else? Keep a copy in the portable folder and remember that one.
                this.config.lastPermutationFile = await this.ensureCopyInDir(result.filePath, this.PERMUTATIONS_DIR_NAME);
                this.hiddenItems('hiddenPermutations').set(this.config.lastPermutationFile.split(/[\\/]/).pop(), false);
                await this.saveConfig();
            }
        }
    }

    /** Returns whether the file could be used. */
    async importConfigFromPath(filePath) {
        try {
            const text = await window.electronAPI.readFile(filePath);
            const data = JSON.parse(text);
            const criteria = data.criteria || data; // Handle old format

            // Render modal first if needed (even if hidden) to ensure checkboxes exist
            const container = document.getElementById('permutationContent');
            if (container && container.innerHTML === '') {
                this.renderPermutationModal();
            }

            for (const [columnName, selectedValues] of Object.entries(criteria)) {
                // First uncheck all (including Select All)
                const allChecks = document.querySelectorAll(`input[id^="perm_${columnName}_"]`);
                allChecks.forEach(c => c.checked = false);

                // Check specific values
                for (const value of selectedValues) {
                    const cb = document.getElementById(`perm_${columnName}_${value}`);
                    if (cb) cb.checked = true;
                }

                // Update Select All state
                const selectAllCb = document.getElementById(`perm_${columnName}_SelectAll`);
                if (selectAllCb) {
                    const checkboxes = Array.from(document.querySelectorAll(`input[id^="perm_${columnName}_"]:not([id$="_SelectAll"])`));
                    if (checkboxes.length > 0 && checkboxes.every(cb => cb.checked)) {
                        selectAllCb.checked = true;
                    }
                }
            }

            this.selectedPlaylists = data.selectedPlaylists?.length ? new Set(data.selectedPlaylists) : null;
            this.updateSelectedPlaylistsCount();
            this.selectedSongs = data.selectedSongs?.length ? new Set(data.selectedSongs) : null;
            this.updateSelectedSongsCount();
            this.smartPermutation.state = data;
            await this.sortings.load(data);

            if (data.minDuration !== undefined) {
                const el = document.getElementById('minDuration');
                if (el) el.value = data.minDuration || '';
            } else {
                const el = document.getElementById('minDuration');
                if (el) el.value = '';
            }
            if (data.maxDuration !== undefined) {
                const el = document.getElementById('maxDuration');
                if (el) el.value = data.maxDuration || '';
            } else {
                const el = document.getElementById('maxDuration');
                if (el) el.value = '';
            }

            this.config.lastPermutationFile = filePath;
            await this.saveConfig();
            return true;
        } catch (err) {
            console.error('Could not import config:', err);
            window.appDialogs.alert('Could not import config: ' + err.message);
            return false;
        }
    }

    // =========================================================================
    // YouTube Backup Integration Methods
    // =========================================================================

    async initYTBackup() {
        if (this.ytBackupPromise) return this.ytBackupPromise;

        this.ytBackupPromise = (async () => {
            try {
                const appPath = await window.electronAPI.getAppPath();
                const ytBackup = new YTBackup(appPath);
                this.takeoutManager = new TakeoutManager(appPath, ytBackup);
                ytBackup.takeoutManager = this.takeoutManager;
                await window.electronAPI.ensureDir(this.takeoutManager.dir);

                // Set progress callback
                // Set progress callback
                ytBackup.onProgress = (data) => {
                    // Check if data is object {status, itemName, percentage} or legacy string
                    const isObj = typeof data === 'object' && data !== null;
                    const statusText = isObj ? data.status : "Working";
                    const itemText = isObj ? data.itemName : data;
                    const pct = isObj ? data.percentage : -1;

                    // Update Labels
                    const lblStatus = document.getElementById('backupStatusLabel');
                    const lblItem = document.getElementById('backupItemName');
                    if (lblStatus) setText(lblStatus, statusText);
                    if (lblItem) lblItem.textContent = itemText;
                    if (lblItem) lblItem.title = itemText; // Tooltip for long names

                    // Update Bar Width
                    // If percentage is -1, maybe show indeterminate or keep previous?
                    // For now, if percentage is provided, use it.
                    if (pct >= 0) {
                        const bar = document.getElementById('backupProgressBar');
                        if (bar) bar.style.width = `${pct}%`;
                    }
                };

                await ytBackup.init();
                this.ytBackup = ytBackup;

                // Task 21: Early Sync if music directory exists
                if (this.musicDirectory) {
                    console.log('[YTBackup] Syncing local files with history...');
                    await ytBackup.syncDownloadsWithDisk(this.musicDirectory);
                    console.log('[YTBackup] Initial Sync complete.');
                }

                return ytBackup;
            } catch (err) {
                console.error('[YTBackup] Global Init Error:', err);
                this.ytBackupPromise = null; // Allow retry
                throw err;
            }
        })();

        return this.ytBackupPromise;
    }

    /** Buttons without room show only their icons: first the red ones, then all. */
    fitDownloadHeader() {
        const buttons = document.querySelector('#backupModal .header-buttons');
        const heading = document.querySelector('#backupModal h2');
        for (const icons of ['', 'red', 'all']) {
            buttons.dataset.icons = icons;
            if (heading.scrollWidth <= heading.clientWidth) return; // the heading gives way first
        }
    }

    openBackupModal() {
        const modal = document.getElementById('backupModal');
        if (modal) {
            modal.style.display = 'block';
            this.initYTBackup().then(async (ytBackup) => {
                console.log('[YTBackup] Modal opened. Initializing wrapper...');
                // FORCE reload of data to pick up external changes
                await ytBackup.init();
                console.log('[YTBackup] Settings loaded:', ytBackup.settings);

                // 1. Restore sort type (normalized to lowercase for value matching)
                if (ytBackup.settings.playlist_sort_type) {
                    const sortVal = ytBackup.settings.playlist_sort_type.toLowerCase();
                    console.log('[YTBackup] Restoring sort type:', sortVal);
                    const sortSelect = document.getElementById('backupPlaylistSortSelect');
                    if (sortSelect) {
                        const exists = Array.from(sortSelect.options).some(opt => opt.value === sortVal);
                        if (exists) sortSelect.value = sortVal;
                        else if (sortVal.includes('video')) sortSelect.value = 'count';
                    }
                }

                if (ytBackup.settings.delay_between_downloads) {
                    const delayInput = document.getElementById('downloadDelay');
                    console.log('[YTBackup] Restoring delay:', ytBackup.settings.delay_between_downloads);
                    if (delayInput) delayInput.value = ytBackup.settings.delay_between_downloads;
                }

                // 3. Restore max downloads setting
                if (ytBackup.settings.max_downloads) {
                    const maxDlInput = document.getElementById('maxDownloads');
                    console.log('[YTBackup] Restoring max downloads:', ytBackup.settings.max_downloads);
                    if (maxDlInput) maxDlInput.value = ytBackup.settings.max_downloads;
                }

                // 4. Portable default: always use the project's "seznami predvajanja" folder
                const portableTakeoutFolder = this.takeoutManager ? this.takeoutManager.dir : ytBackup.settings.takeout_folder;
                if (portableTakeoutFolder) {
                    console.log('[YTBackup] Loading portable takeout folder:', portableTakeoutFolder);
                    this.currentTakeoutFolder = portableTakeoutFolder;
                    this.loadBackupPlaylists(portableTakeoutFolder).catch(err => {
                        console.error('[YTBackup] Auto-load failed:', err);
                    });
                }
            }).catch(err => {
                console.error('[YTBackup] Modal init crash:', err);
                window.appDialogs.alert('YTBackup failed to initialize: ' + err.message);
            });
        }
    }

    closeBackupModal() {
        const modal = document.getElementById('backupModal');
        if (modal) {
            modal.style.display = 'none';
        }
    }

    async loadBackupPlaylists(takeoutFolder) {
        console.log('[YTBackup] loadBackupPlaylists called with folder:', takeoutFolder);
        try {
            const ytBackup = await this.initYTBackup();
            console.log('[YTBackup] Instance initialized');

            setText(document.getElementById('backupStatus'), 'Loading playlists...');

            // Save the takeout folder to settings
            ytBackup.settings.takeout_folder = takeoutFolder;
            await ytBackup.saveSettings();
            console.log('[YTBackup] Settings saved');

            // Load playlists from takeout folder
            console.log('[YTBackup] Requesting takeout data loading...');
            this.backupPlaylists = this.takeoutManager
                ? await this.takeoutManager.loadPlaylists(takeoutFolder)
                : await ytBackup.loadGoogleTakeoutData(takeoutFolder);
            ytBackup.playlists = this.backupPlaylists;
            console.log('[YTBackup] Takeout data loaded. Playlists:', Object.keys(this.backupPlaylists).length);

            // Load saved selections - be EXTREMELY picky
            const savedSelections = ytBackup.playlistSelections;
            console.log('[YTBackup] Saved selections count:', Object.keys(savedSelections).length);

            this.backupPlaylistVars = {};
            for (const plId in this.backupPlaylists) {
                // ONLY if explicitly true in JSON
                this.backupPlaylistVars[plId] = (savedSelections[plId] === true);
            }

            const selectedCount = Object.values(this.backupPlaylistVars).filter(v => v === true).length;
            setText(document.getElementById('backupStatus'), `Loaded ${Object.keys(this.backupPlaylists).length} playlists (${selectedCount} pre-selected). Ready.`);

            console.log('[YTBackup] Rendering list...');
            this.renderBackupPlaylistList();
        } catch (err) {
            console.error('[YTBackup] FATAL error in loadBackupPlaylists:', err);
            setText(document.getElementById('backupStatus'), `Error: ${err.message}`);
            window.appDialogs.alert('Error loading playlists: ' + err.message);
        }
    }

    renderBackupPlaylistList() {
        const container = document.getElementById('backupPlaylistList');
        if (!container) return;

        const playlists = this.backupPlaylists;
        if (!playlists || Object.keys(playlists).length === 0) {
            container.innerHTML = `<div class="backup-placeholder">${t('Load playlists by selecting a Takeout folder above')}</div>`;
            return;
        }

        // Get sort and search settings
        const sortBy = document.getElementById('backupPlaylistSortSelect')?.value || 'count';
        const searchTerm = document.getElementById('backupPlaylistSearch')?.value?.toLowerCase() || '';

        // Convert to array and filter/sort
        let playlistArray = Object.entries(playlists).map(([id, data]) => ({
            id,
            title: data.title,
            count: data.video_ids.length
        }));

        // Filter by search with wildcard support (_ matches any character in BOTH directions)
        if (searchTerm) {
            playlistArray = playlistArray.filter(p => this.bidirectionalMatch(searchTerm, p.title));
        }

        // Sort
        if (sortBy === 'name') {
            playlistArray.sort((a, b) => a.title.localeCompare(b.title));
        } else if (sortBy === 'unchecked_name') {
            playlistArray.sort((a, b) => {
                const aChecked = !!this.backupPlaylistVars[a.id];
                const bChecked = !!this.backupPlaylistVars[b.id];
                if (aChecked !== bChecked) return aChecked ? 1 : -1;
                return a.title.localeCompare(b.title);
            });
        } else if (sortBy === 'unchecked_count') {
            playlistArray.sort((a, b) => {
                const aChecked = !!this.backupPlaylistVars[a.id];
                const bChecked = !!this.backupPlaylistVars[b.id];
                if (aChecked !== bChecked) return aChecked ? 1 : -1;
                return b.count - a.count;
            });
        } else {
            playlistArray.sort((a, b) => b.count - a.count);
        }

        const prevScrollTop = container.scrollTop;

        // Render
        container.innerHTML = '';
        playlistArray.forEach((pl, index) => {
            const div = document.createElement('div');
            div.className = 'playlist-item checkbox-item';
            div.style.display = 'flex';
            div.style.alignItems = 'center';
            div.style.cursor = 'pointer';

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.id = `backup_pl_${pl.id}`;
            checkbox.checked = this.backupPlaylistVars[pl.id] || false;
            checkbox.style.marginRight = '8px';

            // Prevent text selection
            div.style.userSelect = 'none';

            const persistSelectionState = () => {
                if (this.ytBackup) {
                    this.ytBackup.savePlaylistSelections(this.backupPlaylistVars);
                }
                const selectedCount = Object.values(this.backupPlaylistVars).filter(v => v === true).length;
                const statusEl = document.getElementById('backupStatus');
                if (statusEl && statusEl.dataset.text?.startsWith('["Loaded ')) {
                    setText(statusEl, `Loaded ${Object.keys(this.backupPlaylists).length} playlists (${selectedCount} pre-selected). Ready.`);
                }
            };

            const handleShift = (shouldSelect) => {
                const start = Math.min(this.lastBackupClickIndex, index);
                const end = Math.max(this.lastBackupClickIndex, index);
                for (let i = start; i <= end; i++) {
                    const pid = playlistArray[i].id;
                    this.backupPlaylistVars[pid] = shouldSelect;
                }
                this.lastBackupClickIndex = index;
                persistSelectionState();
                this.renderBackupPlaylistList();
            };

            checkbox.onclick = (e) => {
                e.stopPropagation();
                const isChecked = checkbox.checked;

                if (e.shiftKey && this.lastBackupClickIndex !== undefined && this.lastBackupClickIndex !== index) {
                    handleShift(this.lastBackupClickAction);
                } else {
                    this.backupPlaylistVars[pl.id] = isChecked;
                    this.lastBackupClickIndex = index;
                    this.lastBackupClickAction = isChecked;
                    persistSelectionState();

                    // When sorting by unchecked first, immediately move the checked/unchecked item
                    if (sortBy === 'unchecked_name' || sortBy === 'unchecked_count') {
                        this.renderBackupPlaylistList();
                        return;
                    }

                    const selectAllCb = document.getElementById('selectAllBackupPlaylists');
                    if (selectAllCb) {
                        const allChecked = playlistArray.every(p => this.backupPlaylistVars[p.id]);
                        selectAllCb.checked = allChecked;
                    }
                }
            };

            const label = document.createElement('div');
            label.style.flex = '1';
            label.style.display = 'flex';
            label.style.justifyContent = 'space-between';
            label.innerHTML = `<span style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; padding-right: 10px;">${pl.title}</span> <span style="color: #888; white-space: nowrap; flex-shrink: 0;">${tf('{0} videos', pl.count)}</span>`;

            div.onclick = (e) => {
                if (e.target.closest('button')) return;
                checkbox.dispatchEvent(new MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    view: window,
                    shiftKey: e.shiftKey
                }));
            };

            div.appendChild(checkbox);
            div.appendChild(label);
            container.appendChild(div);
        });

        container.scrollTop = prevScrollTop;

        // Update select all checkbox state
        const selectAllCb = document.getElementById('selectAllBackupPlaylists');
        if (selectAllCb) {
            const allChecked = playlistArray.length > 0 && playlistArray.every(p => this.backupPlaylistVars[p.id]);
            selectAllCb.checked = allChecked;
        }
    }

    selectAllBackupPlaylists(checked) {
        // Get current search term
        const searchInput = document.getElementById('backupPlaylistSearch');
        const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : '';

        // Get all playlist IDs
        let playlistIds = Object.keys(this.backupPlaylists);

        // Filter by search if active
        if (searchTerm) {
            // Support _ as wildcard
            const pattern = searchTerm.replace(/_/g, '.');
            const regex = new RegExp(pattern, 'i');
            playlistIds = playlistIds.filter(id => regex.test(this.backupPlaylists[id].title));
        }

        // Only affect visible playlists
        for (const plId of playlistIds) {
            this.backupPlaylistVars[plId] = checked;
        }
        this.renderBackupPlaylistList();
    }

    selectAllDeleted(checked) {
        const checkboxes = document.querySelectorAll('#deletedList input[type="checkbox"]');
        checkboxes.forEach(cb => cb.checked = checked);
    }

    getSelectedBackupPlaylists() {
        const selected = {};
        for (const plId in this.backupPlaylists) {
            if (this.backupPlaylistVars[plId]) {
                selected[plId] = this.backupPlaylists[plId];
            }
        }
        return selected;
    }

    async runBackupDownload(backup, playlistsOrIds, isRetry = false) {
        if (this.backupDownloadRunning) return { error: 'A download is already running.' };

        const directory = this.musicDirectory;
        const outputFolder = directory.split('/').slice(0, -1).join('/');
        const status = document.getElementById('backupStatus');
        const stopButton = document.getElementById('stopBackupDownloadBtn');
        this.backupDownloadRunning = true;
        if (stopButton) stopButton.hidden = false;

        try {
            const result = await backup.startDownload(playlistsOrIds, outputFolder, isRetry, directory);
            if (stopButton) stopButton.hidden = true;
            if (result.downloadedAudioIds?.length && this.musicDirectory === directory) {
                if (status) setText(status, 'Analyzing downloaded songs...');
                try {
                    await this.loadMusicFromDirectory(directory, false, { refreshOnly: true });
                } catch (error) {
                    console.error('Could not refresh the library after downloads:', error);
                    result.error = [result.error, 'Downloads saved, but library analysis failed: ' + error.message]
                        .filter(Boolean).join(' ');
                }
            }

            if (status) {
                if (result.error) setText(status, `Error: ${result.error}`);
                else setText(status, result.stopped ? 'Stopped.' : 'Complete!', `Success: ${result.completed}, Failed: ${result.failed}, Skipped: ${result.skipped}`);
            }
            return result;
        } finally {
            if (stopButton) stopButton.hidden = true;
            this.backupDownloadRunning = false;
        }
    }

    async startBackupDownload() {
        if (this.backupDownloadRunning) return;
        const selectedPlaylists = this.getSelectedBackupPlaylists();

        if (Object.keys(selectedPlaylists).length === 0) {
            window.appDialogs.alert('Please select at least one playlist.');
            return;
        }

        if (!this.musicDirectory) {
            window.appDialogs.alert('Please set up your music directory first (in the main app).');
            return;
        }

        const ytBackup = await this.initYTBackup();

        // Save current state as defaults for next time
        if (this.ytBackup) {
            const takeoutFolder = this.currentTakeoutFolder || this.ytBackup.settings.takeout_folder || '';
            const sortSelection = document.getElementById('backupPlaylistSortSelect').value;
            const delay = document.getElementById('downloadDelay')?.value || '2';

            this.ytBackup.settings.takeout_folder = takeoutFolder;
            this.ytBackup.settings.playlist_sort_type = sortSelection;
            this.ytBackup.settings.delay_between_downloads = delay;

            await this.ytBackup.saveSettings();
            await this.ytBackup.savePlaylistSelections(this.backupPlaylistVars);
        }

        // Update UI
        setText(document.getElementById('backupStatus'), 'Starting download...');

        // Reset progress bars
        const successBar = document.getElementById('backupProgressBarSuccess');
        const failedBar = document.getElementById('backupProgressBarFailed');
        const countsEl = document.getElementById('backupProgressCounts');
        if (successBar) successBar.style.width = '0%';
        if (failedBar) { failedBar.style.width = '0%'; failedBar.style.left = '0%'; }
        if (countsEl) countsEl.innerHTML = '';

        // Task 7: Setup progress bar callback for green/red segments
        ytBackup.onProgressBar = (success, failed, total, songName) => {
            const successPct = total > 0 ? (success / total) * 100 : 0;
            const failedPct = total > 0 ? (failed / total) * 100 : 0;

            if (successBar) successBar.style.width = `${successPct}%`;
            if (failedBar) {
                failedBar.style.left = `${successPct}%`;
                failedBar.style.width = `${failedPct}%`;
            }
            if (countsEl) {
                const songPart = songName ? ` | <span style="color: #888; font-weight: normal;">${songName}</span>` : '';
                countsEl.innerHTML = `${success + failed}/<b>${total}</b> | <span style="color: #4CAF50;">${t('Success')}: ${success}</span> | <span style="color: #f44336;">${t('Failed')}: ${failed}</span>${songPart}`;
            }
        };

        // Task 18: Clean up text line (remove redundant counts)
        // Task 18 & 19: Clean up text line (remove redundant counts) and handle object progress
        ytBackup.onProgress = (progress) => {
            const nameEl = document.getElementById('backupItemName');
            if (!nameEl) return;

            const text = typeof progress === 'string' ? progress : (progress.raw || "");

            if (text.startsWith('Downloading:')) {
                nameEl.textContent = text.replace('Downloading:', '').trim();
            } else if (text.startsWith('Progress:')) {
                // Ignore progress text as we have the bar/counts
            } else {
                nameEl.textContent = text;
            }
        };

        // Task 21: Build selected playlists map with full objects
        const finalSelectedPlaylists = {};
        for (const plId in this.backupPlaylistVars) {
            if (this.backupPlaylistVars[plId] && this.ytBackup.playlists[plId]) {
                finalSelectedPlaylists[plId] = this.ytBackup.playlists[plId];
            }
        }

        await this.runBackupDownload(ytBackup, finalSelectedPlaylists);
    }

    async handleBrowseTakeoutDir() {
        const dir = await window.electronAPI.selectDirectory();
        if (!dir) return;

        await this.initYTBackup();
        const normSelected = dir.replace(/\\/g, '/').replace(/\/+$/, '');
        const normPortable = this.takeoutManager.dir.replace(/\\/g, '/').replace(/\/+$/, '');

        if (normSelected.toLowerCase() === normPortable.toLowerCase()) {
            await this.loadBackupPlaylists(this.takeoutManager.dir);
            return;
        }

        const source = await this.takeoutManager.findTakeoutSource(dir);
        if (!source) {
            window.appDialogs.alert('The selected folder does not contain valid Takeout playlist CSV files.');
            return;
        }

        this.openImportModeModal({
            type: 'takeout',
            source
        });
    }

    async generatePlaylistDataOnly() {
        if (this.playlistUpdateOpening || this.playlistImportRunning || this.backupDownloadRunning) return;
        this.playlistUpdateOpening = true;
        const updateButton = document.getElementById('generateLinksOnlyBtn');
        if (updateButton) updateButton.disabled = true;
        try {
            if (await window.electronAPI.isYtPlaylistSignedIn()) {
                this.openGooglePlaylistImport();
                return;
            }

            const choice = await window.appDialogs.choose(
                'Sign in to include private and unlisted playlists. Without sign-in, only public playlists are fetched. If you then choose Replace, playlists missing from that result leave the active set; a backup is kept.',
                { title: 'Not signed in to YouTube', confirmLabel: 'Sign in with Google', alternateLabel: 'Public only' }
            );
            if (choice === 'primary') await this.openGooglePlaylistImport(true);
            if (choice === 'alternate') await this.openPublicPlaylistImport();
        } catch (error) {
            void window.appDialogs.alert('Could not open YouTube playlist import: ' + error.message);
        } finally {
            this.playlistUpdateOpening = false;
            if (updateButton && !this.playlistImportRunning) updateButton.disabled = false;
        }
    }

    async openPublicPlaylistImport() {
        const ytBackup = await this.initYTBackup();
        const hasKey = !!(ytBackup.settings.yt_api_key && ytBackup.settings.yt_api_key.trim());
        const hasChannel = !!(ytBackup.settings.yt_channel && ytBackup.settings.yt_channel.trim());

        if (!hasKey || !hasChannel) {
            this.openYtCredsModal({
                focusField: !hasKey ? 'key' : 'channel',
                onSave: () => this.openImportModeModal({ type: 'api' })
            });
            return;
        }

        this.openImportModeModal({ type: 'api' });
    }

    async openGooglePlaylistImport(signIn = false, chooseClient = false) {
        if (this.playlistImportRunning || this.backupDownloadRunning) return;
        if (!signIn) {
            this.openImportModeModal({ type: 'oauth' });
            return;
        }

        // Separate browser consent from playlist fetching and writes.
        this.closeImportModeModal();
        this.pendingImportContext = null;
        this.playlistImportRunning = true;
        const buttons = ['generateLinksOnlyBtn', 'startDownloadBtn', 'browseTakeoutBtn']
            .map(id => document.getElementById(id)).filter(Boolean);
        const status = document.getElementById('backupStatus');
        const detail = document.getElementById('backupProgressCounts');
        const cancel = document.getElementById('cancelGooglePlaylistImportBtn');
        buttons.forEach(button => button.disabled = true);
        if (cancel) cancel.hidden = false;
        if (status) setText(status, 'Opening Google sign-in…');
        if (detail) setText(detail, '');
        let unsubscribe;
        try {
            unsubscribe = window.electronAPI.onYtApiProgress(progress => {
                if (detail) setText(detail, progress.message || '');
            });
            const result = await window.electronAPI.signInYtPlaylistsWithGoogle(chooseClient);
            if (result?.cancelled) {
                if (status) setText(status, 'Google sign-in canceled. No playlists were changed.');
                return;
            }
            if (!result?.success) throw new Error(result?.error || 'Google sign-in did not finish.');
            if (status) setText(status, result.sessionWarning || 'Signed in. Choose how to import playlists.');
            this.openImportModeModal({ type: 'oauth', sessionWarning: result.sessionWarning });
        } catch (error) {
            if (status) setText(status, error.message);
            void window.appDialogs.alert(error.message, { title: 'Google sign-in failed' });
        } finally {
            if (typeof unsubscribe === 'function') unsubscribe();
            if (detail) setText(detail, '');
            if (cancel) cancel.hidden = true;
            buttons.forEach(button => button.disabled = false);
            this.playlistImportRunning = false;
        }
    }

    openImportModeModal(context) {
        this.pendingImportContext = context;
        const modal = document.getElementById('importModeModal');
        const titleEl = document.getElementById('importModeTitle');
        const descEl = document.getElementById('importModeDescription');
        const apiBar = document.getElementById('importModeApiBar');
        const apiInfo = document.getElementById('importModeApiInfo');
        if (!modal) return;

        if (apiBar) apiBar.style.display = context.type === 'takeout' ? 'none' : 'flex';
        for (const id of ['importModeChangeProfileBtn', 'importModeChangeKeyBtn']) {
            const button = document.getElementById(id);
            if (button) button.hidden = context.type !== 'api';
        }
        const signInButton = document.getElementById('googlePlaylistImportBtn');
        if (signInButton) {
            signInButton.hidden = false;
            setText(signInButton, context.type === 'api' ? 'Sign in with Google' : 'Change Google account');
        }
        const googleOptions = document.getElementById('importModeGoogleOptions');
        if (googleOptions) googleOptions.hidden = context.type !== 'oauth';

        if (context.type === 'takeout') {
            if (titleEl) setText(titleEl, '📁 Import Takeout Playlists');
            if (descEl) {
                setText(descEl, `Found ${context.source.videos.length} playlist CSV files in "${context.source.dir}". How would you like to update the program's playlist folder?`);
            }
            if (apiInfo) apiInfo.style.display = 'none';
        } else if (context.type === 'oauth') {
            if (titleEl) setText(titleEl, 'Import playlists with Google sign-in');
            if (descEl) {
                setText(descEl, 'Choose how to import public, unlisted and private playlists from your signed-in YouTube account.');
            }
            if (apiInfo) apiInfo.style.display = 'none';
        } else {
            if (titleEl) setText(titleEl, '🔗 Update Playlists Data (YouTube API)');
            if (descEl) {
                setText(descEl, 'Public playlists only. Add and Overwrite keep local playlists missing from this result. Replace removes them from the active set but keeps a backup.');
            }
            this.refreshImportModeApiInfo();
        }

        modal.style.display = 'flex';
    }

    refreshImportModeApiInfo() {
        const apiInfo = document.getElementById('importModeApiInfo');
        if (!apiInfo || !this.ytBackup) return;
        const ch = this.ytBackup.settings.yt_channel || '(not set)';
        const key = this.ytBackup.settings.yt_api_key ? 'configured' : '(not set)';
        apiInfo.style.display = 'block';
        setText(apiInfo, `YouTube profile: ${ch}  |  API key: ${key}`);
    }

    closeImportModeModal() {
        const modal = document.getElementById('importModeModal');
        if (modal) modal.style.display = 'none';
    }

    openYtCredsModal({ focusField = 'key', onSave = null } = {}) {
        this.ytCredsAfterSave = onSave;
        const modal = document.getElementById('ytCredsModal');
        const keyInput = document.getElementById('ytCredsKeyInput');
        const chInput = document.getElementById('ytCredsChannelInput');
        const errEl = document.getElementById('ytCredsError');
        if (!modal) return;

        if (keyInput) {
            keyInput.value = (this.ytBackup && this.ytBackup.settings.yt_api_key) || '';
            keyInput.type = 'text';
        }
        if (chInput) {
            chInput.value = (this.ytBackup && this.ytBackup.settings.yt_channel) || '';
        }
        if (errEl) setText(errEl, '');

        modal.style.display = 'flex';
        setTimeout(() => {
            if (focusField === 'channel' && chInput) chInput.focus();
            else if (keyInput) keyInput.focus();
        }, 50);
    }

    closeYtCredsModal() {
        const modal = document.getElementById('ytCredsModal');
        if (modal) modal.style.display = 'none';
        this.ytCredsAfterSave = null;
    }

    async saveYtCredsFromModal() {
        const keyInput = document.getElementById('ytCredsKeyInput');
        const chInput = document.getElementById('ytCredsChannelInput');
        const errEl = document.getElementById('ytCredsError');
        const apiKey = (keyInput?.value || '').trim();
        const channel = (chInput?.value || '').trim();

        if (!apiKey) {
            if (errEl) setText(errEl, 'Please enter a YouTube Data API v3 key.');
            return;
        }
        if (!channel) {
            if (errEl) setText(errEl, 'Please enter a YouTube channel (@handle, URL or channel ID).');
            return;
        }

        const ytBackup = await this.initYTBackup();
        ytBackup.settings.yt_api_key = apiKey;
        ytBackup.settings.yt_channel = channel;
        await ytBackup.saveSettings();

        const cb = this.ytCredsAfterSave;
        this.closeYtCredsModal();
        if (typeof cb === 'function') cb();
    }

    async executePlaylistImport(mode) {
        const context = this.pendingImportContext;
        this.closeImportModeModal();
        this.pendingImportContext = null;
        if (!context || this.playlistImportRunning || this.backupDownloadRunning) return;

        const useGoogle = context.type === 'oauth';
        const statusEl = document.getElementById('backupStatus');
        const countsEl = document.getElementById('backupProgressCounts');
        const successBar = document.getElementById('backupProgressBarSuccess');
        const failedBar = document.getElementById('backupProgressBarFailed');
        const startBtn = document.getElementById('startDownloadBtn');
        const updateBtn = document.getElementById('generateLinksOnlyBtn');
        const browseBtn = document.getElementById('browseTakeoutBtn');
        const googleBtn = document.getElementById('googlePlaylistImportBtn');
        const cancelGoogle = document.getElementById('cancelGooglePlaylistImportBtn');

        const setBusy = (busy) => {
            this.playlistImportRunning = busy;
            if (googleBtn) googleBtn.disabled = busy;
            if (startBtn) startBtn.disabled = busy;
            if (updateBtn) updateBtn.disabled = busy;
            if (browseBtn) browseBtn.disabled = busy;
        };

        try {
            setBusy(true);
            const ytBackup = await this.initYTBackup();
            let source = context.source;
            const sessionWarning = context.sessionWarning || '';

            if (context.type === 'api' || useGoogle) {
                const apiKey = (ytBackup.settings.yt_api_key || '').trim();
                const channel = (ytBackup.settings.yt_channel || '').trim();
                if (!useGoogle && (!apiKey || !channel)) {
                    setBusy(false);
                    this.openYtCredsModal({ onSave: () => this.openImportModeModal({ type: 'api' }) });
                    return;
                }

                if (successBar) successBar.style.width = '0%';
                if (failedBar) { failedBar.style.width = '0%'; failedBar.style.left = '0%'; }
                if (statusEl) setText(statusEl, useGoogle ? 'Connecting to your Google account...' : 'Connecting to YouTube API...');
                if (countsEl) setText(countsEl, useGoogle ? '' : 'Looking up channel...');

                const unsubscribe = window.electronAPI.onYtApiProgress((p) => {
                    if (statusEl) setText(statusEl, useGoogle ? 'Google playlist import in progress...' : 'Processing YouTube API requests...');
                    if (p.total && p.current !== undefined) {
                        const pct = Math.round((p.current / p.total) * 100);
                        if (successBar) successBar.style.width = `${pct}%`;
                        if (countsEl) setText(countsEl, `${p.current}/${p.total} playlists | ${p.message || ''}`);
                    } else if (countsEl && p.message) {
                        setText(countsEl, p.message);
                    }
                });

                let apiRes;
                try {
                    if (useGoogle && cancelGoogle) cancelGoogle.hidden = false;
                    apiRes = useGoogle
                        ? await window.electronAPI.fetchYtPlaylistsWithGoogle()
                        : await window.electronAPI.fetchYtPlaylists(apiKey, channel);
                } finally {
                    if (cancelGoogle) cancelGoogle.hidden = true;
                    if (typeof unsubscribe === 'function') unsubscribe();
                }

                if (apiRes?.cancelled) {
                    if (statusEl) setText(statusEl, 'Google import canceled. Existing playlists were not changed.');
                    if (countsEl) setText(countsEl, '');
                    return;
                }
                if (!apiRes || !apiRes.success) {
                    const errMsg = (apiRes && apiRes.error) || 'Failed to fetch playlists from YouTube API.';
                    if (statusEl) setText(statusEl, `YouTube API Error: ${errMsg}`);
                    if (countsEl) setText(countsEl, '');
                    await window.appDialogs.alert(`YouTube API Error:\n${errMsg}`);
                    if (!useGoogle) this.openYtCredsModal({ onSave: () => this.openImportModeModal({ type: 'api' }) });
                    return;
                }

                if (useGoogle && mode === 'replace' && apiRes.playlists?.length > 0) {
                    const proceed = await window.appDialogs.confirm(
                        `Replace the active set with ${apiRes.playlists.length} playlists from “${apiRes.channelTitle || 'the signed-in YouTube channel'}”? The previous set will be backed up.`,
                        { title: 'Replace playlists?', confirmLabel: 'Replace' }
                    );
                    if (!proceed) {
                        if (statusEl) setText(statusEl, 'Playlist replacement canceled. Existing playlists were not changed.');
                        if (countsEl) setText(countsEl, '');
                        return;
                    }
                }

                if (useGoogle && apiRes.playlists?.length === 0) {
                    if (statusEl) setText(statusEl, 'This YouTube channel has no importable playlists. Existing playlists were not changed.');
                    if (countsEl) setText(countsEl, '');
                    return;
                }
                if (successBar) successBar.style.width = '100%';
                if (statusEl) setText(statusEl, 'Saving playlist files...');
                source = await this.takeoutManager.sourceFromApi(apiRes);
            } else {
                if (statusEl) setText(statusEl, 'Updating playlist files...');
            }

            const stats = await this.takeoutManager.importSource(source, mode);
            await this.loadBackupPlaylists(this.takeoutManager.dir);

            // Download checkboxes must not filter which imported playlists are visible in the library.
            await ytBackup.generatePlaylistData(this.backupPlaylists);
            await this.loadPlaylists();

            const selectedCount = Object.values(this.backupPlaylistVars).filter(v => v === true).length;
            if (statusEl) {
                const parts = [`Loaded ${Object.keys(this.backupPlaylists).length} playlists (${selectedCount} pre-selected). Updated (${stats.copied} written, ${stats.skipped} kept).`];
                if (stats.backupPath) parts.push(`Previous playlists backed up to: ${stats.backupPath}`);
                if (sessionWarning) parts.push(sessionWarning);
                setText(statusEl, ...parts);
            }
            if (countsEl) setText(countsEl, '');
        } catch (err) {
            console.error('[YTBackup] Playlist import failed:', err);
            if (statusEl) setText(statusEl, `Error: ${err.message}`);
            window.appDialogs.alert('Error updating playlists: ' + err.message);
        } finally {
            if (cancelGoogle) cancelGoogle.hidden = true;
            setBusy(false);
        }
    }

    async openUnavailableModal() {
        const modal = document.getElementById('unavailableModal');
        if (!modal) return;

        // Task 21: Show modal immediately for better responsiveness
        modal.style.display = 'block';

        try {
            const ytBackup = await this.initYTBackup();

            // Reload unavailable videos
            ytBackup.unavailableVideos = await ytBackup.loadTrackingData(ytBackup.unavailableVideosFile);

            // Restore sort type
            if (ytBackup.settings.deleted_sort_type) {
                const sortVal = ytBackup.settings.deleted_sort_type.toLowerCase();
                const sortSelect = document.getElementById('unavailableSortSelect');
                if (sortSelect) {
                    if (sortVal.includes('newest')) sortSelect.value = 'newest';
                    else if (sortVal.includes('oldest')) sortSelect.value = 'oldest';
                    else if (sortVal.includes('id')) sortSelect.value = 'id';
                }
            }

            // Task 18: Check file status for dots
            const outputFolder = this.musicDirectory.split('/').slice(0, -1).join('/');
            const audioDir = outputFolder + '/Audio';
            const thumbnailDir = outputFolder + '/Thumbnails';
            try {
                this.unavailableFileStatus = await ytBackup.checkExistingAudio(Array.from(ytBackup.unavailableVideos), audioDir, thumbnailDir);
            } catch (e) {
                console.error('Error checking file status for unavailable:', e);
                this.unavailableFileStatus = {};
            }

            this.renderUnavailableList();
        } catch (err) {
            console.error('[YTBackup] Error opening unavailable modal:', err);
            window.appDialogs.alert('Failed to load unavailable videos: ' + err.message);
        }
    }

    closeUnavailableModal() {
        const modal = document.getElementById('unavailableModal');
        if (modal) {
            modal.style.display = 'none';
        }
    }

    async renderUnavailableList() {
        const container = document.getElementById('unavailableList');
        if (!this.ytBackup || !container) return; // Should allow re-rendering if container exists

        try {
            // Robust path handling
            let musicDir = this.musicDirectory || '';
            // Normalize backslashes to forward slashes for consistent splitting
            musicDir = musicDir.replace(/\\/g, '/');

            const parentDir = musicDir.split('/').slice(0, -1).join('/');
            const thumbDir = `${parentDir}/Thumbnails`;

            console.log(`[App] Rendering unavailable. Music: ${musicDir}, Thumb: ${thumbDir}`);
            await this.ytBackup.renderUnavailableVideos(container, musicDir, thumbDir);
        } catch (e) {
            console.error('[App] Error rendering unavailable list:', e);
            container.innerHTML = `<div class="error">${t(`Error loading list: ${e.message}`)}</div>`;
        }
    }

    async ignoreSelectedUnavailable() {
        if (!this.ytBackup) return;

        const checkboxes = document.querySelectorAll('#unavailableList input[type="checkbox"]:checked');

        if (checkboxes.length === 0) {
            window.appDialogs.alert('Please select videos to ignore.');
            return;
        }

        const videoIds = Array.from(checkboxes).map(cb => cb.dataset.videoId);
        await this.ytBackup.ignoreVideos(videoIds);

        this.renderUnavailableList();
    }

    async retrySelectedUnavailable() {
        if (!this.ytBackup || this.backupDownloadRunning) return;

        const checkboxes = document.querySelectorAll('#unavailableList input[type="checkbox"]:checked');

        if (checkboxes.length === 0) {
            window.appDialogs.alert('Please select videos to retry.');
            return;
        }

        const videoIds = Array.from(checkboxes).map(cb => cb.dataset.videoId);

        // Setup progress bar callback
        const successBar = document.getElementById('backupProgressBarSuccess');
        const failedBar = document.getElementById('backupProgressBarFailed');
        const countsEl = document.getElementById('backupProgressCounts');

        this.ytBackup.onProgressBar = (success, failed, total, songName) => {
            const successPct = total > 0 ? (success / total) * 100 : 0;
            const failedPct = total > 0 ? (failed / total) * 100 : 0;
            if (successBar) successBar.style.width = `${successPct}%`;
            if (failedBar) {
                failedBar.style.left = `${successPct}%`;
                failedBar.style.width = `${failedPct}%`;
            }
            if (countsEl) {
                const songPart = songName ? ` | <span style="color: #888; font-weight: normal;">${songName}</span>` : '';
                countsEl.innerHTML = `${success + failed}/<b>${total}</b> | <span style="color: #4CAF50;">${t('Success')}: ${success}</span> | <span style="color: #f44336;">${t('Failed')}: ${failed}</span>${songPart}`;
            }
        };

        this.ytBackup.onProgress = (progress) => {
            const nameEl = document.getElementById('backupItemName');
            if (nameEl) {
                const text = typeof progress === 'string' ? progress : (progress.raw || "");
                nameEl.textContent = text.startsWith('Downloading:') ? text.replace('Downloading:', '').trim() : text;
            }
        };

        // Switch to Backup UI to show progress?
        // Actually, just start and when done refresh this list
        this.closeUnavailableModal();
        await this.runBackupDownload(this.ytBackup, videoIds, true);
        this.openUnavailableModal();
    }

    // ===== Manually Deleted Files Management =====

    async openDeletedModal() {
        if (!this.musicDirectory) {
            window.appDialogs.alert('Please select a Music Directory first.');
            return;
        }
        let audioDir, thumbnailDir;
        if (this.musicDirectory.toLowerCase().endsWith('/audio')) {
            audioDir = this.musicDirectory;
            const base = this.musicDirectory.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
            thumbnailDir = base + '/Thumbnails';
        } else {
            const base = this.musicDirectory.replace(/\\/g, '/').split('/').slice(0, -1).join('/');
            audioDir = base + '/Audio';
            thumbnailDir = base + '/Thumbnails';
        }

        console.log('[App] Scanning for deletions in:', audioDir);
        try {
            await this.ytBackup.detectManuallyDeletedFiles(audioDir, thumbnailDir);
        } catch (e) {
            console.error('Error scanning for deletions:', e);
        }

        const modal = document.getElementById('manuallyDeletedModal');
        if (modal) {
            modal.style.display = 'block';
            this.renderDeletedList();
        }
    }

    closeDeletedModal() {
        const modal = document.getElementById('manuallyDeletedModal');
        if (modal) {
            modal.style.display = 'none';
        }
    }

    async renderDeletedList() {
        if (!this.ytBackup) return;
        const container = document.getElementById('deletedList');

        let audioDir, thumbnailDir;
        if (this.musicDirectory.toLowerCase().endsWith('/audio')) {
            audioDir = this.musicDirectory;
            thumbnailDir = this.musicDirectory.split('/').slice(0, -1).join('/') + '/Thumbnails';
        } else {
            const outputFolder = this.musicDirectory.split('/').slice(0, -1).join('/');
            audioDir = outputFolder + '/Audio';
            thumbnailDir = outputFolder + '/Thumbnails';
        }

        await this.ytBackup.renderDeletedVideos(container, audioDir, thumbnailDir);
    }

    async restoreSelectedDeleted() {
        if (!this.ytBackup || this.backupDownloadRunning) return;

        const checkboxes = document.querySelectorAll('#deletedList input[type="checkbox"]:checked');

        if (checkboxes.length === 0) {
            window.appDialogs.alert('Please select files to restore.');
            return;
        }

        const videoIds = Array.from(checkboxes).map(cb => cb.dataset.videoId);

        this.closeDeletedModal();

        // Setup progress
        const nameEl = document.getElementById('backupItemName');
        this.ytBackup.onProgress = (progress) => {
            if (nameEl) {
                const text = typeof progress === 'string' ? progress : (progress.raw || "");
                nameEl.textContent = text.startsWith('Downloading:') ? text.replace('Downloading:', '').trim() : text;
            }
        };

        // Setup progress bar callback
        const successBar = document.getElementById('backupProgressBarSuccess');
        const failedBar = document.getElementById('backupProgressBarFailed');
        const countsEl = document.getElementById('backupProgressCounts');

        this.ytBackup.onProgressBar = (success, failed, total, songName) => {
            const successPct = total > 0 ? (success / total) * 100 : 0;
            const failedPct = total > 0 ? (failed / total) * 100 : 0;
            if (successBar) successBar.style.width = `${successPct}%`;
            if (failedBar) {
                failedBar.style.left = `${successPct}%`;
                failedBar.style.width = `${failedPct}%`;
            }
            if (countsEl) {
                const songPart = songName ? ` | <span style="color: #888; font-weight: normal;">${songName}</span>` : '';
                countsEl.innerHTML = `${success + failed}/<b>${total}</b> | <span style="color: #4CAF50;">${t('Success')}: ${success}</span> | <span style="color: #f44336;">${t('Failed')}: ${failed}</span>${songPart}`;
            }
        };

        await this.runBackupDownload(this.ytBackup, videoIds, true);
    }
}

// Initialize the application when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    new MP3CategoryPlayer();
});
