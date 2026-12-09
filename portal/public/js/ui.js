// portal/public/js/ui.js — small shared UI helpers (no dependencies).

/** Create an element: el('div', {class:'card'}, child1, child2, ...) */
export function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (v == null) continue;
        if (k === 'class') node.className = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v);
    }
    for (const c of children.flat()) {
        if (c == null) continue;
        node.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return node;
}

/** Read a File as text. */
export function readText(file) {
    return file.text();
}

/** Read a File as an ArrayBuffer. */
export function readBuffer(file) {
    return file.arrayBuffer();
}

/**
 * Dropzone: a dashed area that accepts files via click or drag & drop.
 * onFiles(files: File[]) is called with the selected files.
 */
export function dropzone({ accept = '', multiple = true, hint = '', onFiles }) {
    const filesBox = el('div', { class: 'dz-files' });
    const input = el('input', { type: 'file', accept, multiple: multiple ? '' : null, hidden: 'hidden' });
    const zone = el('div', { class: 'dropzone' },
        el('div', { class: 'dz-main' }, 'Drop files here or click to choose'),
        hint ? el('div', { class: 'dz-hint' }, hint) : null,
        filesBox,
        input,
    );

    let chosen = [];
    const refresh = () => {
        filesBox.textContent = chosen.length
            ? `${chosen.length} file${chosen.length > 1 ? 's' : ''}: ${chosen.map(f => f.name).join(', ')}`
            : '';
    };
    const take = (list) => {
        chosen = multiple ? [...chosen, ...list] : [...list].slice(0, 1);
        refresh();
        if (onFiles) onFiles(chosen);
    };

    input.addEventListener('change', () => take([...input.files]));
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('drag');
        take([...e.dataTransfer.files]);
    });

    return {
        node: zone,
        get files() { return chosen; },
        clear() { chosen = []; input.value = ''; refresh(); },
    };
}

/**
 * A module worker with promise-based messaging.
 *   const w = makeWorker('/js/workers/checkcif.worker.js');
 *   const res = await w.post({ cif, fileName });   // response gets {id} back
 *   w.terminate();
 */
export function makeWorker(url) {
    const worker = new Worker(url, { type: 'module' });
    const pending = new Map();
    let seq = 0;

    const failAll = (err) => {
        for (const p of pending.values()) p.reject(err);
        pending.clear();
    };
    worker.onmessage = (e) => {
        const p = pending.get(e.data.id);
        if (p) { pending.delete(e.data.id); p.resolve(e.data); }
    };
    worker.onerror = (e) => failAll(new Error(e.message || 'worker error'));

    return {
        post(msg) {
            return new Promise((resolve, reject) => {
                const id = ++seq;
                pending.set(id, { resolve, reject });
                worker.postMessage({ ...msg, id });
            });
        },
        terminate() { failAll(new Error('worker terminated')); worker.terminate(); },
    };
}

/** Trigger a client-side download of text content. */
export function download(fileName, content, mime = 'text/plain') {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: fileName });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Number formatter with fallback. */
export function fmt(x, n = 3) {
    return (typeof x === 'number' && Number.isFinite(x)) ? x.toFixed(n) : '—';
}

/** Percent formatter. */
export function pct(x, n = 1) {
    return (typeof x === 'number' && Number.isFinite(x)) ? `${(x * 100).toFixed(n)}%` : '—';
}

/** A/B/C/G alert-level badges. */
export function levelBadges(counts) {
    const box = el('span', { class: 'badges' });
    for (const lvl of ['A', 'B', 'C', 'G']) {
        box.append(el('span', { class: `badge-lvl ${lvl}` }, `${lvl} ${counts[lvl] ?? 0}`));
    }
    return box;
}

/** Simple key/value fact tile. */
export function fact(key, value) {
    return el('div', { class: 'fact' },
        el('div', { class: 'k' }, key),
        el('div', { class: 'v' }, value == null || value === '' ? '—' : String(value)),
    );
}

/** Two-column data table from [label, value] rows. */
export function kvTable(rows) {
    const t = el('table', { class: 'data' });
    for (const [k, v] of rows) {
        t.append(el('tr', {}, el('th', {}, k), el('td', { class: 'num' }, v == null || v === '' ? '—' : String(v))));
    }
    return t;
}

/** Escape for safe text interpolation (we build DOM nodes, but keep for html= use). */
export function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
