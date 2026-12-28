/* The order of a permutation: random, or one of the sortings. A sorting belongs to the permutation and is saved with it,
   or it is a general one with its own file (sortingFiles.js) that every permutation can use. It can also be both: then
   the general file counts and the permutation keeps a copy for the case that the file is gone. */

/** `getChosenSongs()` resolves to the file names of the songs in the permutation, `getId(name)` gives the ID of one.
    `hidden` { has(id), set(id, value) } remembers the general sortings that are not in the menu.
    `file` is the permutation file in use: { name, change(edit) }. */
function createSortings({ getLibrary, getSettings, getChosenSongs, getId, getContext, hidden, file }) {
    const $ = id => document.getElementById(id);
    const randomCheck = $('randomCheck');
    const button = $('sortingBtn');
    const nameField = $('sortingName');
    const library = () => JSON.stringify(getLibrary());

    let sortings = [];                  // { id, name, prompt, script, local, hidden, path }; `path`: file of a general one
    let selected = null;
    let saving = Promise.resolve();

    const isHidden = sorting => sorting.path ? hidden.has(sorting.id) : Boolean(sorting.hidden);

    const editor = createScriptEditor({
        wish: $('sortWish'),
        script: $('sortScript'),
        status: $('sortStatus'),
        askButton: $('askSortBtn'),
        copyButton: $('copySortBtn'),
        getSettings,
        getRequest: (wish, table) => window.electronAPI.getSmartRequest({ library: library(), task: 'sort', wish, table, context: getContext() }),
        async check(ai) {
            const chosen = await getChosenSongs().catch(() => []); // the other script may be unfinished
            const { names, first } = await sortWith(selected, chosen.length ? chosen : getLibrary().songs.map(song => song.name));
            return ai ? ['{0}: {1} songs sorted, first: {2}', ai, names.length, first] : ['{0} songs sorted, first: {1}', names.length, first];
        },
        onChange: () => { if (selected) Object.assign(selected, editor.content); },
        onCommit: () => save(selected)
    });

    /** Songs that the script leaves out stay at the end. */
    async function sortWith(sorting, names) {
        if (!sorting?.script.trim()) throw new Error('First let the AI write the script for the sorting or paste one.');
        const namesOf = Map.groupBy(names, getId);
        const songs = JSON.parse(await window.electronAPI.getSmartSongs(library())).filter(song => namesOf.has(song.ID));
        const sorted = (await runSongScript(sorting.script, songs, 'sort')).filter(id => namesOf.has(id));
        const ids = [...new Set([...sorted, ...namesOf.keys()])];
        return { names: ids.flatMap(id => namesOf.get(id)), first: songs.find(song => song.ID === ids[0])?.Title ?? '' };
    }

    // -------------------------------------------------------------- general files
    async function readGeneral() {
        const general = await window.electronAPI.listSortings();
        for (const sorting of sortings) sorting.path = '';
        for (const found of general) {
            const known = sortings.find(({ id }) => id === found.id);
            if (known) Object.assign(known, found);
            else sortings.push(found);
        }
        sortings = sortings.filter(({ local, path }) => local || path);
        const shown = editor.content;
        if (selected && (selected.prompt !== shown.prompt || selected.script !== shown.script)) editor.content = selected; // the file was changed elsewhere
    }

    /** General sortings are saved at once, the others together with the permutation. */
    function save(sorting) {
        if (!sorting?.path) return saving;
        saving = saving.then(async () => {
            const { id, name, prompt, script, path } = sorting;
            if (!path) return; // deleted meanwhile
            const saved = await window.electronAPI.saveSorting({ id, name, prompt, script, path });
            if (saved.error) window.appDialogs.alert(`The sorting could not be saved: ${saved.error}`);
            else sorting.path = saved.path;
        });
        return saving;
    }

    // -------------------------------------------------------------- choosing and editing
    function uniqueName(name, except) {
        const taken = new Set(sortings.filter(sorting => sorting !== except).map(sorting => sorting.name.toLowerCase()));
        let free = name;
        for (let i = 2; taken.has(free.toLowerCase()); i++) free = `${name} ${i}`;
        return free;
    }

    function add() {
        let number = 1;
        while (uniqueName(tf('Sorting {0}', number)) !== tf('Sorting {0}', number)) number++;
        const sorting = { id: crypto.randomUUID(), name: tf('Sorting {0}', number), prompt: '', script: '', local: true, path: '' };
        sortings.push(sorting);
        choose(sorting);
        editor.focus();
    }

    function choose(sorting) {
        selected = sorting;
        editor.content = sorting ?? {};
        showSelected();
    }

    function showSelected() {
        const sorts = !randomCheck.checked;
        $('sortPanel').hidden = !sorts;
        button.hidden = !sorts;
        button.textContent = `${selected?.name ?? ''} ▾`;
        button.classList.toggle('general', Boolean(selected?.path));
        nameField.value = selected?.name ?? '';
        $('makeGeneralBtn').hidden = !selected || Boolean(selected.path);
    }

    const nextVisible = () => sortings.find(sorting => !isHidden(sorting)) ?? null;

    randomCheck.addEventListener('change', async () => {
        if (!randomCheck.checked && !selected) {
            await readGeneral();
            const next = nextVisible();
            if (next) choose(next);
            else add();
        }
        showSelected();
    });
    nameField.addEventListener('change', () => {
        if (!selected) return;
        selected.name = uniqueName(nameField.value.trim() || selected.name, selected);
        showSelected();
        void save(selected);
    });
    $('makeGeneralBtn').addEventListener('click', async () => {
        const sorting = selected;
        const { id, name, prompt, script } = sorting;
        const saved = await window.electronAPI.saveSorting({ id, name, prompt, script });
        if (saved.error) return window.appDialogs.alert(`The sorting could not be saved: ${saved.error}`);
        sorting.path = saved.path;
        showSelected();
    });

    // -------------------------------------------------------------- menu
    createItemMenu({
        menu: $('sortingMenu'),
        button,
        extra: [{ label: 'New sorting', choose: add }],
        async getItems() {
            await saving;
            await readGeneral();
            return sortings.map(sorting => ({
                label: sorting.name,
                className: sorting.path ? 'general' : '',
                hidden: isHidden(sorting),
                choose: () => choose(sorting),
                remove: () => remove(sorting),
                restore: () => setHidden(sorting, false)
            }));
        }
    });

    async function setHidden(sorting, value) {
        if (sorting.path) return hidden.set(sorting.id, value);
        sorting.hidden = value;
        await file.change(data => {
            const saved = data.sortings?.find(({ id }) => id === sorting.id);
            if (saved) saved.hidden = value;
        });
    }

    async function remove(sorting) {
        const answer = await askRemoval(sorting.name, [
            ...sorting.local ? [{ key: 'local', label: file.name ? tf('Delete it from the permutation "{0}"', file.name) : t('Delete it from this permutation') }] : [],
            ...sorting.path ? [{ key: 'general', label: t('Delete the general sorting (its file goes to the Recycle Bin)') }] : []
        ]);
        if (!answer) return;
        await saving;
        if (answer.general) {
            const { error } = await window.electronAPI.trashConfig(sorting.path);
            if (error) return window.appDialogs.alert(`Could not delete the file: ${error}`);
            hidden.set(sorting.id, false);
            sorting.path = '';
        }
        if (answer.local) {
            sorting.local = false;
            await file.change(data => { data.sortings = data.sortings?.filter(({ id }) => id !== sorting.id); });
        }
        if (sorting.local || sorting.path) {
            if (answer.hide) await setHidden(sorting, true);
            return showSelected();
        }
        sortings = sortings.filter(other => other !== sorting);
        if (selected !== sorting) return;
        choose(nextVisible());
        if (!selected) randomCheck.checked = true;
        showSelected();
    }

    return {
        get random() { return randomCheck.checked || !selected; },
        /** Resolves to the same file names in the chosen order. */
        sort: async names => (await sortWith(selected, names)).names,
        /** For the saved file. */
        get state() {
            return {
                random: randomCheck.checked || !selected,
                sorting: selected?.id,
                sortings: sortings.filter(({ local }) => local).map(({ id, name, prompt, script, hidden: isHiddenHere }) =>
                    ({ id, name, prompt, script, ...isHiddenHere && { hidden: true } }))
            };
        },
        async load({ random = true, sorting, sortings: saved = [] }) {
            sortings = saved.map(({ id, name, prompt = '', script = '', hidden: isHiddenHere }) =>
                ({ id: id ?? crypto.randomUUID(), name, prompt, script, hidden: isHiddenHere, local: true, path: '' }));
            await readGeneral();
            const found = sortings.find(({ id }) => id === sorting) ?? null;
            randomCheck.checked = random !== false || !found;
            choose(found);
        }
    };
}
