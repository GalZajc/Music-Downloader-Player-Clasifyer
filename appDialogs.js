/* One queued, themed message dialog for the renderer. */
(() => {
    const dialog = document.getElementById('appMessageDialog');
    const title = document.getElementById('appMessageDialogTitle');
    const message = document.getElementById('appMessageDialogText');
    const accept = document.getElementById('appMessageDialogConfirm');
    const cancel = document.getElementById('appMessageDialogCancel');
    const alternate = document.getElementById('appMessageDialogAlternate');
    const queue = [];
    let active;

    function showNext() {
        if (active || queue.length === 0) return;
        active = queue.shift();
        const { text, options, needsDecision } = active;
        title.textContent = t(options.title ?? (needsDecision ? 'Confirm' : 'Music Player'));
        message.textContent = text.split('\n\n').map(t).join('\n\n');
        accept.textContent = t(options.confirmLabel ?? 'OK');
        cancel.hidden = !needsDecision;
        cancel.textContent = t(options.cancelLabel ?? 'Cancel');
        alternate.hidden = !options.alternateLabel;
        alternate.textContent = t(options.alternateLabel ?? '');
        // The red button refuses; that is Cancel, unless the other one throws something away
        const refuses = Boolean(options.alternateRefuses);
        alternate.classList.toggle('reject-btn', refuses);
        cancel.classList.toggle('reject-btn', !refuses);

        // A dismissed confirmation is always cancellation. Avoid retaining the
        // return value from a previous confirmation accepted with OK.
        dialog.returnValue = 'cancel';
        dialog.showModal();
        (needsDecision ? cancel : accept).focus({ preventScroll: true });
        message.scrollTop = 0;
    }

    dialog.addEventListener('close', () => {
        if (!active) return;
        const { resolve, needsDecision, options } = active;
        active = null;
        const chosen = dialog.returnValue;
        resolve(options.alternateLabel
            ? (chosen === 'ok' ? 'primary' : chosen === 'alternate' ? 'alternate' : 'cancel')
            : (needsDecision ? chosen === 'ok' : undefined));
        showNext();
    });

    function enqueue(text, options, needsDecision) {
        return new Promise(resolve => {
            queue.push({ text: String(text), options, needsDecision, resolve });
            showNext();
        });
    }

    window.appDialogs = Object.freeze({
        alert: (text, options = {}) => enqueue(text, options, false),
        confirm: (text, options = {}) => enqueue(text, options, true),
        choose: (text, options) => enqueue(text, options, true)
    });
})();
