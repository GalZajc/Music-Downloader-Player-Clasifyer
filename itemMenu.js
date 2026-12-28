/* A menu of saved things. Each row can be removed with its bin; what is only hidden can be shown again at the bottom. */

/** `getItems()` resolves to [{ label, className, hidden, choose, remove, restore }]; `extra` are the rows below: [{ label, choose }]. */
function createItemMenu({ menu, button, getItems, extra }) {
    const BIN = '<svg viewBox="0 0 16 16"><path d="M6 1h4l1 1h3v1.5H2V2h3zM3 5h10l-.7 10H3.7zM6 7v6h1V7zm3 0v6h1V7z" fill-rule="evenodd"/></svg>';
    const RESTORE = '<svg viewBox="0 0 16 16"><path d="M6 2v3h4a4.5 4.5 0 0 1 0 9H4v-2h6a2.5 2.5 0 0 0 0-5H6v3L1.5 6z"/></svg>';
    let showHidden = false;

    const textButton = (text, choose) => {
        const item = document.createElement('button');
        item.textContent = text;
        item.addEventListener('click', () => { menu.hidePopover(); void choose(); });
        return item;
    };

    function row({ label, className = '', hidden, choose, remove, restore }) {
        const element = document.createElement('div');
        element.className = `item-row ${className}`;
        element.classList.toggle('hidden-item', Boolean(hidden));
        const icon = document.createElement('button');
        icon.className = 'item-icon';
        icon.title = t(hidden ? 'Show in the menu again' : 'Remove...');
        icon.innerHTML = hidden ? RESTORE : BIN;
        icon.addEventListener('click', async () => {
            if (hidden) {
                await restore();
                return render();
            }
            menu.hidePopover();
            await remove();
        });
        element.append(textButton(label, choose), icon);
        return element;
    }

    async function render() {
        const items = await getItems();
        const hidden = items.filter(item => item.hidden).length;
        const list = document.createElement('div');
        list.append(...items.filter(item => showHidden || !item.hidden).map(row));
        menu.replaceChildren(list, ...extra.map(({ label, choose }) => textButton(t(label), choose)));
        if (!hidden) return;
        const toggle = document.createElement('button');
        toggle.textContent = showHidden ? t('Hide hidden') : tf('Show hidden ({0})', hidden);
        toggle.addEventListener('click', () => { showHidden = !showHidden; void render(); });
        list.after(toggle);
    }

    /** Above or below the button, wherever there is more room. */
    async function open() {
        showHidden = false;
        await render();
        const { left, top, bottom } = button.getBoundingClientRect();
        const above = top > innerHeight - bottom;
        menu.style.left = `${left}px`;
        menu.style.top = above ? 'auto' : `${bottom + 2}px`;
        menu.style.bottom = above ? `${innerHeight - top + 2}px` : 'auto';
        menu.style.maxHeight = `${(above ? top : innerHeight - bottom) - 10}px`;
        menu.showPopover();
    }

    let openedBefore = false;           // a click on the button closes the menu before it arrives here
    button.addEventListener('pointerdown', () => { openedBefore = menu.matches(':popover-open'); });
    button.addEventListener('click', () => { if (!openedBefore) void open(); openedBefore = false; });
}

/** Asks what to delete. `copies` are [{ key, label }], the places where it is saved. Resolves to { [key]: true, hide }, or null when cancelled.
    When every copy goes, nothing is left for the menu either. */
function askRemoval(name, copies) {
    const dialog = document.getElementById('removeItem');
    const accept = dialog.querySelector('.accept-btn');
    const box = (label, checked) => {
        const row = document.createElement('label');
        row.className = 'playlist-item checkbox-item';
        const input = Object.assign(document.createElement('input'), { type: 'checkbox', checked });
        const text = document.createElement('span');
        text.textContent = label;
        row.append(input, text);
        return { row, input };
    };
    const boxes = copies.map(({ label }) => box(label, false));
    const hide = box(t('Do not show it in the menu'), true);
    let hideWanted = true;
    const update = () => {
        const everything = boxes.every(({ input }) => input.checked);
        hide.input.disabled = everything;
        hide.input.checked = everything || hideWanted;
        accept.disabled = ![...boxes, hide].some(({ input }) => input.checked);
    };
    hide.input.addEventListener('change', () => { hideWanted = hide.input.checked; update(); });
    for (const { input } of boxes) input.addEventListener('change', update);
    dialog.querySelector('h2').textContent = tf('Remove "{0}"?', name);
    document.getElementById('removeItemList').replaceChildren(...boxes.map(({ row }) => row), hide.row);
    update();
    // Enter on a check box must not delete anything
    dialog.onkeydown = event => { if (event.key === 'Enter' && event.target.type === 'checkbox') event.preventDefault(); };
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(done => dialog.addEventListener('close', () => done(dialog.returnValue === 'remove'
        ? { ...Object.fromEntries(copies.map(({ key }, i) => [key, boxes[i].input.checked])), hide: hide.input.checked }
        : null), { once: true }));
}
