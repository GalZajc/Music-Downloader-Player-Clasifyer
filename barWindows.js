/* The title bar's own Minimize, Maximize and Close buttons, in the main and in the search window. `api` is the one of the preload script. */
function setUpWindowButtons(api) {
    const buttons = [...document.querySelectorAll('#windowButtons button')];

    for (const button of buttons) button.addEventListener('click', () => api.pressWindowButton(button.dataset.button));
    api.onMaximized(maximized => {
        for (const button of buttons) {
            if (button.dataset.button === 'maximize') button.hidden = maximized;
            if (button.dataset.button === 'restore') button.hidden = !maximized;
        }
    });
    // An open <dialog> takes the clicks from everything else; the buttons beside it still have to work
    document.addEventListener('click', ({ target, clientX: x, clientY: y }) => {
        const open = document.querySelector('dialog[open]');
        if (!open || open.contains(target) && target !== open) return;
        const has = element => {
            const { left, right, top, bottom } = element.getBoundingClientRect();
            return x >= left && x < right && y >= top && y < bottom;
        };
        const windows = [open, ...document.querySelectorAll('.modal-content.in-bar')];
        if (!windows.some(has)) buttons.find(has)?.click();
    }, true);
}

/** The permutation window goes up into the title bar (class "in-bar") only when it does not fit below it. */
function watchPermutationWindow() {
    const titleBar = document.getElementById('titlebar');
    const growing = document.querySelector('#permutationModal .modal-content');
    /** Height with everything in it shown. */
    function fullHeight() {
        const [header, body, footer] = growing.children;
        const parts = [...body.children].filter(part => part.offsetHeight);
        const { paddingTop, paddingBottom } = getComputedStyle(body);
        const content = parts.length ? parts.at(-1).getBoundingClientRect().bottom - parts[0].getBoundingClientRect().top : 0;
        return header.offsetHeight + parseFloat(paddingTop) + content + parseFloat(paddingBottom) + footer.offsetHeight
            + growing.offsetHeight - growing.clientHeight;
    }
    const observer = new ResizeObserver(() => {
        if (growing.offsetHeight) growing.classList.toggle('in-bar', Math.ceil(fullHeight()) > innerHeight - titleBar.offsetHeight);
    });
    for (const element of [document.documentElement, growing, ...growing.querySelector('.modal-body').children]) observer.observe(element);
}
