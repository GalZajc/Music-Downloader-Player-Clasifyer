/* Windows of the app that reach into the title bar: they leave room for the system buttons, and the permutation window
   goes up there only when it does not fit below the bar. Such windows have the class "in-bar". */

/** `onChange(covered)`: whether one of them lies under the system buttons. */
function watchBarWindows(onChange) {
    const titleBar = document.getElementById('titlebar');
    const growing = document.querySelector('#permutationModal .modal-content');
    const windows = [document.getElementById('settings'), growing, ...document.querySelectorAll('.full-bleed-modal')];
    let covered = null;

    /** Height with everything in it shown. */
    function fullHeight(element) {
        const [header, body, footer] = element.children;
        const parts = [...body.children].filter(part => part.offsetHeight);
        const { paddingTop, paddingBottom } = getComputedStyle(body);
        const content = parts.length ? parts.at(-1).getBoundingClientRect().bottom - parts[0].getBoundingClientRect().top : 0;
        return header.offsetHeight + parseFloat(paddingTop) + content + parseFloat(paddingBottom) + footer.offsetHeight
            + element.offsetHeight - element.clientHeight;
    }

    function update() {
        if (growing.offsetHeight) growing.classList.toggle('in-bar', Math.ceil(fullHeight(growing)) > innerHeight - titleBar.offsetHeight);
        const buttons = innerWidth - parseFloat(getComputedStyle(titleBar).paddingRight); // where the system buttons start
        let any = false;
        for (const element of windows) {
            const overlap = element.offsetHeight ? Math.max(0, element.getBoundingClientRect().right - buttons) : 0;
            element.style.setProperty('--system-buttons', `${overlap}px`);
            any ||= overlap > 0 && element.classList.contains('in-bar');
        }
        if (any !== covered) onChange(covered = any);
    }

    const observer = new ResizeObserver(update);
    for (const element of [titleBar, ...windows, ...growing.querySelector('.modal-body').children]) observer.observe(element);
}
