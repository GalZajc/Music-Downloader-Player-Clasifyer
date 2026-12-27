# Music Downloader + Player + Clasifyer

Windows-focused Electron app for:

- playing and classifying a local music library
- importing/exporting song classification CSV files
- generating filtered random permutations of songs
- downloading YouTube audio as MP3
- rebuilding playlist metadata from Google Takeout / YouTube exports
- managing unavailable songs and manually deleted downloads

This repository is intentionally cleaned for public sharing. Personal data such as cookies, local config, saved classifications, generated backup data, and personal playlist selections are excluded.

## Main Features

### 1. Local Music Player

- Prev / Play / Next controls
- timeline scrubbing
- optional `Auto Next`
- optional audio `Normalize`
- optional `Mono`
- quick open in system player
- quick open on YouTube for tracks that include a YouTube video ID in the filename

### 2. Song Classification

- configurable classification columns from [`classification_config.json`](./classification_config.json)
- current default columns:
  - `Category`
  - `Tier`
  - `Happyness`
  - `Version`
- import existing classification CSV
- export current classification CSV
- keyboard shortcut: `Enter` confirms the current song classification

### 3. Permutation Builder

- create a new song permutation from selected classification values
- optional playlist filter
- optional explicit song filter
- optional duration range filter
- import/export permutation filter configs

### 4. Search Window (`Ctrl+F`)

- opens a separate window with the same search as the song filter of the permutation builder (`_` matches any character)
- the table shows the thumbnail, name, classification columns, duration, playlists, maximum volume and whether the song really is stereo
- classification cells open a dropdown; its last field takes a custom value
- further right are researched values (artist, original artist, dates, album ...); they can be edited too and stay empty where nothing is known
- they come from the `Song Stats` project next to the music backup folder; a copy is kept in this app's own `Song Stats` folder and is used on computers without that project
- facts such as duration, playlists, volume, channel and publication date are read-only
- click a thumbnail to play or pause; `Space`, `←` / `→` and the timeline control the same player as in the main window
- the pencil on a thumbnail replaces it with a pasted, dropped or chosen image; the old one stays next to it as `... (backup).png`
- `Save`, `Enter` or `Ctrl+S` stores the changes: classifications go to the current classification CSV and to the `Song Stats` tables, researched values to `song_classifications_enriched.csv` and `album_match_audit.csv`; the latter are also kept in `manual_edits.json`, which wins when the table is loaded. Edits made on another computer reach the project the next time the window opens next to it
- `Shift` + mouse wheel scrolls sideways, a click on a column header sorts

### 5. YouTube Downloader / Backup Tools

- download audio from YouTube and convert to MP3
- thumbnail download support
- Google Takeout playlist loading
- “Update Playlists Data” mode for metadata refresh without downloading audio
- unavailable video manager
- manually deleted songs manager
- cookie assistant for age-restricted videos
- startup `yt-dlp` update check

## How It Works

### Local Library Mode

1. Choose your music directory.
2. Optionally import an existing `song_classifications.csv`.
3. Optionally import a saved permutation config.
4. Start the app and classify songs one by one.
5. Export classifications whenever you want a snapshot.

The app analyzes song duration and peak volume on first run for new tracks and stores that in local config so later launches are faster.

### YouTube / Takeout Mode

1. Open `Download Music`.
2. Choose your Google Takeout playlists directory.
3. Load playlists.
4. Select playlists to process.
5. Choose:
   - `Start Download` to fetch audio + thumbnails
   - `Update Playlists Data` to refresh playlist metadata only
6. Use `Unavailable Songs` and `Songs I Deleted` managers when needed.

If a video is age-restricted, the app can use a `cookies.txt` file exported from a browser session that is logged into YouTube.

**Playlist coverage:** Open **Download Music → Update Playlists Data**. Before making any YouTube request, the app offers Google sign-in or **Public only** if you are signed out. Public-only import uses the API key and channel ID/handle. Google sign-in opens the browser immediately. After you sign in, you choose how to import your public, unlisted and private playlists. The app only asks for read access. On Windows, the app remembers the read-only sign-in across launches using encrypted storage tied to your Windows account. The short-lived access token stays in memory. Google may ask you to sign in again if access is revoked or the refresh token expires. If no Desktop OAuth client is preconfigured, select your Desktop app JSON when prompted. A Takeout export still works offline. This imports playlist metadata; it does not make private videos downloadable. See [Google's playlist listing reference](https://developers.google.com/youtube/data/reference/rest/v3/playlists/list).

Use **Add** or **Overwrite** to keep local playlists absent from the source. **Replace** changes the active set to the imported playlists and keeps a copy of the previous set; the import status shows the backup location.

New download failures are tried up to three more times in the same run unless they need a different sign-in. After audio arrives, the existing peak-volume and duration scan runs without restarting the app. New tracks are immediately eligible for permutations that include unclassified tracks.

## Installation

### Option A: Automatic setup

Run:

```bat
setup_and_run.bat
```

This script is designed to install or verify:

- Node.js
- Python
- FFmpeg
- `yt-dlp`
- npm dependencies

### Option B: Manual setup

Requirements:

- Windows
- Node.js
- Python 3
- FFmpeg in PATH
- `yt-dlp` available through Python

Install:

```bat
npm install
python -m pip install -U yt-dlp
```

Run:

```bat
npm start
```

Or:

```bat
run.bat
```

## File / Folder Overview

Core app files:

- [`main.js`](./main.js): Electron main process, FFmpeg/yt-dlp integration, IPC
- [`preload.js`](./preload.js): safe renderer bridge
- [`app.js`](./app.js): main renderer logic for player, classification, filtering, UI state
- [`searchWindow.js`](./searchWindow.js), [`search.html`](./search.html), [`search.js`](./search.js), [`search.css`](./search.css): search window
- [`songTable.js`](./songTable.js): data of the search table and saving to `Song Stats`
- [`thumbnails.js`](./thumbnails.js): finding and replacing thumbnails
- [`audioChannels.js`](./audioChannels.js): stereo/mono measurement
- [`ytBackup.js`](./ytBackup.js): YouTube backup / restore / unavailable handling logic
- [`index.html`](./index.html): UI
- [`styles.css`](./styles.css): styling

Utility / setup files:

- [`run.bat`](./run.bat)
- [`setup_and_run.bat`](./setup_and_run.bat)
- [`migrate_config.js`](./migrate_config.js)
- [`fix_happyness_zero_spacing.js`](./fix_happyness_zero_spacing.js)
- [`prepare_app_icon.py`](./prepare_app_icon.py)

Assets:

- [`App Icon.ico`](./App%20Icon.ico)
- [`placeholder.png`](./placeholder.png)

## Public Repo Safety

This public repo excludes:

- `cookies.txt`
- `Config.json`
- `audio_channels.json`
- `Song Stats/`
- `ffmpeg_path.txt`
- `node_modules`
- `Previous Versions`
- personal saved permutation configs
- personal playlist save folders
- actual `Song Classifications` CSV files
- generated `YouTube_Backup_Data` contents

Empty placeholder folders are kept so the expected structure remains visible.

## Notes

- The app is currently optimized for Windows workflows.
- Some local runtime files are intentionally not versioned.
- If icon caching on Windows shows an old icon, restarting the app or recreating the shortcut usually fixes it.
