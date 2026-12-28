/* The menu with saved permutation files. A file from another folder can be copied into the program's own one,
   together with others that lie beside it. `hidden` { has(name), set(name, value) } remembers the files that are not in the menu. */
function createConfigPicker({ button, getFolder, load, hidden }) {
    const $ = id => document.getElementById(id);
    const dialog = $('copyConfigs');
    const list = $('copyConfigsList');
    const all = $('copyConfigsAll');
    const withoutExtension = name => name.replace(/\.json$/i, '');

    // -------------------------------------------------------------- menu
    createItemMenu({
        menu: $('configMenu'),
        button,
        extra: [{ label: 'Choose another file...', choose: () => pickOther() }],
        getItems: async () => (await window.electronAPI.listPermutationConfigs(await getFolder())).map(file => ({
            label: withoutExtension(file.name),
            hidden: hidden.has(file.name),
            choose: () => load(file.path),
            remove: () => remove(file),
            restore: () => hidden.set(file.name, false)
        }))
    });

    async function remove(file) {
        const answer = await askRemoval(withoutExtension(file.name), [{ key: 'file', label: t('Delete the file (it goes to the Recycle Bin)') }]);
        if (!answer) return;
        if (!answer.file) return hidden.set(file.name, true);
        const { error } = await window.electronAPI.trashConfig(file.path);
        if (error) window.appDialogs.alert(`Could not delete the file: ${error}`);
        else hidden.set(file.name, false); // a new file with this name is visible
    }

    // -------------------------------------------------------------- another file
    async function pickOther() {
        const folder = await getFolder();
        const picked = await window.electronAPI.selectFileInDir({
            title: t('Import Config'),
            defaultDir: folder,
            filters: [{ name: 'JSON Files', extensions: ['json'] }],
            copy: false
        });
        if (!picked) return;
        if (!await load(picked.path) || !picked.outside) return;
        const chosen = await askWhatToCopy(picked.path);
        for (const file of chosen) {
            const { path, error } = await window.electronAPI.copyIntoDir(file, folder);
            if (error) window.appDialogs.alert(`Could not copy the file: ${error}`);
            else if (file === picked.path) await load(path); // from now on the copy is used
        }
    }

    const folderOf = file => file.replace(/[\\/][^\\/]+$/, '');

    /** Resolves to the files to copy. Several permutation files in one folder are offered as a list. */
    async function askWhatToCopy(picked) {
        const files = await window.electronAPI.listPermutationConfigs(folderOf(picked));
        if (files.length < 2) {
            const copy = await window.appDialogs.confirm('Copy this file into the program\'s folder? It will then be in this menu.',
                { title: 'Import Config', confirmLabel: 'Copy', cancelLabel: 'Don\'t copy' });
            return copy ? [picked] : [];
        }
        const boxes = fillList(files, picked);
        dialog.returnValue = '';
        dialog.showModal();
        await new Promise(done => dialog.addEventListener('close', done, { once: true }));
        return dialog.returnValue === 'copy' ? files.filter((_, i) => boxes[i].checked).map(file => file.path) : [];
    }

    /** Rows work like in the other lists: a click anywhere, Shift for a range, one box for all. */
    function fillList(files, picked) {
        let last = null;
        const boxes = files.map(() => Object.assign(document.createElement('input'), { type: 'checkbox' }));
        const showAll = () => { all.checked = boxes.every(box => box.checked); };
        list.replaceChildren(...files.map((file, i) => {
            const row = document.createElement('div');
            row.className = 'playlist-item checkbox-item';
            const name = document.createElement('span');
            name.textContent = withoutExtension(file.name);
            row.append(boxes[i], name);
            boxes[i].checked = file.path === picked;
            row.addEventListener('click', event => {
                if (event.target !== boxes[i]) boxes[i].checked = !boxes[i].checked;
                if (event.shiftKey && last && last.index !== i) {
                    for (let k = Math.min(last.index, i); k <= Math.max(last.index, i); k++) boxes[k].checked = last.checked;
                    last.index = i;
                } else {
                    last = { index: i, checked: boxes[i].checked };
                }
                showAll();
            });
            return row;
        }));
        all.onchange = () => boxes.forEach(box => { box.checked = all.checked; });
        showAll();
        return boxes;
    }

    return { pickOther };
}
