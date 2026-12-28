/* Smart permutation: a script chooses the songs. The user pastes it or lets an AI write it from a description. */

/** `getManualChoice` returns { text, partsOf(id) }: what is checked, and for one song true or false for each part of it. */
function createSmartPermutation({ getLibrary, getSettings, getManualChoice }) {
    const $ = id => document.getElementById(id);
    const check = $('smartCheck');
    const manualCheck = $('smartManualCheck');
    const library = () => JSON.stringify(getLibrary());

    const editor = createScriptEditor({
        wish: $('smartWish'),
        script: $('smartScript'),
        status: $('smartStatus'),
        askButton: $('askAIBtn'),
        copyButton: $('copyRequestBtn'),
        getSettings,
        getRequest: (wish, table) => window.electronAPI.getSmartRequest({
            library: library(), task: 'select', wish, table, manual: manualCheck.checked ? getManualChoice().text : ''
        }),
        async check(ai) {
            const { ids, total } = await select();
            return ai ? ['{0}: {1} of {2} songs match.', ai, ids.size, total] : ['{0} of {1} songs match.', ids.size, total];
        }
    });

    async function select() {
        const { script } = editor.content;
        if (!script.trim()) throw new Error('First let the AI write the script or paste one.');
        const songs = JSON.parse(await window.electronAPI.getSmartSongs(library()));
        const { partsOf } = getManualChoice();
        for (const song of songs) song.Manual_Choice = partsOf(song.ID);
        const known = new Set(songs.map(song => song.ID));
        const ids = new Set((await runSongScript(script, songs)).filter(id => known.has(id)));
        return { ids, total: songs.length };
    }

    function showMode() {
        $('manualFilters').inert = check.checked && !manualCheck.checked;
        $('smartPanel').hidden = !check.checked;
    }

    /** The script can depend on the manual choice. */
    function manualChoiceChanged() {
        if (check.checked && manualCheck.checked) editor.refresh();
    }

    check.addEventListener('change', () => {
        showMode();
        if (check.checked) editor.focus();
    });
    manualCheck.addEventListener('change', showMode);
    $('manualFilters').addEventListener('change', manualChoiceChanged);

    return {
        get enabled() { return check.checked; },
        select,
        manualChoiceChanged,
        /** For the saved file. */
        get state() { return { smartPermutation: check.checked, manualChoiceInPrompt: manualCheck.checked, ...editor.content }; },
        set state({ smartPermutation = false, manualChoiceInPrompt = false, prompt, script }) {
            check.checked = smartPermutation === true;
            manualCheck.checked = manualChoiceInPrompt === true;
            editor.content = { prompt, script };
            showMode();
        }
    };
}
