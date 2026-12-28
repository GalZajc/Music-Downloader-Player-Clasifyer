const { app, BrowserWindow, ipcMain, dialog, shell, Menu, safeStorage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { replacePlaylistFiles } = require('./playlistTransaction');
const { attachSearch } = require('./searchWindow');
const { attachWindowModes, setTitleBarColors, onScreen, TITLE_BAR } = require('./windowModes');
const { VideoDetails } = require('./videoDetails');
const { collectFacts, buildRequest } = require('./songFacts');
const { listSortings, saveSorting } = require('./sortingFiles');
const { askAI, signIn, cancel: cancelAI } = require('./aiPrograms');
const { pathToFileURL } = require('url');
const { execFile, execSync, spawn } = require('child_process');
const executeMediaTool = require('util').promisify(execFile);

let mainWindow;

const YT_DLP_BROWSER_PROFILES = ['brave', 'brave:Profile 3', 'brave:Profile 4', 'brave:Default', 'edge'];

function getLocalCookiesFile() {
  const localCookies = [
    path.join(__dirname, 'Cookies', 'cookies.txt'),
    path.join(__dirname, 'cookies.txt'),
    path.join(process.cwd(), 'cookies.txt')
  ];

  for (const candidate of localCookies) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

function isCookieRelatedYtDlpError(errText) {
  const raw = (errText || '').toLowerCase();
  return raw.includes('confirm your age') ||
    raw.includes('age-restricted') ||
    raw.includes('sign in to confirm your age') ||
    raw.includes('sign in to youtube') ||
    raw.includes('login required') ||
    raw.includes("confirm you're not a bot") ||
    raw.includes('cookie') ||
    raw.includes('decrypt');
}

function getYtDlpCredentialAttempts() {
  const attempts = [{ type: 'none', label: 'without cookies', args: [] }];
  const cookiesFilePath = getLocalCookiesFile();

  if (cookiesFilePath) {
    attempts.push({ type: 'file', label: cookiesFilePath, args: ['--cookies', cookiesFilePath] });
  }

  for (const profile of YT_DLP_BROWSER_PROFILES) {
    attempts.push({ type: 'browser', label: profile, args: ['--cookies-from-browser', profile] });
  }

  return attempts;
}

function getYtDlpSharedArgs() {
  return ['--js-runtimes', 'node', '--remote-components', 'ejs:github', '--no-check-certificate', '--no-update'];
}

function formatYtDlpError(result) {
  return (result.stderr || result.stdout || result.error || `Exit code ${result.code}`).trim();
}

function runPythonYtDlp(args) {
  return new Promise((resolve) => {
    const proc = spawn('python', ['-m', 'yt_dlp', ...args], { shell: false, env: process.env });
    let stdout = '';
    let stderr = '';

    proc.stdout.on('data', (data) => stdout += data.toString());
    proc.stderr.on('data', (data) => stderr += data.toString());

    proc.on('close', (code) => {
      resolve({
        success: code === 0,
        code,
        stdout,
        stderr,
        error: code === 0 ? '' : formatYtDlpError({ code, stdout, stderr, error: '' })
      });
    });

    proc.on('error', (err) => {
      resolve({
        success: false,
        code: null,
        stdout,
        stderr,
        error: err.message
      });
    });
  });
}

function updateYtDlpOnStartup() {
  console.log('[Startup] Checking for yt-dlp updates...');

  const args = ['-m', 'pip', 'install', '--upgrade', '--disable-pip-version-check', 'yt-dlp'];
  const proc = spawn('python', args, { shell: false, env: process.env });
  let stdout = '';
  let stderr = '';

  proc.stdout.on('data', (data) => stdout += data.toString());
  proc.stderr.on('data', (data) => stderr += data.toString());

  proc.on('close', (code) => {
    const combinedOutput = `${stdout}\n${stderr}`;

    if (code !== 0) {
      console.warn(`[Startup] yt-dlp update check failed with code ${code}.`);
      if (combinedOutput.trim()) {
        console.warn(combinedOutput.trim());
      }
      return;
    }

    if (combinedOutput.includes('Successfully installed yt-dlp')) {
      console.log('[Startup] yt-dlp was updated successfully.');
    } else if (combinedOutput.includes('Requirement already satisfied: yt-dlp')) {
      console.log('[Startup] yt-dlp is already up to date.');
    } else {
      console.log('[Startup] yt-dlp update check finished.');
      if (combinedOutput.trim()) {
        console.log(combinedOutput.trim());
      }
    }
  });

  proc.on('error', (err) => {
    console.warn('[Startup] Could not start yt-dlp update check:', err.message);
  });
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, 'app-icon.ico'),
    path.join(__dirname, 'App Icon.ico'),
    path.join(__dirname, 'app-icon.png'),
    path.join(__dirname, 'App Icon.png')
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

const SHOW_WINDOW_AFTER_MS = 3000; // even if the page does not answer
let fittedWindow = null;

function createWindow() {
  const appIconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    titleBarStyle: 'hidden', // the page draws the bar, the system its own three buttons on it
    titleBarOverlay: TITLE_BAR,
    show: false, // shown when the page has told how wide its columns are
    icon: appIconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  attachSearch(mainWindow, { icon: appIconPath });
  attachWindowModes(mainWindow);
  mainWindow.loadFile('index.html');
  // mainWindow.webContents.openDevTools();
  const window = mainWindow;
  setTimeout(() => { if (!window.isDestroyed() && !window.isVisible()) window.show(); }, SHOW_WINDOW_AFTER_MS);
}

ipcMain.handle('fit-window-width', (event, width) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const area = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
  const frame = mainWindow.getSize()[0] - mainWindow.getContentSize()[0];
  mainWindow.setContentSize(Math.min(Math.ceil(width), area.width - frame), mainWindow.getContentSize()[1]);
  if (mainWindow === fittedWindow) return mainWindow.setBounds(onScreen(mainWindow.getBounds()));
  fittedWindow = mainWindow; // it has just opened
  mainWindow.center();
  mainWindow.show();
});

/** Moves only the lower edge, unless the window would leave the screen. */
ipcMain.handle('fit-window-height', (event, height) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  const area = screen.getDisplayMatching(mainWindow.getBounds()).workArea;
  const frame = mainWindow.getSize()[1] - mainWindow.getContentSize()[1];
  mainWindow.setContentSize(mainWindow.getContentSize()[0], Math.min(Math.ceil(height), area.height - frame));
  mainWindow.setBounds(onScreen(mainWindow.getBounds()));
});

ipcMain.on('title-bar-colors', (event, colors) => {
  if (mainWindow && event.sender === mainWindow.webContents) setTitleBarColors(colors);
});

app.whenReady().then(() => {
  updateYtDlpOnStartup();
  Menu.setApplicationMenu(null); // Remove default menu bar
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

// IPC Handlers
ipcMain.handle('select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory']
  });
  if (result.canceled) {
    return null;
  } else {
    return result.filePaths[0];
  }
});

ipcMain.handle('select-file', async (event, filters) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: filters || [
      { name: 'All Files', extensions: ['*'] }
    ]
  });
  if (!result.canceled && result.filePaths.length > 0) {
    return result.filePaths[0];
  }
  return null;
});

ipcMain.handle('read-dir', async (event, dirPath) => {
  try {
    const files = fs.readdirSync(dirPath);
    return files;
  } catch (err) {
    console.error(err);
    return [];
  }
});

ipcMain.handle('save-config', async (event, config) => {
  const configPath = path.join(__dirname, 'Config.json');
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
  return true;
});

ipcMain.handle('load-config', async () => {
  const configPath = path.join(__dirname, 'Config.json');
  if (fs.existsSync(configPath)) {
    const data = fs.readFileSync(configPath, 'utf8');
    return JSON.parse(data);
  }
  return null;
});

ipcMain.handle('save-csv', async (event, { filePath, content }) => {
  try {
    fs.writeFileSync(filePath, content, 'utf8');
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
});

ipcMain.handle('read-file', async (event, filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
    return null;
  } catch (err) {
    console.error(err);
    return null;
  }
});

ipcMain.handle('read-playlist-data', async () => {
  try {
    const dataPath = path.join(__dirname, 'YouTube_Backup_Data', 'playlist_data.json');
    if (fs.existsSync(dataPath)) {
      return JSON.parse(fs.readFileSync(dataPath, 'utf8'));
    }
    return null;
  } catch (err) {
    console.error('Error reading playlist data:', err);
    return null;
  }
});

ipcMain.handle('get-file-url', (event, filePath) => {
  try {
    return pathToFileURL(filePath).href;
  } catch (e) {
    return `file://${filePath.replace(/\\/g, '/')}`;
  }
});

ipcMain.handle('open-path', async (event, filePath) => {
  shell.openPath(filePath);
  return true;
});

ipcMain.handle('open-external', async (event, url) => {
  shell.openExternal(url);
  return true;
});

ipcMain.handle('show-save-dialog', async (event, options) => {
  const result = await dialog.showSaveDialog(mainWindow, options);
  return result;
});

ipcMain.handle('resolve-lnk', async (event, lnkPath) => {
  try {
    const escapedPath = lnkPath.replace(/'/g, "''");
    const command = `powershell -command "$sh = New-Object -ComObject WScript.Shell; $sh.CreateShortcut('${escapedPath}').TargetPath"`;
    const target = execSync(command, { encoding: 'utf8' }).trim();
    return target;
  } catch (err) {
    console.error('Error resolving .lnk:', err);
    return null;
  }
});

ipcMain.handle('get-duration', async (event, filePath) => {
  try {
    const { stdout } = await executeMediaTool('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', '-i', filePath
    ], { windowsHide: true });
    const duration = Number.parseFloat(stdout.trim());
    return Number.isFinite(duration) ? duration : null;
  } catch (err) {
    console.error('Error getting duration:', err);
    return null;
  }
});

ipcMain.handle('get-audio-peak', async (event, filePath) => {
  try {
    const { stderr } = await executeMediaTool('ffmpeg', [
      '-hide_banner', '-nostdin', '-nostats', '-i', filePath,
      '-af', 'volumedetect', '-vn', '-sn', '-dn', '-f', 'null', '-'
    ], { windowsHide: true });
    const match = stderr.match(/max_volume:\s*([-\d.]+)\s*dB/i);
    if (match) return Math.pow(10, Number.parseFloat(match[1]) / 20);
    return 1.0; // Default to no-op if no meaningful peak is available
  } catch (err) {
    console.error('Error getting audio peak:', err);
    return 1.0;
  }
});

ipcMain.handle('read-playlists', async (event, playlistDirPath) => {
  try {
    const playlists = [];
    const items = fs.readdirSync(playlistDirPath, { withFileTypes: true });

    // 1. Scan subdirectories as playlists (legacy behavior)
    for (const item of items) {
      if (item.isDirectory()) {
        const folderPath = path.join(playlistDirPath, item.name);
        const files = fs.readdirSync(folderPath).filter(f => f.toLowerCase().endsWith('.url') || f.toLowerCase().endsWith('.lnk'));
        if (files.length > 0) {
          playlists.push({
            name: item.name,
            count: files.length,
            files: files.map(f => path.join(folderPath, f))
          });
        }
      }
    }

    // 2. Scan files in the root Playlists folder (e.g. if they are directly there)
    const rootFiles = items.filter(item => !item.isDirectory() && (item.name.toLowerCase().endsWith('.url') || item.name.toLowerCase().endsWith('.lnk')));
    if (rootFiles.length > 0) {
      playlists.push({
        name: 'Root Playlists',
        count: rootFiles.length,
        files: rootFiles.map(f => path.join(playlistDirPath, f.name))
      });
    }

    return playlists;
  } catch (err) {
    console.error('Error reading playlists:', err);
    return [];
  }
});

// ============================================================
// YouTube Backup IPC Handlers
// ============================================================

ipcMain.handle('replace-playlist-files', (_event, files) => {
  try {
    const dir = path.join(app.getAppPath(), 'seznami predvajanja');
    return { success: true, ...replacePlaylistFiles(dir, files) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('write-file', async (event, { filePath, content }) => {
  try {
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(filePath, content, 'utf8');
    return true;
  } catch (err) {
    console.error('Error writing file:', err);
    return false;
  }
});

ipcMain.handle('read-dir-recursive', async (event, dirPath) => {
  try {
    const results = [];
    if (!fs.existsSync(dirPath)) return results;

    const walk = (dir) => {
      const items = fs.readdirSync(dir, { withFileTypes: true });
      for (const item of items) {
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
          walk(fullPath);
        } else {
          results.push(fullPath);
        }
      }
    };
    walk(dirPath);
    return results;
  } catch (err) {
    console.error('Error reading directory recursively:', err);
    return [];
  }
});

ipcMain.handle('delete-file', async (event, filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  } catch (err) {
    console.error('Error deleting file:', err);
    return false;
  }
});

ipcMain.handle('spawn-yt-dlp', async (event, { videoId, outputPath, baseFilename }) => {
  return new Promise(async (resolve) => {
    const outputTemplate = path.join(outputPath, `${baseFilename}.%(ext)s`);
    let lastError = '';
    const attemptErrors = [];
    const attempts = getYtDlpCredentialAttempts();

    for (const attempt of attempts) {
      const args = [
        '-f', 'bestaudio',
        '-o', outputTemplate,
        '--no-playlist',
        '--quiet',
        ...getYtDlpSharedArgs()
      ];

      const result = await runPythonYtDlp([...args, ...attempt.args, '--', videoId]);

      if (result.success) {
        return resolve({ success: true, output: result.stdout });
      }

      lastError = formatYtDlpError(result);
      attemptErrors.push(`[${attempt.type}] ${attempt.label}: ${lastError}`);
      console.warn(`[yt-dlp] Attempt ${attempt.label} (${attempt.type}) failed${result.code !== null ? ` with code ${result.code}` : ''}.`);

      // If the plain no-cookie attempt fails for a non-auth reason, stop immediately.
      if (attempt.type === 'none' && !isCookieRelatedYtDlpError(lastError)) {
        break;
      }

      console.log(`[Main] Retrying yt-dlp with next credential source after: ${attempt.label}`);
    }

    resolve({ success: false, error: attemptErrors.join('\n\n') || lastError });
  });
});

ipcMain.handle('download-thumbnail', async (event, { videoId, outputPath, baseFilename }) => {
  const https = require('https');
  const { pipeline } = require('stream/promises');
  const urls = [
    `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
    `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
  ];
  const filePath = path.join(outputPath, `${baseFilename}.png`);
  const partPath = `${filePath}.${require('crypto').randomUUID()}.part`;
  let failure;

  try {
    await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
  } catch (err) {
    return { success: false, error: err.message };
  }
  for (const url of urls) {
    try {
      const response = await new Promise((resolve, reject) => {
        const request = https.get(url, resolve);
        request.on('error', reject);
        request.setTimeout(15000, () => request.destroy(new Error('Thumbnail request timed out')));
      });
      if (response.statusCode !== 200) {
        response.destroy();
        throw new Error(`HTTP ${response.statusCode}`);
      }
      await pipeline(response, fs.createWriteStream(partPath, { flags: 'wx' }));
      await fs.promises.rename(partPath, filePath);
      return { success: true, path: filePath };
    } catch (err) {
      failure = err;
      await fs.promises.rm(partPath, { force: true }).catch(() => {});
    }
  }
  return { success: false, error: failure.message };
});

const videoDetails = new VideoDetails(__dirname);

async function fetchVideoInfo(videoId) {
  const commonArgs = [...getYtDlpSharedArgs(), '--dump-single-json', '--no-download', '--no-playlist'];

  try {
    const attempts = getYtDlpCredentialAttempts();
    let lastError = '';
    const attemptErrors = [];

    for (const attempt of attempts) {
      const result = await runPythonYtDlp([...commonArgs, ...attempt.args, '--', videoId]);

      if (result.success) {
        const info = JSON.parse(result.stdout);
        let details = null;
        try {
          details = videoDetails.remember(videoId, info);
        } catch (err) {
          console.warn('[Video details] Not saved:', err.message); // a download must not fail because of this
        }
        return { success: true, title: info.title || `Video_${videoId}`, details };
      }

      lastError = formatYtDlpError(result);
      attemptErrors.push(`[${attempt.type}] ${attempt.label}: ${lastError}`);

      if (attempt.type === 'none' && !isCookieRelatedYtDlpError(lastError)) {
        break;
      }
    }

    return { success: false, error: attemptErrors.join('\n\n') || lastError };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

ipcMain.handle('get-video-info', (event, videoId) => fetchVideoInfo(videoId));

// Channel and upload date; with lookUp, an unknown video is looked up on YouTube.
ipcMain.handle('get-video-details', async (event, { videoId, musicDirectory, lookUp }) =>
  videoDetails.known(videoId, musicDirectory) ?? (lookUp ? (await fetchVideoInfo(videoId)).details ?? null : null));

// New handler for uploading cookies.txt
ipcMain.handle('upload-cookies-txt', async (event) => {
  try {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Select Exported cookies.txt',
      filters: [{ name: 'Text Files', extensions: ['txt'] }],
      properties: ['openFile']
    });

    if (canceled || filePaths.length === 0) return { success: false, error: 'Canceled' };

    const sourcePath = filePaths[0];
    const destPath = path.join(__dirname, 'cookies.txt');

    // Copy the file to the app directory as cookies.txt
    fs.copyFileSync(sourcePath, destPath);
    console.log(`[upload-cookies-txt] Saved cookies to ${destPath}`);

    return { success: true, path: destPath };
  } catch (error) {
    console.error(`[upload-cookies-txt] Error:`, error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('file-exists', async (event, filePath) => {
  return fs.existsSync(filePath);
});

ipcMain.handle('get-app-path', () => {
  return app.getAppPath();
});


// ============================================================
// Portable-app helpers (everything lives inside the project folder)
// ============================================================

function samePath(a, b) {
  return path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
}

function isInsideDir(filePath, dir) {
  const rel = path.relative(path.resolve(dir).toLowerCase(), path.resolve(filePath).toLowerCase());
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Returns a path in `dir` for `fileName` that does not clobber an existing different file.
function uniqueDestPath(dir, fileName) {
  const ext = path.extname(fileName);
  const base = path.basename(fileName, ext);
  let candidate = path.join(dir, fileName);
  let n = 2;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base} (${n})${ext}`);
    n++;
  }
  return candidate;
}

// Copies `src` into `dir` unless it is already inside it. Never overwrites existing files.
function copyIntoDir(src, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (isInsideDir(src, dir)) return { path: src, copied: false };
  const dest = uniqueDestPath(dir, path.basename(src));
  fs.copyFileSync(src, dest);
  return { path: dest, copied: true };
}

ipcMain.handle('ensure-dir', async (event, dirPath) => {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    return true;
  } catch (err) {
    console.error('ensure-dir failed:', err);
    return false;
  }
});

ipcMain.handle('remove-dir', async (event, dirPath) => {
  try {
    fs.rmSync(dirPath, { recursive: true, force: true });
    return true;
  } catch (err) {
    console.error('remove-dir failed:', err);
    return false;
  }
});

ipcMain.handle('list-subdirs', async (event, dirPath) => {
  try {
    return fs.readdirSync(dirPath, { withFileTypes: true })
      .filter(d => d.isDirectory())
      .map(d => d.name);
  } catch (err) {
    return [];
  }
});

ipcMain.handle('copy-file', async (event, { src, dest, overwrite }) => {
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!overwrite && fs.existsSync(dest)) return false;
    if (samePath(src, dest)) return true;
    fs.copyFileSync(src, dest);
    return true;
  } catch (err) {
    console.error('copy-file failed:', err);
    return false;
  }
});

ipcMain.handle('copy-into-dir', async (event, { src, dir }) => {
  try {
    return copyIntoDir(src, dir);
  } catch (err) {
    console.error('copy-into-dir failed:', err);
    return { path: src, copied: false, error: err.message };
  }
});

// Open-file dialog that always starts in `defaultDir`. Unless `copy` is false, a file picked from
// anywhere else is copied into `defaultDir` automatically so the app stays portable.
ipcMain.handle('select-file-in-dir', async (event, { defaultDir, filters, title, copy = true }) => {
  fs.mkdirSync(defaultDir, { recursive: true });
  const result = await dialog.showOpenDialog(mainWindow, {
    title,
    defaultPath: path.normalize(defaultDir),
    properties: ['openFile'],
    filters: filters || [{ name: 'All Files', extensions: ['*'] }]
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  if (!copy) {
    const [file] = result.filePaths;
    return { path: file, outside: !isInsideDir(file, defaultDir) };
  }
  try {
    const res = copyIntoDir(result.filePaths[0], defaultDir);
    return { path: res.path, original: result.filePaths[0], copied: res.copied };
  } catch (err) {
    console.error('select-file-in-dir copy failed:', err);
    return { path: result.filePaths[0], original: result.filePaths[0], copied: false, error: err.message };
  }
});

// ============================================================
// Saved permutations and smart permutations
// ============================================================

const MAX_PERMUTATION_FILE_BYTES = 5 * 1024 * 1024;
const isListOfTexts = value => Array.isArray(value) && value.every(item => typeof item === 'string');

/** Old files hold only the criteria: { column: [values] }. */
function isPermutationConfig(data) {
  const criteria = data?.criteria ?? data;
  if (!criteria || typeof criteria !== 'object' || Array.isArray(criteria)) return false;
  const lists = Object.values(criteria);
  return lists.length > 0 && lists.every(isListOfTexts);
}

/** Permutation files that lie directly in `dir`, sorted by name. */
ipcMain.handle('list-permutation-configs', async (event, dir) => {
  const found = [];
  for (const entry of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !/\.json$/i.test(entry.name)) continue;
    const file = path.join(dir, entry.name);
    try {
      if ((await fs.promises.stat(file)).size > MAX_PERMUTATION_FILE_BYTES) continue;
      if (isPermutationConfig(JSON.parse(await fs.promises.readFile(file, 'utf8')))) found.push({ name: entry.name, path: file });
    } catch { /* another kind of file */ }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
});

ipcMain.handle('list-sortings', () => listSortings(__dirname));
ipcMain.handle('save-sorting', (event, sorting) => {
  try {
    return { path: saveSorting(__dirname, sorting) };
  } catch (error) {
    return { error: error.message };
  }
});

/** Only for files the user made in the permutation window: permutations and general sortings. */
ipcMain.handle('trash-config', async (event, file) => {
  try {
    if (!/\.json$/i.test(file) || !isInsideDir(file, path.join(__dirname, 'Saved Permutation Configs'))) throw new Error('This file does not belong to the program.');
    await shell.trashItem(path.resolve(file));
    return {};
  } catch (error) {
    return { error: error.message };
  }
});

/** All songs as a script gets them; as text, which crosses to the page much faster. */
ipcMain.handle('smart-songs', (event, library) => JSON.stringify(collectFacts(JSON.parse(library), __dirname).songs));
ipcMain.handle('smart-request', (event, { library, ...request }) =>
  buildRequest(collectFacts(JSON.parse(library), __dirname), request, __dirname));
ipcMain.handle('ai-ask', (event, { program, request }) => askAI(program, request));
ipcMain.handle('ai-sign-in', (event, program) => signIn(program));
ipcMain.on('ai-cancel', cancelAI);

// ============================================================
// YouTube Data API (API key only => public playlists of a channel)
// ============================================================

async function ytApiGet(endpoint, params, apiKey) {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  url.searchParams.set('key', apiKey);

  let res;
  try {
    res = await fetch(url);
  } catch (err) {
    throw new Error(`Network error: ${err.message}`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const apiErr = data && data.error;
    const reason = apiErr && apiErr.errors && apiErr.errors[0] && apiErr.errors[0].reason;
    let msg = (apiErr && apiErr.message) || `HTTP ${res.status}`;
    if (reason === 'quotaExceeded') msg = 'YouTube API daily quota exceeded. Try again tomorrow.';
    else if (reason === 'keyInvalid' || /API key not valid/i.test(msg)) msg = 'The API key is not valid.';
    const e = new Error(msg);
    e.reason = reason;
    e.status = res.status;
    throw e;
  }
  return data;
}

function extractChannelToken(input) {
  let s = String(input || '').trim();
  if (!s) return { raw: '', id: null, handle: null, plain: null };

  // Check for explicit UC... channel ID (24 chars)
  const idMatch = s.match(/\b(UC[\w-]{22})\b/);
  if (idMatch && (/^UC[\w-]{22}$/.test(s) || /\/channel\//i.test(s))) {
    return { raw: s, id: idMatch[1], handle: null, plain: idMatch[1] };
  }

  // Strip protocol & domain if a youtube.com URL was provided
  const urlMatch = s.match(/(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(.+)/i);
  if (urlMatch) {
    let pathPart = urlMatch[1].split(/[?#]/)[0].replace(/^\/+|\/+$/g, '');
    // Remove leading prefix segments like c/, user/, channel/
    pathPart = pathPart.replace(/^(?:c|user|channel)\//i, '');
    // Take first segment (in case /playlists, /videos, /featured etc. is appended)
    s = pathPart.split('/')[0] || s;
  }

  try { s = decodeURIComponent(s).trim(); } catch (e) { s = s.trim(); }
  const plain = s.replace(/^@+/, '').trim();
  const handle = plain ? `@${plain}` : null;
  return { raw: input, id: null, handle, plain };
}

async function resolveYtChannel(input, apiKey) {
  const parsed = extractChannelToken(input);
  if (!parsed.id && !parsed.plain) throw new Error('No YouTube channel entered.');

  if (parsed.id) {
    const data = await ytApiGet('channels', { part: 'snippet', id: parsed.id }, apiKey);
    if (data.items && data.items.length) return { id: data.items[0].id, title: data.items[0].snippet.title };
    throw new Error('Channel ID not found.');
  }

  // 1. Try YouTube handle (@name) - works for URLs, @handle, and plain handle
  if (parsed.handle) {
    const data = await ytApiGet('channels', { part: 'snippet', forHandle: parsed.handle }, apiKey);
    if (data.items && data.items.length) return { id: data.items[0].id, title: data.items[0].snippet.title };
  }

  // 2. Fallback: try legacy username
  if (parsed.plain) {
    const data = await ytApiGet('channels', { part: 'snippet', forUsername: parsed.plain }, apiKey);
    if (data.items && data.items.length) return { id: data.items[0].id, title: data.items[0].snippet.title };
  }

  // 3. Fallback: if user pasted a 24-char UC... ID without /channel/
  if (/^UC[\w-]{22}$/.test(parsed.plain)) {
    const data = await ytApiGet('channels', { part: 'snippet', id: parsed.plain }, apiKey);
    if (data.items && data.items.length) return { id: data.items[0].id, title: data.items[0].snippet.title };
  }

  throw new Error(`Could not find a YouTube channel for "${String(input).trim()}".`);
}

ipcMain.handle('yt-api-fetch-playlists', async (event, { apiKey, channel }) => {
  const send = (payload) => {
    try { event.sender.send('yt-api-progress', payload); } catch (e) { /* window closed */ }
  };

  try {
    send({ stage: 'channel', message: 'Looking up channel...' });
    const ch = await resolveYtChannel(channel, apiKey);

    // 1. All playlists of the channel
    const playlists = [];
    let pageToken;
    do {
      send({ stage: 'playlists', message: `Fetching playlist list... (${playlists.length} so far)` });
      const data = await ytApiGet('playlists', {
        part: 'snippet,contentDetails,status',
        channelId: ch.id,
        maxResults: 50,
        pageToken
      }, apiKey);
      for (const item of data.items || []) {
        playlists.push({
          id: item.id,
          title: item.snippet.title,
          description: item.snippet.description || '',
          createdAt: item.snippet.publishedAt || '',
          privacy: (item.status && item.status.privacyStatus) || 'public',
          itemCount: item.contentDetails ? item.contentDetails.itemCount : 0,
          videoIds: [],
          addedAt: []
        });
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    // 2. Videos of every playlist
    for (let i = 0; i < playlists.length; i++) {
      const pl = playlists[i];
      let token;
      do {
        send({
          stage: 'videos',
          message: `Fetching "${pl.title}"`,
          current: i,
          total: playlists.length
        });
        const data = await ytApiGet('playlistItems', {
          part: 'snippet',
          playlistId: pl.id,
          maxResults: 50,
          pageToken: token
        }, apiKey);
        for (const it of data.items || []) {
          const vid = it.snippet && it.snippet.resourceId && it.snippet.resourceId.videoId;
          if (vid) {
            pl.videoIds.push(vid);
            pl.addedAt.push(it.snippet.publishedAt || '');
          }
        }
        token = data.nextPageToken;
      } while (token);
    }

    send({ stage: 'done', message: 'Done', current: playlists.length, total: playlists.length });
    return { success: true, channelId: ch.id, channelTitle: ch.title, playlists };
  } catch (err) {
    console.error('[YT API] Error:', err);
    return { success: false, error: err.message };
  }
});

// Read-only Google sign-in for the authenticated playlist import.
const { readDesktopClient, authorizeDesktop, refreshDesktop, fetchOwnedPlaylists } = require('./youtubeOAuth');
let oauthPlaylistRun = null;
let chosenOauthClientFile = null;
let youtubeReadOnlySession = null;
let savedLoginLoaded = false;
let savedYoutubeLogin = null;

function isYtPlaylistSender(event) {
  return !!mainWindow && !mainWindow.isDestroyed()
    && event.sender === mainWindow.webContents && !event.senderFrame?.parent;
}

function activeYoutubeSession() {
  if (youtubeReadOnlySession?.expiresAt > Date.now() + 15000) return youtubeReadOnlySession;
  youtubeReadOnlySession = null;
  return null;
}

function secureYoutubeStoreAvailable() {
  return safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
}

function youtubeLoginPath() {
  return path.join(app.getPath('userData'), 'youtube-readonly-login.enc');
}

function storedYoutubeLogin() {
  if (!savedLoginLoaded) {
    savedLoginLoaded = true;
    try {
      if (!secureYoutubeStoreAvailable()) return null;
      const filename = youtubeLoginPath();
      if (fs.statSync(filename).size > 128 * 1024) return null;
      const record = JSON.parse(safeStorage.decryptString(fs.readFileSync(filename)));
      if (record.version === 1 && typeof record.clientId === 'string'
          && typeof record.clientFile === 'string' && typeof record.refreshToken === 'string'
          && record.refreshToken) savedYoutubeLogin = record;
    } catch { /* No readable grant for this Windows account. */ }
  }
  return savedYoutubeLogin;
}

function clearStoredYoutubeLogin() {
  savedLoginLoaded = true;
  savedYoutubeLogin = null;
  try { fs.rmSync(youtubeLoginPath(), { force: true }); } catch { /* Do not hide the OAuth outcome. */ }
}

function persistYoutubeLogin(record) {
  savedLoginLoaded = true;
  savedYoutubeLogin = record;
  if (!secureYoutubeStoreAvailable()) return false;
  const filename = youtubeLoginPath();
  const temp = filename + '.' + require('node:crypto').randomUUID() + '.tmp';
  try {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(record)), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, filename);
    return true;
  } catch {
    return false;
  } finally {
    try { fs.rmSync(temp, { force: true }); } catch { /* File never contains plaintext. */ }
  }
}

ipcMain.handle('yt-oauth-status', event =>
  isYtPlaylistSender(event) && !!(activeYoutubeSession() || storedYoutubeLogin()));

ipcMain.handle('yt-oauth-cancel', event => {
  if (!oauthPlaylistRun || oauthPlaylistRun.sender !== event.sender) return false;
  oauthPlaylistRun.controller.abort();
  return true;
});

ipcMain.handle('yt-oauth-import', async (event, options) => {
  if (!isYtPlaylistSender(event)) {
    return { success: false, error: 'Open the Google sign-in from the main music player window.' };
  }
  if (oauthPlaylistRun) return { success: false, error: 'A Google playlist import is already running.' };

  const controller = new AbortController();
  const sender = event.sender;
  const abortOnClose = () => controller.abort();
  sender.once('destroyed', abortOnClose);
  oauthPlaylistRun = { controller, sender };
  const send = payload => {
    if (!sender.isDestroyed() && !controller.signal.aborted) sender.send('yt-api-progress', payload);
  };
  const apiOptions = { signal: controller.signal, send };
  try {
    const chooseClientFile = options?.chooseClient === true;
    const signInOnly = options?.signInOnly === true;
    if (!signInOnly) {
      const session = activeYoutubeSession();
      if (session) {
        try {
          return await fetchOwnedPlaylists(session.accessToken, apiOptions);
        } catch (error) {
          if (error.code !== 'OAUTH_UNAUTHORIZED') throw error;
          youtubeReadOnlySession = null;
        }
      }
      const saved = storedYoutubeLogin();
      if (saved) {
        send({ stage: 'oauth-refresh', message: 'Restoring your Google sign-in...' });
        const client = await readDesktopClient(saved.clientFile);
        if (client.clientId !== saved.clientId) {
          clearStoredYoutubeLogin();
          throw new Error('The saved Google client has changed. Sign in again.');
        }
        const refreshed = await refreshDesktop(client, saved.refreshToken, apiOptions);
        youtubeReadOnlySession = refreshed;
        if (refreshed.refreshToken && refreshed.refreshToken !== saved.refreshToken) {
          persistYoutubeLogin({ ...saved, refreshToken: refreshed.refreshToken });
        }
        return await fetchOwnedPlaylists(refreshed.accessToken, apiOptions);
      }
      return { success: false, error: 'Your Google sign-in expired. Open Update Playlists Data and sign in again.' };
    }

    let file = chooseClientFile ? null : chosenOauthClientFile || storedYoutubeLogin()?.clientFile;
    if (!file && !chooseClientFile) {
      // Reuse the Desktop client file, never the sorter’s privileged token.
      file = [
        path.join(__dirname, '..', 'Youtube Pro Extension', 'secrets', 'oauth_client.json'),
        path.join(__dirname, 'oauth_client.json')
      ].find(candidate => fs.existsSync(candidate));
    }
    if (!file) {
      send({ stage: 'oauth-file', message: 'Select a Google OAuth Desktop app JSON file.' });
      const result = await dialog.showOpenDialog(mainWindow, {
        title: 'Choose Google OAuth Desktop client JSON',
        properties: ['openFile'],
        filters: [{ name: 'OAuth client JSON', extensions: ['json'] }]
      });
      if (result.canceled || controller.signal.aborted) return { success: false, cancelled: true };
      file = result.filePaths[0];
    }
    const client = await readDesktopClient(file);
    chosenOauthClientFile = file;
    if (controller.signal.aborted) return { success: false, cancelled: true };
    send({ stage: 'oauth', message: 'Choose your YouTube account in your browser and approve read-only access.' });
    const newSession = await authorizeDesktop(client, {
      signal: controller.signal, openBrowser: url => shell.openExternal(url)
    });
    if (controller.signal.aborted) return { success: false, cancelled: true };

    // Save the sign-in independently: a playlist/API/write failure is not a logout.
    youtubeReadOnlySession = newSession;
    clearStoredYoutubeLogin();
    const remembered = newSession.refreshToken && persistYoutubeLogin({
      version: 1, clientId: client.clientId, clientFile: file, refreshToken: newSession.refreshToken
    });
    return {
      success: true,
      sessionWarning: remembered ? '' : 'This sign-in works for now, but could not be saved for the next app launch.'
    };
  } catch (error) {
    if (error.code === 'OAUTH_UNAUTHORIZED' || error.code === 'OAUTH_REVOKED' || error.code === 'ENOENT') {
      youtubeReadOnlySession = null;
      if (error.code !== 'OAUTH_UNAUTHORIZED' || storedYoutubeLogin()) clearStoredYoutubeLogin();
      if (error.code === 'ENOENT') chosenOauthClientFile = null;
    }
    if (controller.signal.aborted || error.code === 'OAUTH_CANCELLED') return { success: false, cancelled: true };
    const message = error.code === 'ENOENT' || error.code === 'EACCES'
      ? 'Could not open the OAuth client file. Choose a Google OAuth Desktop app JSON file and try again.'
      : (error.message || 'Google playlist import failed.');
    return { success: false, error: message };
  } finally {
    sender.removeListener('destroyed', abortOnClose);
    oauthPlaylistRun = null;
  }
});
