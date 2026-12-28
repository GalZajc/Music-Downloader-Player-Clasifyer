/* A description, a script written for it by an AI or pasted by the user, and the buttons between them.
   Used for choosing songs (smartPermutation.js) and for sorting them (sortings.js). */

/** Runs the function `name` of the script without access to files, the network or the program. Resolves to the IDs of the returned songs. */
function runSongScript(script, songs, name = 'select', timeout = 15000) {
    // A worker can be stopped when the script never ends; the frame around it forbids every connection.
    const WORKER = `onmessage = ({ data: { script, songs, name } }) => {
        try {
            const run = new Function(script + '\\n;return ' + name + ';')();
            const result = run(songs);
            if (!Array.isArray(result)) throw new Error(name + '() did not return an array.');
            postMessage({ ids: result.map(song => song?.ID ?? song) });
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
        frame.addEventListener('load', () => frame.contentWindow.postMessage({ script, songs, name }, '*'));
        document.body.append(frame);
    });
}

const scriptEditors = [];               // only one of them can wait for the AI

/** `getRequest(description, table)` resolves to the text for the AI and `check(ai)` to a message about the script that works
    (`ai`: who wrote it just now). `onChange` follows every key, `onCommit` finished changes. */
function createScriptEditor({ wish, script, status, askButton, copyButton, getSettings, getRequest, check, onChange, onCommit }) {
    let writtenFor = '';                // the description the script belongs to
    let asking = false;
    let askRun = 0;
    let testRun = 0;

    const usesOldDescription = () => script.value.trim() && wish.value.trim() !== writtenFor;

    /** AI programs put the script between ``` lines. */
    const withoutFence = text => /```[^\n]*\n([\s\S]*?)```/.exec(text)?.[1].trim() ?? text.trim();

    function show(text = '', isError = false) {
        setText(status, text);
        status.classList.toggle('error', isError);
    }

    async function test(ai) {
        const run = ++testRun;
        const tested = script.value;
        const isOld = () => run !== testRun || tested !== script.value;
        if (!tested.trim()) return show();
        try {
            const message = await check(ai);
            if (!isOld()) show(message);
        } catch (error) {
            if (!isOld()) show(`The script does not work: ${error.message}`, true);
        }
    }

    function setAsking(value) {
        asking = value;
        setText(askButton, value ? 'Cancel' : 'Generate code');
        wish.readOnly = script.readOnly = value;
        for (const other of scriptEditors) if (other !== askButton) other.disabled = value;
    }

    async function ask() {
        if (asking) return window.electronAPI.cancelAI();
        const text = wish.value.trim();
        if (!text) return wish.focus();
        const run = ++askRun;
        setAsking(true);
        show('The AI is writing the script...');
        let answer;
        try {
            answer = await window.electronAPI.askAI(getSettings().aiProgram, await getRequest(text, 'none'));
        } catch (error) {
            answer = { error: error.message };
        }
        if (run !== askRun) return; // something else is in the fields meanwhile
        setAsking(false);
        if (answer.cancelled) return show();
        if (answer.signIn) return offerSignIn(answer);
        if (answer.error) return show(answer.error, true);
        script.value = withoutFence(answer.answer);
        writtenFor = text;
        onChange?.();
        onCommit?.();
        await test(`${answer.name} (${answer.model})`);
    }

    async function offerSignIn({ error, signIn }) {
        show(error, true);
        if (!await window.appDialogs.confirm(`${error}\n\nSign in? The sign-in page opens in your browser.`, { confirmLabel: 'Sign in' })) return;
        const run = ++askRun;
        setAsking(true);
        show('Waiting for the sign-in in the browser...');
        const signedIn = await window.electronAPI.signInAI(signIn);
        if (run !== askRun) return;
        setAsking(false);
        if (signedIn) return ask();
        show('The sign-in did not finish.', true);
    }

    async function copy() {
        const text = wish.value.trim();
        if (!text) return wish.focus();
        try {
            const copied = await getRequest(text, getSettings().tableInPrompt ? 'full' : 'path');
            await navigator.clipboard.writeText(copied);
            show(['Copied ({0} kB). Give it to an AI and paste its answer into the script field.', Math.ceil(copied.length / 1000)]);
        } catch (error) {
            show(error.message, true);
        }
    }

    scriptEditors.push(askButton);
    askButton.addEventListener('click', () => void ask());
    copyButton.addEventListener('click', () => void copy());
    wish.addEventListener('input', () => {
        onChange?.();
        if (usesOldDescription()) show('The script was written for an earlier description.');
        else if (script.value.trim()) void test();
    });
    script.addEventListener('input', () => {
        if (script.value.includes('```')) script.value = withoutFence(script.value);
        writtenFor = wish.value.trim();
        onChange?.();
    });
    script.addEventListener('change', () => void test());
    for (const field of [wish, script]) field.addEventListener('change', () => onCommit?.());

    return {
        get content() { return { prompt: wish.value, script: script.value }; },
        set content({ prompt = '', script: saved = '' }) {
            askRun++;
            testRun++;
            if (asking) {
                window.electronAPI.cancelAI();
                setAsking(false);
            }
            wish.value = prompt;
            script.value = saved;
            writtenFor = prompt.trim();
            show();
        },
        focus: () => wish.focus(),
        /** Tests again when something the script depends on has changed. */
        refresh() { if (!asking && !usesOldDescription()) void test(); }
    };
}
