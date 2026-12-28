/* The settings window: language, what is shown, files and shortcuts. Every change is passed on at once. */
function createSettingsDialog({ getSettings, change, actions }) {
    const $ = id => document.getElementById(id);
    const dialog = $('settings');
    const message = $('shortcutMessage');
    const inputs = [...dialog.querySelectorAll('[data-setting]')]; // each shows and changes the setting it is named after
    let recording = null;               // the action that waits for a new shortcut

    function showNumber(input) {
        if (input.type === 'range') input.nextElementSibling.textContent = Number(input.value).toFixed(2);
    }

    function render() {
        const settings = getSettings();
        for (const input of inputs) {
            if (input.type === 'checkbox') input.checked = settings[input.dataset.setting];
            else input.value = settings[input.dataset.setting];
            showNumber(input);
        }
        for (const button of dialog.querySelectorAll('[data-language]')) button.classList.toggle('selected', button.dataset.language === i18n.language);
        $('shortcutRows').replaceChildren(...Object.entries(shortcuts.ACTIONS).map(([name, [description]]) => {
            const row = document.createElement('tr');
            const button = document.createElement('button');
            button.className = 'binding';
            button.classList.toggle('recording', recording === name);
            button.textContent = recording === name ? t('Press a shortcut...') : shortcuts.label(name) || '–';
            button.addEventListener('click', () => { recording = name; setText(message, ''); render(); });
            row.insertCell().textContent = t(description);
            row.insertCell().append(button);
            return row;
        }));
    }

    function record(event) {
        event.preventDefault();
        event.stopPropagation();
        const name = recording;
        if (event.code !== 'Escape') {
            const binding = event.code === 'Delete' ? '' : shortcuts.read(event);
            if (!binding && event.code !== 'Delete') return; // only Ctrl, Alt or Shift so far
            const all = shortcuts.all;
            const other = binding && Object.keys(all).find(key => key !== name && all[key] === binding);
            if (other) {
                setText(message, `This shortcut is already used for: ${shortcuts.ACTIONS[other][0]}`);
                return;
            }
            change({ shortcuts: { ...all, [name]: binding } });
        }
        recording = null;
        setText(message, '');
        render();
    }

    window.addEventListener('keydown', event => { if (recording) record(event); }, true);
    dialog.addEventListener('close', () => {
        recording = null;
        setText(message, '');
        document.activeElement?.blur(); // so Enter and Space reach the player, not the button that opened this
    });
    dialog.addEventListener('mousedown', event => { // beside the window
        const { left, right, top, bottom } = dialog.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close();
    });
    $('closeSettings').addEventListener('click', () => dialog.close());
    for (const input of inputs) {
        const pass = save => {
            const value = input.type === 'checkbox' ? input.checked : input.type === 'range' ? Number(input.value) : input.value;
            showNumber(input);
            change({ [input.dataset.setting]: value }, save);
        };
        if (input.type === 'range') input.addEventListener('input', () => pass(false));
        input.addEventListener('change', () => pass(true));
    }
    for (const button of dialog.querySelectorAll('[data-language]')) {
        button.addEventListener('click', () => { change({ language: button.dataset.language }); render(); });
    }
    for (const button of dialog.querySelectorAll('[data-action]')) {
        button.addEventListener('click', () => { dialog.close(); actions[button.dataset.action](); });
    }

    return { open() { render(); dialog.showModal(); dialog.focus(); } };
}
