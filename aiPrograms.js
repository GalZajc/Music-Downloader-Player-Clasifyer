/* Sends one request to an AI program that is installed on this computer (Claude Code, Codex or Antigravity)
   and returns its answer. The programs get no tools and work in an empty folder. Runs in the main process. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// ------------------------------------------------------------------ settings
const ANSWER_TIMEOUT_MS = 180000;
const STATUS_TIMEOUT_MS = 20000;
const SIGN_IN_TIMEOUT_MS = 300000;

const { LOCALAPPDATA = '', APPDATA = '' } = process.env;
const json = text => JSON.parse(text.slice(text.indexOf('{')));

// Order: which one is used first when the user did not choose. Folders may contain *; the newest match counts.
const PROGRAMS = {
    claude: {
        name: 'Claude Code',
        model: 'haiku',
        command: 'claude',
        places: [
            path.join(os.homedir(), '.local', 'bin'),
            path.join(LOCALAPPDATA, 'Claude-Data', '*', 'claude-code', '*', '*'), // comes with the Claude app
            path.join(APPDATA, 'Claude', 'claude-code', '*')
        ],
        status: ['auth', 'status'],
        signIn: ['auth', 'login'],
        ask: (model, request) => ({
            args: ['-p', '--model', model, '--safe-mode', '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json'],
            input: request,
            read: output => {
                const { result, is_error: failed } = json(output);
                if (failed) throw new Error(result);
                return result;
            }
        })
    },
    codex: {
        name: 'Codex',
        model: 'gpt-6-luna',
        command: 'codex',
        places: [path.join(LOCALAPPDATA, 'OpenAI', 'Codex', 'bin', '*'), path.join(APPDATA, 'npm')],
        status: ['login', 'status'],
        signIn: ['login'],
        ask: (model, request, dir) => ({
            args: ['exec', '-m', model, '-c', 'model_reasoning_effort=low', '-s', 'read-only', '--skip-git-repo-check',
                '--ephemeral', '--ignore-user-config', '--ignore-rules', '-o', path.join(dir, 'answer.txt'), '-'],
            input: request,
            read: () => fs.readFileSync(path.join(dir, 'answer.txt'), 'utf8')
        })
    },
    antigravity: {
        name: 'Antigravity',
        model: 'gemini-helium-low',
        command: 'agy',
        places: [path.join(LOCALAPPDATA, 'agy', 'bin')],
        status: ['login', '--status'],
        signIn: ['login'],
        ask: (model, request) => ({
            args: ['--model', model, '--output-format', 'json', '-p', request],
            input: '',
            read: output => {
                const { response, error, status } = json(output);
                if (status !== 'SUCCESS') throw new Error(error || status);
                return response;
            }
        })
    }
};

// ------------------------------------------------------------------ finding and running
/** Existing folders for a path in which * stands for any folder name. */
function expand(pattern) {
    const [first, ...rest] = pattern.split(/[\\/]\*/);
    let dirs = [first];
    for (const part of rest) {
        dirs = dirs.flatMap(dir => {
            try {
                return fs.readdirSync(dir).map(name => path.join(dir, name, part));
            } catch {
                return [];
            }
        });
    }
    return dirs;
}

function find({ command, places }, searchPath = process.env.PATH ?? '') {
    const names = process.platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command];
    const inFolder = dirs => dirs.flatMap(dir => names.map(name => path.join(dir, name))).filter(file => fs.existsSync(file));
    const [onPath] = inFolder(searchPath.split(path.delimiter).filter(Boolean));
    if (onPath) return onPath;
    for (const place of places) {
        const found = inFolder(expand(place));
        if (found.length) return found.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    }
    return null;
}

let running = null;
let cancelled = false;

function run(file, args, { cwd, input = '', timeout }) {
    return new Promise((resolve, reject) => {
        const script = file.endsWith('.cmd'); // Windows starts these only through its command line
        const child = script
            ? spawn(`"${file}"`, args.map(arg => `"${arg}"`), { cwd, shell: true, windowsHide: true })
            : spawn(file, args, { cwd, windowsHide: true });
        running = child;
        let stdout = '';
        let stderr = '';
        let late = false;
        const timer = setTimeout(() => { late = true; child.kill(); }, timeout);
        child.stdout.setEncoding('utf8').on('data', text => { stdout += text; });
        child.stderr.setEncoding('utf8').on('data', text => { stderr += text; });
        child.stdin.on('error', () => {}); // ended before it read everything; the exit code tells why
        child.stdin.end(input);
        child.on('error', error => { clearTimeout(timer); reject(error); });
        child.on('close', code => {
            clearTimeout(timer);
            if (running === child) running = null;
            if (late) reject(new Error('The AI took too long to answer.'));
            else if (cancelled) reject(new Error('Cancelled.'));
            else resolve({ code, stdout, stderr });
        });
    });
}

const lastLine = text => text.trim().split(/\r?\n/).pop() ?? '';

/** `choice`: a key of PROGRAMS or "auto", the first one that is signed in. */
async function askAI(choice, request) {
    const candidates = (choice === 'auto' ? Object.keys(PROGRAMS) : [choice]).map(id => ({ id, ...PROGRAMS[id] }))
        .map(program => ({ ...program, file: find(program) })).filter(({ file }) => file);
    if (!candidates.length) {
        return { error: choice === 'auto' ? 'No AI program was found on this computer.' : `${PROGRAMS[choice].name} was not found on this computer.` };
    }
    cancelled = false;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'song-filter-'));
    try {
        for (const { name, model, file, status, ask } of candidates) {
            if ((await run(file, status, { cwd: dir, timeout: STATUS_TIMEOUT_MS })).code !== 0) continue;
            const { args, input, read } = ask(model, request, dir);
            const { code, stdout, stderr } = await run(file, args, { cwd: dir, input, timeout: ANSWER_TIMEOUT_MS });
            let answer;
            try {
                answer = read(stdout);
            } catch (error) {
                return { error: `${name}: ${code ? lastLine(stderr) || error.message : error.message}` };
            }
            return answer?.trim() ? { answer, name, model } : { error: `${name}: ${lastLine(stderr) || 'no answer'}` };
        }
    } catch (error) {
        return cancelled ? { cancelled } : { error: error.message };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
    const [{ id, name }] = candidates;
    return { error: `${name} is not signed in.`, signIn: id };
}

/** Opens the program's own sign-in page in the browser and waits until it is finished. */
async function signIn(id) {
    cancelled = false;
    try {
        return (await run(find(PROGRAMS[id]), PROGRAMS[id].signIn, { cwd: os.homedir(), timeout: SIGN_IN_TIMEOUT_MS })).code === 0;
    } catch {
        return false;
    }
}

function cancel() {
    cancelled = true;
    running?.kill();
}

module.exports = { askAI, signIn, cancel, find, PROGRAMS };
