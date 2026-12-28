/* Search window: a table of songs with editable classifications and Song Stats values.
   Playback happens in the main window; the timeline here shows and controls that same player. */
(() => {
    // -------------------------------------------------------------- settings
    const ROW_HEIGHT = 44;              // keep equal to --row-height in search.css
    const OVERSCAN_ROWS = 6;
    const SEEK_SECONDS = 5;             // same as in the main window
    const TYPING_PAUSE_MS = 40;         // the table waits this long, so a held key deletes without any table work
    const STEP_MS = 6;                  // longest piece of table work between two key presses
    const IMAGE_DELAY_MS = 120;         // thumbnails of new results wait for a pause in typing
    const CHANNEL_REQUEST_DELAY_MS = 600;
    const RELOAD_DELAY_MS = 400;
    const MAX_THUMBNAIL_SIDE = 1280;    // like the largest downloaded ones
    const EDIT_ICON = '<svg viewBox="0 0 16 16"><path d="M11.5 1 15 4.5 5.5 14 1 15l1-4.5z"/></svg>';
    const collator = new Intl.Collator(undefined, { numeric: true });

    const api = window.searchAPI;
    const { bidirectionalMatch, formatTime, showPosition } = window.songUtils;
    const $ = id => document.getElementById(id);
    const table = $('songTable');
    const head = $('songTableHead');
    const body = $('songTableBody');
    const searchInput = $('songSearch');
    const status = $('searchStatus');
    const saveBtn = $('saveBtn');
    const timeline = $('timeline');
    const menu = $('choiceMenu');
    const choiceList = $('choiceList');
    const choiceCustom = $('choiceCustom');

    let thumbnailUrl = '';
    let columns = [];
    let rows = [];
    let rowById = new Map();
    let ordered = [];                   // all rows in table order
    let shown = [];                     // the ones that match the search
    let sort = { column: null, descending: false }; // null = title
    const edits = new Map();            // id -> { classification: {column: value}, stats: {...} }
    const rendered = new Map();         // index in `shown` -> element, which knows its song as `song`
    const imageVersions = new Map();    // id -> time its thumbnail was replaced
    let openCell = null;                // cell whose menu or text field is open
    let player = { id: null, duration: 0 };
    let dragging = false;
    let saving = false;
    let closing = false;

    // -------------------------------------------------------------- values
    const original = (row, column) => row[column.group][column.key] ?? '';
    const edited = (row, column) => edits.get(row.id)?.[column.group]?.[column.key];
    const valueOf = (row, column) => edited(row, column) ?? original(row, column);
    const optionValue = option => option.value ?? option;
    const optionLabel = option => option.label ? t(option.label) : option;

    function display(row, column) {
        const value = valueOf(row, column);
        if (value === '') return '';
        if (column.type === 'duration') return formatTime(value);
        if (column.type === 'decibel') return `${(20 * Math.log10(value)).toFixed(1).replace('-0.0', '0.0')} dB`;
        if (column.type === 'list') return value.join(', ');
        const option = column.options?.find(item => item.value === value);
        return option ? optionLabel(option) : value;
    }

    function setValue(row, column, value) {
        const entry = edits.get(row.id) ?? { classification: {}, stats: {} };
        if (value === original(row, column)) delete entry[column.group][column.key];
        else entry[column.group][column.key] = value;
        keepEntry(row.id, entry);
        refreshRow(row.id);
        updateSaveButton();
        showCount();
    }

    function keepEntry(id, entry) {
        if (Object.keys(entry.classification).length || Object.keys(entry.stats).length) edits.set(id, entry);
        else edits.delete(id);
    }

    const countEdits = () => [...edits.values()]
        .reduce((sum, entry) => sum + Object.keys(entry.classification).length + Object.keys(entry.stats).length, 0);

    function updateSaveButton() {
        const count = countEdits();
        saveBtn.disabled = saving || count === 0;
        setText(saveBtn, count ? `Save changes (${count})` : 'Save changes');
        api.setUnsaved(count > 0);
    }

    function showStatus(text, isError = false) {
        setText(status, text);
        status.classList.toggle('error', isError);
    }

    const showCount = () => showStatus(`${shown.length} ${shown.length === 1 ? 'song' : 'songs'}`);

    // -------------------------------------------------------------- table
    /** The last classification column gets a thick line on its right. */
    const columnClass = column => (column.locked ? 'locked' : 'editable')
        + (column === columns.findLast(({ group }) => group === 'classification') ? ' group-end' : '');

    function createCell(className, width, text) {
        const cell = document.createElement('div');
        cell.className = `cell ${className}`;
        if (width) cell.style.width = `${width}px`;
        const span = document.createElement('span');
        span.textContent = text;
        cell.append(span);
        return cell;
    }

    function renderHead() {
        const arrow = column => sort.column === column ? (sort.descending ? ' ▾' : ' ▴') : '';
        const thumb = createCell('thumb', 0, t('Thumbnail'));
        const title = createCell('title', 0, t('Name') + arrow(null));
        title.onclick = () => sortBy(null);
        head.replaceChildren(thumb, title, ...columns.map(column => {
            const cell = createCell(columnClass(column), column.width, t(column.label) + arrow(column));
            cell.setAttribute('role', 'columnheader');
            cell.onclick = () => sortBy(column);
            return cell;
        }));
        body.style.width = head.style.width = `${[...head.children].reduce((sum, cell) => sum + cell.offsetWidth, 0)}px`;
        showColumns();
    }

    /** Only the columns in view take part in drawing; an indent stands in for the ones before them. */
    function showColumns() {
        if (!columns.length) return; // still loading
        const from = table.scrollLeft;
        const to = from + table.clientWidth;
        const cells = [...head.children].slice(2); // after the thumbnail and the name
        const start = cells[0].offsetLeft;
        const inView = cells.map(cell => cell.offsetLeft + cell.offsetWidth > from && cell.offsetLeft < to);
        const first = Math.max(0, inView.indexOf(true) - 1);
        const last = Math.min(cells.length - 1, inView.lastIndexOf(true) + 1);
        const rules = `.song-row :is(.cell:nth-child(-n+${first + 2}):not(.thumb, .title), .cell:nth-child(n+${last + 4})) { display: none; }`
            + `.song-row .cell:nth-child(${first + 3}) { margin-left: ${cells[first].offsetLeft - start}px; }`;
        if ($('columnRange').textContent !== rules) $('columnRange').textContent = rules;
    }

    function createRow() {
        const element = document.createElement('div');
        element.className = 'song-row';
        element.setAttribute('role', 'row');

        const thumb = document.createElement('div');
        thumb.className = 'cell thumb';
        const image = document.createElement('img');
        image.decoding = 'async';
        image.alt = '';
        image.onerror = () => { if (!image.src.endsWith('placeholder.png')) image.src = 'placeholder.png'; };
        const playIcon = document.createElement('span');
        playIcon.className = 'play-icon';
        const edit = document.createElement('button');
        edit.className = 'thumb-edit';
        edit.title = t('Change thumbnail');
        edit.innerHTML = EDIT_ICON;
        edit.onclick = event => { event.stopPropagation(); openThumbnailDialog(element.song); };
        thumb.append(image, playIcon, edit);
        thumb.onclick = () => playRow(element.song);
        element.append(thumb, createCell('title locked wrap', 0, ''));

        for (const column of columns) {
            const cell = createCell(`${columnClass(column)}${column.width >= 100 ? ' wrap' : ''}`, column.width, '');
            cell.setAttribute('role', 'cell');
            if (!column.locked) cell.onclick = () => openEditor(cell, element.song, column);
            element.append(cell);
        }
        return element;
    }

    /** Writes a song into existing cells. Replacing them would lose a click that is under way. */
    function fillRow(element, row) {
        element.song = row;
        element.classList.toggle('playing', row.id === player.id);

        const [thumb, title] = element.children;
        const source = row.thumbnail ? `${thumbnailUrl}/${encodeURIComponent(row.thumbnail)}?v=${imageVersions.get(row.id) ?? 0}` : 'placeholder.png';
        if (element.source !== source) {
            element.source = source;
            element.imageLoaded = false;
            thumb.firstChild.removeAttribute('src'); // until loadImages(), rather than another song's picture
        }
        fillCell(title, row.title, `${row.title}\n${row.id}`);

        columns.forEach((column, index) => {
            const cell = element.children[index + 2]; // after the thumbnail and the name
            if (cell === openCell) return;
            const text = display(row, column);
            fillCell(cell, text, column.type === 'list' ? valueOf(row, column).join('\n') : text);
            cell.classList.toggle('changed', edited(row, column) !== undefined);
        });
    }

    let imageTimer;
    function loadImages() {
        clearTimeout(imageTimer);
        for (const element of rendered.values()) {
            if (element.imageLoaded) continue;
            element.imageLoaded = true;
            element.querySelector('img').src = element.source;
        }
    }

    function fillCell(cell, text, tooltip) {
        if (cell.text === text && cell.tooltip === tooltip) return;
        cell.text = cell.firstChild.textContent = text;
        cell.tooltip = cell.title = tooltip;
    }

    /** Brings the visible rows up to date. Stops at `deadline` and returns false when some are still old. */
    function renderVisible(deadline = Infinity) {
        const first = Math.max(0, Math.floor(table.scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
        const last = Math.min(shown.length - 1, Math.ceil((table.scrollTop + table.clientHeight) / ROW_HEIGHT) + OVERSCAN_ROWS);
        const wanted = new Map();
        for (let index = first; index <= last; index++) wanted.set(shown[index], index);

        // Songs that stay visible keep their element and only move; the other elements get new songs.
        const spare = [];
        for (const [index, element] of [...rendered]) {
            if (!wanted.has(element.song) && element.contains(openCell)) continue;
            rendered.delete(index);
            if (!wanted.has(element.song)) spare.push(element);
            else wanted.set(element.song, element);
        }
        let index = first;
        for (const element of wanted.values()) {
            const placed = typeof element === 'number' ? spare.pop() : element;
            if (placed) place(placed, index);
            index++;
        }
        spare.forEach(element => element.remove());

        for (index = first; index <= last; index++) {
            const element = rendered.get(index);
            if (element?.song === shown[index]) continue;
            if (performance.now() > deadline) return false;
            if (element) fillRow(element, shown[index]);
            else {
                const created = createRow();
                fillRow(created, shown[index]);
                place(created, index);
                body.append(created);
            }
        }
        requestChannels();
        return true;
    }

    function place(element, index) {
        rendered.set(index, element);
        element.style.top = `${index * ROW_HEIGHT}px`;
    }

    function clearRows() {
        rendered.forEach(element => element.remove());
        rendered.clear();
    }

    const refreshAll = () => rendered.forEach(element => fillRow(element, element.song));

    function refreshRow(id) {
        for (const element of rendered.values()) {
            if (element.song.id === id) fillRow(element, element.song);
        }
        loadImages();
    }

    let channelTimer;
    function requestChannels() {
        clearTimeout(channelTimer);
        channelTimer = setTimeout(() => {
            api.requestChannels([...rendered.keys()].sort((a, b) => a - b).map(index => rendered.get(index).song.id));
        }, CHANNEL_REQUEST_DELAY_MS);
    }

    // -------------------------------------------------------------- search and order
    function compare(a, b) {
        const { column, descending } = sort;
        const byTitle = collator.compare(a.title, b.title);
        if (!column) return descending ? -byTitle : byTitle;
        let x = valueOf(a, column);
        let y = valueOf(b, column);
        if (column.type === 'list') { x = x.join(', '); y = y.join(', '); }
        if (x === '' || y === '') return x === y ? byTitle : x === '' ? 1 : -1; // empty values stay last
        let order;
        const choices = column.options?.map(optionValue);
        if (choices) {
            const rank = value => choices.includes(value) ? choices.indexOf(value) : choices.length;
            order = rank(x) - rank(y) || collator.compare(x, y);
        } else {
            order = typeof x === 'number' ? x - y : collator.compare(x, y);
        }
        return (descending ? -order : order) || byTitle;
    }

    const matcher = query => row => bidirectionalMatch(query, row.title) || bidirectionalMatch(query, row.id);

    function show(songs) {
        shown = songs;
        body.style.height = `${shown.length * ROW_HEIGHT}px`;
        if (table.scrollTop) table.scrollTop = 0;
        showCount();
    }

    let searchRun = 0;                  // a newer search ends the one still running
    function applySearch() {
        closeEditor();
        searchRun++;
        show(ordered.filter(matcher(searchInput.value)));
        renderVisible();
        loadImages();
        table.ariaBusy = 'false';
    }

    /** The same after a short pause and in short steps, so the next key never waits for the table. */
    async function searchWhileTyping() {
        closeEditor();
        const run = ++searchRun;
        const matches = matcher(searchInput.value);
        const found = [];
        table.ariaBusy = 'true';
        clearTimeout(imageTimer);
        await new Promise(done => setTimeout(done, TYPING_PAUSE_MS));

        let deadline = performance.now() + STEP_MS;
        const nextStep = async () => {
            await scheduler.yield();
            deadline = performance.now() + STEP_MS;
            return run === searchRun;
        };
        if (run !== searchRun) return;
        for (const row of ordered) {
            if (performance.now() > deadline && !await nextStep()) return;
            if (matches(row)) found.push(row);
        }
        show(found);
        while (!renderVisible(deadline)) {
            if (!await nextStep()) return;
        }
        imageTimer = setTimeout(loadImages, IMAGE_DELAY_MS);
        table.ariaBusy = 'false';
    }

    function sortBy(column) {
        closeEditor();
        sort = { column, descending: sort.column === column && !sort.descending };
        ordered = [...rows].sort(compare);
        renderHead();
        applySearch();
    }

    // -------------------------------------------------------------- editing
    function openEditor(cell, row, column) {
        if (openCell === cell) return;
        closeEditor();
        openCell = cell;
        cell.classList.add('open');
        if (column.options) openMenu(cell, row, column);
        else openTextField(cell, row, column);
    }

    let finishEditor = null;            // commits or drops the open editor
    let menuAnchor = null;              // table position the open menu belongs to
    function closeEditor(commit = true) {
        const finish = finishEditor;
        if (!finish) return true;
        return finish(commit);
    }

    function openTextField(cell, row, column) {
        const span = cell.firstChild;
        const input = document.createElement('input');
        input.type = 'text';
        input.spellcheck = false;
        input.value = valueOf(row, column);
        cell.replaceChildren(input);
        input.focus();
        input.select();

        finishEditor = commit => {
            const value = input.value.trim();
            const valid = !commit || column.type !== 'date' || isValidDate(value);
            finishEditor = null;
            openCell = null;
            input.onblur = null;
            cell.replaceChildren(span);
            cell.classList.remove('open');
            refreshRow(row.id);
            updateSaveButton();
            if (!valid) showStatus(`"${value}" was not kept. Use YYYY, YYYY-MM or YYYY-MM-DD.`, true);
            else if (commit && value !== valueOf(row, column)) setValue(row, column, value);
            renderVisible();
            loadImages();
            return valid;
        };
        input.oninput = () => {
            saveBtn.disabled = saving; // the first change can be saved without leaving the field
            api.setUnsaved(true);
            input.classList.toggle('invalid', column.type === 'date' && !isValidDate(input.value.trim()));
        };
        input.onblur = () => closeEditor();
        input.onkeydown = event => {
            event.stopPropagation();
            if (event.key === 'Escape') closeEditor(false);
            else if (event.key === 'Enter' && !input.classList.contains('invalid')) closeEditor();
            else if (isShortcut(event, 's')) { event.preventDefault(); if (closeEditor()) save(); }
            else if (isShortcut(event, 'f')) { event.preventDefault(); closeEditor(); focusSearch(); }
        };
    }

    function isValidDate(value) {
        if (!value) return true;
        if (!/^\d{4}(-\d\d(-\d\d)?)?$/.test(value)) return false;
        const full = `${value}-01-01`.slice(0, 10);
        const date = new Date(`${full}T00:00:00Z`);
        return !isNaN(date) && date.toISOString().slice(0, 10) === full;
    }

    function openMenu(cell, row, column) {
        const current = valueOf(row, column);
        const values = column.options.map(optionValue);
        const pick = value => { closeEditor(false); setValue(row, column, value); };
        let focused = values.indexOf(current);
        menuAnchor = [table.scrollLeft, table.scrollTop];

        choiceList.replaceChildren(...column.options.map((option, index) => {
            const item = document.createElement('div');
            item.className = 'choice';
            item.setAttribute('role', 'option');
            item.textContent = optionLabel(option);
            item.classList.toggle('current', index === focused);
            item.onclick = () => pick(values[index]);
            item.onmousemove = () => focusChoice(index);
            return item;
        }));
        choiceCustom.hidden = !column.custom;
        choiceCustom.value = focused === -1 ? current : '';
        let typed = false;
        choiceCustom.oninput = () => { typed = true; api.setUnsaved(true); };

        function focusChoice(index) {
            focused = index;
            [...choiceList.children].forEach((item, i) => item.classList.toggle('focused', i === index));
        }
        finishEditor = commit => {
            finishEditor = null;
            openCell = null;
            menu.hidden = true;
            menu.onkeydown = null;
            if (menu.contains(document.activeElement)) document.activeElement.blur();
            cell.classList.remove('open');
            refreshRow(row.id);
            const value = choiceCustom.value.trim();
            if (commit && typed && value) setValue(row, column, value); // typed, but not confirmed with Enter
            else updateSaveButton();
            return true;
        };
        menu.onkeydown = event => {
            event.stopPropagation();
            const inCustom = document.activeElement === choiceCustom;
            if (event.key === 'Escape') closeEditor(false);
            else if (event.key === 'Enter') {
                event.preventDefault();
                if (inCustom) pick(choiceCustom.value.trim());
                else if (focused !== -1) pick(values[focused]);
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                const step = event.key === 'ArrowDown' ? 1 : -1;
                const next = (inCustom ? values.length : focused) + step;
                if (column.custom && next >= values.length) {
                    focusChoice(-1);
                    choiceCustom.focus();
                } else {
                    menu.focus();
                    focusChoice(Math.max(0, Math.min(values.length - 1, next)));
                    choiceList.children[focused].scrollIntoView({ block: 'nearest' });
                }
            } else if (isShortcut(event, 's')) { event.preventDefault(); closeEditor(); save(); }
            else if (isShortcut(event, 'f')) { event.preventDefault(); closeEditor(); focusSearch(); }
            else if (!inCustom && column.custom && event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey) {
                choiceCustom.focus(); // typing goes to the custom value
            }
        };

        menu.hidden = false;
        const rect = cell.getBoundingClientRect();
        menu.style.minWidth = `${rect.width}px`;
        const below = rect.bottom + menu.offsetHeight <= window.innerHeight;
        menu.style.top = `${below ? rect.bottom : Math.max(0, rect.top - menu.offsetHeight)}px`;
        menu.style.left = `${Math.max(0, Math.min(rect.left, window.innerWidth - menu.offsetWidth))}px`;
        menu.tabIndex = -1;
        menu.focus({ preventScroll: true });
        choiceList.children[focused]?.scrollIntoView({ block: 'nearest' });
    }

    // -------------------------------------------------------------- saving
    /** Returns true when every change reached its file. */
    async function save() {
        if (!closeEditor() || saving || edits.size === 0) return edits.size === 0;
        saving = true;
        updateSaveButton();
        showStatus('Saving...');

        const sent = { classification: {}, stats: {} };
        for (const [id, entry] of edits) {
            for (const group of ['classification', 'stats']) {
                if (Object.keys(entry[group]).length) sent[group][id] = { ...entry[group] };
            }
        }

        const errors = [];
        try {
            const outcome = await api.save(sent);
            for (const group of ['classification', 'stats']) {
                if (!outcome[group].ok) {
                    errors.push(outcome[group].error);
                    continue;
                }
                for (const [id, values] of Object.entries(sent[group])) {
                    const row = rowById.get(id);
                    if (row) Object.assign(row[group], values, group === 'stats' ? outcome.stats.result[id] : null);
                    dropSavedEdits(id, group, values);
                }
            }
            if (outcome.classification.result?.savedToFile === false) {
                errors.push('No classification CSV is open, so classifications last only until the app closes. Export them in the main window.');
            }
        } catch (error) {
            errors.push(error.message);
        } finally {
            saving = false;
        }
        refreshAll();
        updateSaveButton();
        showStatus(errors.length ? 'Not everything was saved' : 'Saved', errors.length > 0);
        if (errors.length) await window.appDialogs.alert([...new Set(errors)].join('\n\n'), { title: 'Save' });
        return errors.length === 0;
    }

    /** Forgets edits that were just stored, but not ones changed again while saving. */
    function dropSavedEdits(id, group, values) {
        const entry = edits.get(id);
        if (!entry) return;
        for (const [key, value] of Object.entries(values)) {
            if (entry[group][key] === value) delete entry[group][key];
        }
        keepEntry(id, entry);
    }

    async function confirmClose() {
        if (closing) return;
        if (!closeEditor()) return api.answerClose(false); // the message tells which value is not valid
        closing = true;
        const count = countEdits();
        const answer = count === 0 ? 'alternate' : await window.appDialogs.choose(
            count === 1 ? 'Do you want to save 1 change?' : `Do you want to save ${count} changes?`,
            { title: 'Close search', confirmLabel: 'Save changes', alternateLabel: 'Discard', alternateRefuses: true }
        );
        const close = answer === 'alternate' || (answer === 'primary' && await save());
        closing = false;
        if (close) api.setUnsaved(false);
        api.answerClose(close);
    }

    // -------------------------------------------------------------- player
    function playRow(row) {
        document.activeElement?.blur(); // so the player shortcuts work right away
        if (row.id === player.id) api.player('toggle');
        else api.player('play', row.file);
    }

    function showPlayer(state) {
        const changed = state.id !== player.id;
        player = state;
        table.classList.toggle('sounding', state.playing);
        $('duration').textContent = formatTime(state.duration);
        if (!dragging) {
            showPosition(timeline, state.duration ? state.time / state.duration * 100 : 0);
            $('currentTime').textContent = formatTime(state.time);
        }
        if (changed) rendered.forEach(element => element.classList.toggle('playing', element.song.id === state.id));
    }

    timeline.addEventListener('pointerdown', () => { dragging = true; });
    timeline.addEventListener('input', () => {
        if (!player.duration) return showPosition(timeline, 0);
        showPosition(timeline, timeline.value);
        const time = timeline.value / 100 * player.duration;
        $('currentTime').textContent = formatTime(time);
        api.player('seek', time);
    });
    timeline.addEventListener('change', () => { dragging = false; timeline.blur(); });
    window.addEventListener('pointerup', () => { dragging = false; });

    // -------------------------------------------------------------- changing a thumbnail
    const thumbnailDialog = $('thumbnailDialog');
    const drop = $('thumbnailDrop');
    const thumbnailFile = $('thumbnailFile');
    let thumbnailId = null;

    function openThumbnailDialog(row) {
        closeEditor();
        thumbnailId = row.id;
        $('thumbnailTitle').textContent = row.title;
        showDropText();
        thumbnailDialog.showModal();
        drop.focus();
    }

    function showDropText(error) {
        setText(drop, error ?? 'Paste (Ctrl+V) or drop an image here');
        drop.classList.toggle('error', !!error);
    }

    async function toPng(file) {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, MAX_THUMBNAIL_SIDE / Math.max(bitmap.width, bitmap.height));
        const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
        const context = canvas.getContext('2d');
        context.imageSmoothingQuality = 'high';
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
    }

    async function useImage(files) {
        const id = thumbnailId;
        const file = [...files].find(({ type }) => type.startsWith('image/'));
        if (!file) return showDropText('That is not an image.');
        try {
            const result = await api.replaceThumbnail(id, await toPng(file));
            if (result.error) throw new Error(result.error);
            imageVersions.set(id, Date.now());
            const row = rowById.get(id);
            if (row) row.thumbnail = result.file;
            refreshRow(id);
            thumbnailDialog.close();
        } catch (error) {
            showDropText(error.message);
        }
    }

    $('thumbnailBrowse').addEventListener('click', () => thumbnailFile.click());
    thumbnailFile.addEventListener('change', () => {
        if (thumbnailFile.files.length) useImage(thumbnailFile.files);
        thumbnailFile.value = '';
    });
    document.addEventListener('paste', event => {
        if (!thumbnailDialog.open) return;
        event.preventDefault();
        useImage(event.clipboardData.files);
    });
    // Without this, a dropped file would replace the page
    for (const type of ['dragover', 'drop', 'dragleave']) {
        document.addEventListener(type, event => {
            event.preventDefault();
            drop.classList.toggle('over', type === 'dragover');
            if (type === 'dragover' && !thumbnailDialog.open) event.dataTransfer.dropEffect = 'none';
            if (type === 'drop' && thumbnailDialog.open) useImage(event.dataTransfer.files);
        });
    }
    thumbnailDialog.addEventListener('mousedown', event => {
        const { left, right, top, bottom } = thumbnailDialog.getBoundingClientRect();
        const inside = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
        if (!inside) thumbnailDialog.close();
    });
    thumbnailDialog.addEventListener('close', () => document.activeElement?.blur()); // so the player shortcuts work right away

    // -------------------------------------------------------------- keyboard and mouse
    function isShortcut(event, key) {
        return (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === key;
    }

    function focusSearch() {
        searchInput.focus();
        searchInput.select();
    }

    document.addEventListener('keydown', event => {
        if (document.querySelector('dialog[open]')) return;
        if (isShortcut(event, 'f')) { event.preventDefault(); focusSearch(); return; }
        if (isShortcut(event, 's')) { event.preventDefault(); save(); return; }
        if (event.target === searchInput && !shortcuts.allowedWhileTyping(event)) return;

        // The same keys as in the main window
        const actions = {
            playPause: () => api.player('toggle'),
            seekForward: () => api.player('seekBy', SEEK_SECONDS),
            seekBack: () => api.player('seekBy', -SEEK_SECONDS),
            previous: () => api.player('previous'),
            next: () => api.player('next')
        };
        const action = actions[shortcuts.actionOf(event)] ?? (shortcuts.read(event) === 'Enter' ? save : null);
        if (!action) return;
        event.preventDefault();
        action();
    });
    document.addEventListener('mousedown', event => {
        if (!menu.hidden && !menu.contains(event.target) && !openCell?.contains(event.target)) closeEditor();
    });

    let frame = 0;
    table.addEventListener('scroll', () => {
        if (!menu.hidden && (table.scrollLeft !== menuAnchor[0] || table.scrollTop !== menuAnchor[1])) closeEditor();
        table.classList.toggle('scrolled', table.scrollLeft > 0);
        showColumns();
        frame ||= requestAnimationFrame(() => { frame = 0; renderVisible(); loadImages(); });
    });
    window.addEventListener('resize', () => { if (!menu.hidden) closeEditor(); showColumns(); renderVisible(); loadImages(); });
    searchInput.addEventListener('input', searchWhileTyping);
    saveBtn.addEventListener('click', () => { saveBtn.blur(); save(); });

    // -------------------------------------------------------------- data
    let loadToken = 0;
    async function load() {
        const token = ++loadToken;
        if (!rows.length) showStatus('Loading...');
        try {
            const data = JSON.parse(await api.loadTable());
            if (token !== loadToken) return;
            const { scrollTop, scrollLeft } = table;
            closeEditor();
            useInterface(data.interface);
            thumbnailUrl = data.thumbnailUrl;
            columns = data.columns;
            rows = data.rows;
            rowById = new Map(rows.map(row => [row.id, row]));
            sort.column = sort.column && (columns.find(({ group, key }) => group === sort.column.group && key === sort.column.key) ?? null);
            for (const id of [...edits.keys()]) pruneEdits(id);
            ordered = [...rows].sort(compare);
            clearRows();
            renderHead();
            applySearch();
            table.scrollTo(scrollLeft, scrollTop);
            updateSaveButton();
        } catch (error) {
            showStatus(`Songs could not be loaded: ${error.message}`, true);
        }
    }

    /** Drops edits that already equal the stored value. */
    function pruneEdits(id) {
        const row = rowById.get(id);
        const entry = edits.get(id);
        if (!row || !entry) return;
        for (const group of ['classification', 'stats']) {
            for (const [key, value] of Object.entries(entry[group])) {
                if ((row[group][key] ?? '') === value) delete entry[group][key];
            }
        }
        keepEntry(id, entry);
    }

    /** Language and shortcuts chosen in the main window. */
    function useInterface(settings) {
        songUtils.applyShades(settings.windowShade, settings.boxShade);
        const square = settings.tablePictureShape === 'square';
        if (document.body.classList.contains('square-pictures') !== square) {
            document.body.classList.toggle('square-pictures', square);
            if (columns.length) renderHead(); // the table gets another width
        }
        shortcuts.set(settings.shortcuts);
        i18n.setLanguage(settings.language);
    }
    i18n.onChange(() => {
        if (!columns.length) return;
        closeEditor();
        renderHead();
        clearRows();
        renderVisible();
        loadImages();
    });

    let reloadTimer;
    const events = {
        'interface': useInterface,
        'focus': focusSearch,
        'player': showPlayer,
        'confirm-close': confirmClose,
        'library': () => {
            clearTimeout(reloadTimer);
            reloadTimer = setTimeout(load, RELOAD_DELAY_MS);
        },
        'classified': ({ id, values }) => {
            const row = rowById.get(id);
            if (!row) return;
            row.classification = values;
            pruneEdits(id);
            refreshRow(id);
            updateSaveButton();
        },
        'channels': ({ id, channels }) => {
            const row = rowById.get(id);
            if (!row) return;
            row.info.channels = channels;
            refreshRow(id);
        }
    };
    api.onEvent((type, payload) => events[type](payload));
    setUpWindowButtons(api);

    load();
    api.player('state');
})();
