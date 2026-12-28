/* Smart permutation: a script chooses the songs. The user pastes it or lets an AI write it from a description. */

/** Runs `select(songs)` from the script without access to files, the network or the program. Resolves to the IDs of the chosen songs. */
function runSongScript(script, songs, timeout = 15000) {
    // A worker can be stopped when the script never ends; the frame around it forbids every connection.
    const WORKER = `onmessage = ({ data: { script, songs } }) => {
        try {
            const select = new Function(script + '\\n;return select;')();
            const chosen = select(songs);
            if (!Array.isArray(chosen)) throw new Error('select() did not return an array.');
            postMessage({ ids: chosen.map(song => song?.ID ?? song) });
        } catch (error) {
            postMessage({ error: String(error?.message ?? error) });
        }
    };`;
    const PAGE = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:">
        <script>onmessage = ({ data }) => {
            const worker = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER)}])));
            worker.onmessage = answer => parent.postMessage(answer.data, '*');
            worker.onerror = event => parent.postMessage({ error: event.message || 'The script could not be started.' }, '*');
            worker.postMessage(data);
        };<\/script>`;

    return new Promise((resolve, reject) => {
        const frame = document.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.hidden = true;
        frame.srcdoc = PAGE;
        const finish = (error, ids) => {
            clearTimeout(timer);
            window.removeEventListener('message', receive);
            frame.remove();
            if (error) reject(new Error(error));
            else resolve(ids);
        };
        const receive = ({ source, data }) => {
            if (source === frame.contentWindow) finish(data.error, data.ids);
        };
        const timer = setTimeout(() => finish('The script did not finish in time.'), timeout);
        window.addEventListener('message', receive);
        frame.addEventListener('load', () => frame.contentWindow.postMessage({ script, songs }, '*'));
        document.body.append(frame);
    });
}

/** `getManualChoice` returns { text, partsOf(id) }: what is checked, and for one song true or false for each part of it. */
function createSmartPermutation({ getLibrary, getSettings, getManualChoice }) {
    const $ = id => document.getElementById(id);
    const check = $('smartCheck');
    const manualCheck = $('smartManualCheck');
    const wish = $('smartWish');
    const script = $('smartScript');
    const status = $('smartStatus');
    const askButton = $('askAIBtn');
    let writtenFor = '';                // the description the script belongs to
    let asking = false;
    let testRun = 0;

    const library = () => JSON.stringify(getLibrary());
    const usesOldDescription = () => script.value.trim() && wish.value.trim() !== writtenFor;

    function show(text = '', isError = false) {
        setText(status, text);
        status.classList.toggle('error', isError);
    }

    function showMode() {
        $('manualFilters').inert = check.checked && !manualCheck.checked;
        $('smartPanel').hidden = !check.checked;
    }

    /** AI programs put the script between ``` lines. */
    const withoutFence = text => /```[^\n]*\n([\s\S]*?)```/.exec(text)?.[1].trim() ?? text.trim();

    async function select() {
        if (!script.value.trim()) throw new Error('First let the AI write the script or paste one.');
        const songs = JSON.parse(await window.electronAPI.getSmartSongs(library()));
        const { partsOf } = getManualChoice();
        for (const song of songs) song.Manual_Choice = partsOf(song.ID);
        const known = new Set(songs.map(song => song.ID));
        const ids = new Set((await runSongScript(script.value, songs)).filter(id => known.has(id)));
        return { ids, total: songs.length };
    }

    async function test(prefix) {
        const run = ++testRun;
        const tested = script.value;
        const isOld = () => run !== testRun || tested !== script.value;
        if (!tested.trim()) return show();
        try {
            const { ids, total } = await select();
            if (isOld()) return;
            show(prefix ? ['{0}: {1} of {2} songs match.', prefix, ids.size, total] : ['{0} of {1} songs match.', ids.size, total]);
        } catch (error) {
            if (!isOld()) show(`The script does not work: ${error.message}`, true);
        }
    }

    function setAsking(value) {
        asking = value;
        setText(askButton, value ? 'Cancel' : 'Automatic');
        wish.readOnly = script.readOnly = value;
    }

    const request = (text, table) =>
        window.electronAPI.getSmartRequest(library(), text, table, manualCheck.checked ? getManualChoice().text : '');

    /** The script can depend on the manual choice. */
    function manualChoiceChanged() {
        if (check.checked && manualCheck.checked && !asking && !usesOldDescription()) void test();
    }

    async function ask() {
        if (asking) return window.electronAPI.cancelAI();
        const text = wish.value.trim();
        if (!text) return wish.focus();
        setAsking(true);
        show('The AI is writing the script...');
        let answer;
        try {
            answer = await window.electronAPI.askAI(getSettings().aiProgram, await request(text, 'none'));
        } catch (error) {
            answer = { error: error.message };
        }
        setAsking(false);
        if (answer.cancelled) return show();
        if (answer.signIn) return offerSignIn(answer);
        if (answer.error) return show(answer.error, true);
        script.value = withoutFence(answer.answer);
        writtenFor = text;
        await test(`${answer.name} (${answer.model})`);
    }

    async function offerSignIn({ error, signIn }) {
        show(error, true);
        if (!await window.appDialogs.confirm(`${error}\n\nSign in? The sign-in page opens in your browser.`, { confirmLabel: 'Sign in' })) return;
        setAsking(true);
        show('Waiting for the sign-in in the browser...');
        const signedIn = await window.electronAPI.signInAI(signIn);
        setAsking(false);
        if (signedIn) return ask();
        show('The sign-in did not finish.', true);
    }

    async function copy() {
        const text = wish.value.trim();
        if (!text) return wish.focus();
        try {
            const copied = await request(text, getSettings().tableInPrompt ? 'full' : 'path');
            await navigator.clipboard.writeText(copied);
            show(['Copied ({0} kB). Give it to an AI and paste its answer into the script field.', Math.ceil(copied.length / 1000)]);
        } catch (error) {
            show(error.message, true);
        }
    }

    check.addEventListener('change', () => {
        showMode();
        if (check.checked) wish.focus();
    });
    manualCheck.addEventListener('change', showMode);
    $('manualFilters').addEventListener('change', manualChoiceChanged);
    askButton.addEventListener('click', () => void ask());
    $('copyRequestBtn').addEventListener('click', () => void copy());
    wish.addEventListener('input', () => {
        if (usesOldDescription()) show('The script was written for an earlier description.');
        else if (script.value.trim()) void test();
    });
    script.addEventListener('input', () => {
        if (script.value.includes('```')) script.value = withoutFence(script.value);
        writtenFor = wish.value.trim();
    });
    script.addEventListener('change', () => void test());

    return {
        get enabled() { return check.checked; },
        select,
        manualChoiceChanged,
        /** For the saved file. */
        get state() { return { smartPermutation: check.checked, manualChoiceInPrompt: manualCheck.checked, prompt: wish.value, script: script.value }; },
        set state({ smartPermutation = false, manualChoiceInPrompt = false, prompt = '', script: saved = '' }) {
            check.checked = smartPermutation === true;
            manualCheck.checked = manualChoiceInPrompt === true;
            wish.value = prompt;
            script.value = saved;
            writtenFor = prompt.trim();
            showMode();
            show();
        }
    };
}
